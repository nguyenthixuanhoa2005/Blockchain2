// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/governance/utils/IVotes.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @title BoardElection - Hệ thống Bầu cử & Quản trị HĐQT Doanh nghiệp
/// @notice Hỗ trợ:
///   1. Bầu cử Nhiệm kỳ mới (MAIN) và Bầu cử Bổ sung (SUPPLEMENTARY).
///   2. Quản lý thời gian nhiệm kỳ (Term), nối tiếp quyền hạn mượt mà khi tái đắc cử.
///   3. Quy tắc "Công khai quyền lực - Bí mật lựa chọn": Ẩn số phiếu ứng viên khi đang diễn ra.
///   4. Bãi nhiệm HĐQT bởi ĐHĐCĐ (Bỏ phiếu riêng từng người, tự động tước quyền nếu >50% đồng thuận).
///   5. Tự động mất tư cách HĐQT khi hết nhiệm kỳ hoặc bán sạch cổ phần (balance == 0).
///   6. Tự nguyện từ nhiệm (Resign).
contract BoardElection is AccessControl, Pausable, ReentrancyGuard {
    bytes32 public constant ELECTION_ADMIN_ROLE = keccak256("ELECTION_ADMIN_ROLE");
    uint256 public constant MAX_CANDIDATES = 50;
    uint256 public constant MAX_POLL_DURATION = 24 hours;

    enum ElectionType { MAIN, SUPPLEMENTARY }
    enum Status { None, Registration, Voting, Closed, Cancelled }

    struct Candidate {
        address wallet;
        string name;
        string profileCid;
        uint256 votes;
    }

    struct Election {
        string title;
        uint8 seats;
        ElectionType electionType;
        Status status;
        uint256 snapshotBlock;
        uint256 startTime;     // Thời điểm bắt đầu bỏ phiếu (poll_start)
        uint256 endTime;       // Thời điểm kết thúc bỏ phiếu (poll_end)
        uint256 termStartTime; // Thời điểm bắt đầu của nhiệm kỳ tạo ra (term_start)
        uint256 termEndTime;   // Thời điểm kết thúc của nhiệm kỳ tạo ra (term_end)
        uint256 totalVotersVoted;
        uint256 totalVotingPowerUsed;
        uint256 totalEligiblePower;
        Candidate[] candidates;
        mapping(address => bool) hasVoted;
        mapping(address => bool) isCandidateWallet;
    }

    struct Term {
        uint256 termId;
        uint256 electionId;
        uint256 startTime;
        uint256 endTime;
        bool active;
    }

    struct MemberTermInfo {
        uint256 termId;
        uint256 joinedAt;
        bool isSupplementary;
        bool resignedOrDismissed;
    }

    // Quản trị Bãi nhiệm (Dismissal Proposal)
    struct DismissalTarget {
        address member;
        string reason;
        uint256 yesVotes;
        uint256 noVotes;
        bool executed;
        bool dismissed;
    }

    struct DismissalProposal {
        uint256 id;
        string title;
        uint256 snapshotBlock;
        uint256 deadline;
        bool finalized;
        DismissalTarget[] targets;
        mapping(address => mapping(uint256 => bool)) hasVotedTarget; // voter => targetIndex => bool
    }

    IVotes public immutable shareToken;
    IERC20 public immutable shareTokenERC20;

    uint256 public electionCount;
    mapping(uint256 => Election) private _elections;

    // Quản lý Nhiệm kỳ
    uint256 public termCount;
    uint256 public currentTermId;
    mapping(uint256 => Term) private _terms;
    mapping(uint256 => address[]) private _termMembers;
    mapping(address => MemberTermInfo) private _memberTermInfo;

    // HĐQT hiện tại
    address[] private _currentBoard;
    mapping(address => bool) private _isBoardMember;

    // Quản lý Đề xuất bãi nhiệm
    uint256 public dismissalProposalCount;
    mapping(uint256 => DismissalProposal) private _dismissalProposals;

    // Events
    event ElectionCreated(uint256 indexed electionId, string title, uint8 seats, ElectionType electionType, uint256 startTime, uint256 endTime, uint256 termStartTime, uint256 termEndTime);
    event ElectionCancelled(uint256 indexed electionId);
    event CandidateAdded(uint256 indexed electionId, uint256 indexed candidateId, address indexed wallet, string name);
    event VotingStarted(uint256 indexed electionId, uint256 snapshotBlock, uint256 endTime);
    event VoteCast(uint256 indexed electionId, address indexed voter, uint256 totalVotes);
    event ElectionFinalized(uint256 indexed electionId, ElectionType electionType, address[] newBoard);
    event TieBreakerResolved(uint256 indexed electionId, uint256[] chosenCandidateIds);
    event TermCreated(uint256 indexed termId, uint256 electionId, uint256 startTime, uint256 endTime);
    event BoardMemberAdded(address indexed member);
    event BoardMemberRemoved(address indexed member, string reason);
    event BoardMemberResigned(address indexed member, string reason);
    event DismissalProposed(uint256 indexed proposalId, string title, uint256 targetCount);
    event DismissalVoteCast(uint256 indexed proposalId, uint256 indexed targetIndex, address indexed voter, bool supportDismissal, uint256 votes);
    event DismissalFinalized(uint256 indexed proposalId, uint256 indexed targetIndex, address indexed member, bool dismissed);

    modifier inStatus(uint256 electionId, Status expected) {
        require(_elections[electionId].status == expected, "Invalid election status");
        _;
    }

    constructor(address token, address admin) {
        require(token != address(0) && admin != address(0), "Zero address");
        shareToken = IVotes(token);
        shareTokenERC20 = IERC20(token);
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(ELECTION_ADMIN_ROLE, admin);
    }

    // =========================================================
    //  QUẢN LÝ BẦU CỬ (MAIN & SUPPLEMENTARY)
    // =========================================================

    /// @notice Tạo cuộc bầu cử mới (MAIN hoặc SUPPLEMENTARY)
    /// @dev Quy tắc kiểm tra đối với kỳ nhiệm kỳ chính (MAIN):
    ///   1. Không được tổ chức chồng lên nhau (không có 2 cuộc bỏ phiếu MAIN diễn ra tại cùng 1 thời điểm: poll_start đến poll_end).
    ///   2. Thời gian hiệu lực nhiệm kỳ mới (term_start đến term_end) không được trùng/chồng lấn với nhiệm kỳ chính khác.
    ///   3. Cuộc bỏ phiếu diễn ra trong thời gian nhiệm kỳ cũ đang chạy là HOÀN TOÀN HỢP LỆ, miễn là thời gian bỏ phiếu
    ///      và thời gian hiệu lực nhiệm kỳ mới không bị trùng với các kỳ chính khác.
    function createElection(
        string calldata title,
        uint8 seats,
        ElectionType electionType,
        uint256 startTime,
        uint256 endTime,
        uint256 termStartTime,
        uint256 termEndTime
    )
        public
        onlyRole(ELECTION_ADMIN_ROLE)
        whenNotPaused
        returns (uint256 electionId)
    {
        require(seats > 0, "Seats must be > 0");
        if (startTime > 0 || endTime > 0) {
            require(startTime > 0 && endTime > startTime, "Invalid poll times");
            require(endTime - startTime <= MAX_POLL_DURATION, "Poll duration exceeds 24 hours");
        }

        if (electionType == ElectionType.MAIN) {
            require(termStartTime > 0 && termEndTime > termStartTime, "Invalid term times for MAIN election");

            // Kiểm tra không chồng lấn với bất kỳ kỳ MAIN nào khác (bỏ qua kỳ đã bị hủy hoặc tự hủy do thiếu ứng viên quá giờ mở)
            for (uint256 i = 1; i <= electionCount; i++) {
                Election storage prev = _elections[i];
                if (prev.electionType == ElectionType.MAIN && prev.status != Status.Cancelled && !_isAutoCancelled(prev)) {
                    // 1. Kiểm tra trùng thời gian hiệu lực nhiệm kỳ (term_start đến term_end)
                    if (prev.termStartTime > 0 && prev.termEndTime > 0) {
                        require(
                            termEndTime <= prev.termStartTime || termStartTime >= prev.termEndTime,
                            "MAIN election term overlaps with another MAIN election term"
                        );
                    }

                    // 2. Kiểm tra trùng thời gian diễn ra cuộc bỏ phiếu (poll_start đến poll_end)
                    if (startTime > 0 && endTime > 0 && prev.startTime > 0 && prev.endTime > 0) {
                        require(
                            endTime <= prev.startTime || startTime >= prev.endTime,
                            "MAIN election poll time overlaps with another MAIN election"
                        );
                    }
                }
            }
        } else {
            // Bầu bổ sung (SUPPLEMENTARY) chỉ được tạo khi đã có nhiệm kỳ chính đang hoạt động
            require(
                currentTermId != 0 && _terms[currentTermId].active,
                "No active term for SUPPLEMENTARY election"
            );
        }

        electionId = ++electionCount;
        Election storage e = _elections[electionId];
        e.title = title;
        e.seats = seats;
        e.electionType = electionType;
        e.status = Status.Registration;
        e.startTime = startTime;
        e.endTime = endTime;
        e.termStartTime = termStartTime;
        e.termEndTime = termEndTime;

        emit ElectionCreated(electionId, title, seats, electionType, startTime, endTime, termStartTime, termEndTime);
    }

    /// @notice Tương thích ngược: Tạo kỳ bầu cử với 5 tham số
    function createElection(
        string calldata title,
        uint8 seats,
        ElectionType electionType,
        uint256 termStartTime,
        uint256 termEndTime
    )
        external
        onlyRole(ELECTION_ADMIN_ROLE)
        whenNotPaused
        returns (uint256 electionId)
    {
        return createElection(title, seats, electionType, 0, 0, termStartTime, termEndTime);
    }

    function addCandidate(
        uint256 electionId,
        address wallet,
        string calldata name,
        string calldata profileCid
    )
        external
        onlyRole(ELECTION_ADMIN_ROLE)
        whenNotPaused
        inStatus(electionId, Status.Registration)
    {
        _registerCandidate(electionId, wallet, name, profileCid);
    }

    /// @notice Ứng viên tự đăng ký ứng cử vào kỳ bầu cử đang ở trạng thái Registration
    function selfRegisterCandidate(
        uint256 electionId,
        string calldata name,
        string calldata profileCid
    )
        external
        whenNotPaused
        inStatus(electionId, Status.Registration)
    {
        _registerCandidate(electionId, msg.sender, name, profileCid);
    }

    function _registerCandidate(
        uint256 electionId,
        address wallet,
        string calldata name,
        string calldata profileCid
    ) internal {
        require(wallet != address(0), "Zero wallet");
        require(bytes(name).length > 0, "Empty name");
        Election storage e = _elections[electionId];
        require(!_isAutoCancelled(e), "Election cancelled: insufficient candidates before startTime");
        require(e.candidates.length < MAX_CANDIDATES, "Too many candidates");
        require(!e.isCandidateWallet[wallet], "Duplicate candidate");

        // Loại 2 (SUPPLEMENTARY): Chặn thành viên đang đương nhiệm ứng cử
        if (e.electionType == ElectionType.SUPPLEMENTARY) {
            require(!_checkActiveBoardMember(wallet), "Current board member cannot run in supplementary election");
        }

        e.isCandidateWallet[wallet] = true;
        e.candidates.push(Candidate({
            wallet: wallet,
            name: name,
            profileCid: profileCid,
            votes: 0
        }));

        emit CandidateAdded(electionId, e.candidates.length - 1, wallet, name);
    }

    function startVoting(uint256 electionId, uint256 duration)
        external
        onlyRole(ELECTION_ADMIN_ROLE)
        whenNotPaused
        inStatus(electionId, Status.Registration)
    {
        Election storage e = _elections[electionId];
        require(!_isAutoCancelled(e), "Election cancelled: insufficient candidates before startTime");
        require(e.candidates.length >= e.seats, "Not enough candidates");
        require(duration > 0 && duration <= MAX_POLL_DURATION, "Duration must be between 1s and 24h");

        // Đảm bảo không có cuộc bầu cử MAIN nào khác đang trong thời gian bỏ phiếu (Voting)
        if (e.electionType == ElectionType.MAIN) {
            for (uint256 i = 1; i <= electionCount; i++) {
                if (i != electionId && _elections[i].electionType == ElectionType.MAIN && _elections[i].status == Status.Voting) {
                    require(block.timestamp > _elections[i].endTime, "Another MAIN election is currently voting");
                }
            }
        }

        e.snapshotBlock = block.number - 1;
        if (e.startTime == 0) {
            e.startTime = block.timestamp;
        }
        e.endTime = block.timestamp + duration;
        e.status = Status.Voting;

        // Lưu tổng quyền biểu quyết khả dụng toàn công ty để tính tỷ lệ tham gia (Participation %)
        e.totalEligiblePower = shareToken.getPastTotalSupply(e.snapshotBlock) * e.seats;

        emit VotingStarted(electionId, e.snapshotBlock, e.endTime);
    }

    function finalizeElection(uint256 electionId)
        external
        onlyRole(ELECTION_ADMIN_ROLE)
        inStatus(electionId, Status.Voting)
    {
        Election storage e = _elections[electionId];
        require(block.timestamp > e.endTime, "Voting not ended");

        uint256[] memory order = _sortCandidateIndices(electionId);
        uint256 n = order.length;
        bool tied = n > e.seats && e.candidates[order[e.seats - 1]].votes == e.candidates[order[e.seats]].votes;
        require(!tied, "Tie detected: use finalizeElectionWithTieBreaker");

        address[] memory elected = new address[](e.seats);
        for (uint256 i = 0; i < e.seats; i++) {
            elected[i] = e.candidates[order[i]].wallet;
        }

        _finalizeElectedBoard(electionId, e, elected);
    }

    /// @notice Chốt kết quả bầu cử khi có đồng phiếu ở ghế cuối cùng: Admin chỉ định người trúng trong nhóm đồng phiếu
    /// @dev Ứng viên có số phiếu > mức đồng hạng bắt buộc tự động trúng; Admin chỉ được chọn đúng số ghế còn thiếu trong nhóm đồng phiếu.
    function finalizeElectionWithTieBreaker(
        uint256 electionId,
        uint256[] calldata chosenTieCandidateIds
    )
        external
        onlyRole(ELECTION_ADMIN_ROLE)
        inStatus(electionId, Status.Voting)
    {
        Election storage e = _elections[electionId];
        require(block.timestamp > e.endTime, "Voting not ended");

        uint256[] memory order = _sortCandidateIndices(electionId);
        uint256 n = order.length;
        require(n > e.seats, "No tie detected");

        uint256 tieVotes = e.candidates[order[e.seats - 1]].votes;
        require(tieVotes == e.candidates[order[e.seats]].votes, "No tie detected");

        uint256 guaranteedCount = 0;
        while (guaranteedCount < e.seats && e.candidates[order[guaranteedCount]].votes > tieVotes) {
            guaranteedCount++;
        }

        uint256 neededFromTie = e.seats - guaranteedCount;
        require(chosenTieCandidateIds.length == neededFromTie, "Invalid chosen tie count");

        address[] memory elected = new address[](e.seats);
        for (uint256 i = 0; i < guaranteedCount; i++) {
            elected[i] = e.candidates[order[i]].wallet;
        }

        for (uint256 i = 0; i < neededFromTie; i++) {
            uint256 cid = chosenTieCandidateIds[i];
            require(cid < n, "Candidate not found");
            require(e.candidates[cid].votes == tieVotes, "Candidate is not in the tied group");
            for (uint256 j = 0; j < i; j++) {
                require(chosenTieCandidateIds[j] != cid, "Duplicate chosen candidate");
            }
            elected[guaranteedCount + i] = e.candidates[cid].wallet;
        }

        emit TieBreakerResolved(electionId, chosenTieCandidateIds);
        _finalizeElectedBoard(electionId, e, elected);
    }

    /// @notice Hủy kỳ bầu cử khi đang ở trạng thái Registration (VD: không đủ ứng viên để mở phiên)
    /// @dev Giải phóng khung thời gian bỏ phiếu và nhiệm kỳ để có thể tạo lại kỳ MAIN mới.
    function cancelElection(uint256 electionId)
        external
        onlyRole(ELECTION_ADMIN_ROLE)
        inStatus(electionId, Status.Registration)
    {
        _elections[electionId].status = Status.Cancelled;
        emit ElectionCancelled(electionId);
    }

    /// @notice Đồng bộ trạng thái Cancelled on-chain cho kỳ bầu cử đã quá giờ mở phiên mà vẫn thiếu ứng viên
    function cancelExpiredElection(uint256 electionId)
        external
        inStatus(electionId, Status.Registration)
    {
        Election storage e = _elections[electionId];
        require(_isAutoCancelled(e), "Election is not expired with insufficient candidates");
        e.status = Status.Cancelled;
        emit ElectionCancelled(electionId);
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) { _pause(); }
    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) { _unpause(); }

    // =========================================================
    //  BỎ PHIẾU BẦU DỒN (CUMULATIVE VOTING)
    // =========================================================

    function vote(
        uint256 electionId,
        uint256[] calldata candidateIds,
        uint256[] calldata amounts
    )
        external
        whenNotPaused
        nonReentrant
        inStatus(electionId, Status.Voting)
    {
        Election storage e = _elections[electionId];
        require(block.timestamp <= e.endTime, "Voting ended");
        require(!e.hasVoted[msg.sender], "Already voted");
        require(candidateIds.length == amounts.length && candidateIds.length > 0, "Invalid input");

        uint256 maxVotes = shareToken.getPastVotes(msg.sender, e.snapshotBlock) * e.seats;
        require(maxVotes > 0, "No voting power");

        e.hasVoted[msg.sender] = true;

        uint256 total;
        for (uint256 i = 0; i < candidateIds.length; i++) {
            require(candidateIds[i] < e.candidates.length, "Candidate not found");
            require(i == 0 || candidateIds[i] > candidateIds[i - 1], "Ids must be ascending");
            total += amounts[i];
            e.candidates[candidateIds[i]].votes += amounts[i];
        }
        require(total <= maxVotes, "Exceeds voting power");

        e.totalVotersVoted++;
        e.totalVotingPowerUsed += total;

        emit VoteCast(electionId, msg.sender, total);
    }

    // =========================================================
    //  BÃI NHIỆM & TỪ NHIỆM (DISMISSAL & RESIGNATION)
    // =========================================================

    /// @notice Thành viên HĐQT tự nguyện từ chức
    function resignFromBoard(string calldata reason) external {
        require(_checkActiveBoardMember(msg.sender), "Caller is not an active board member");
        _removeBoardMember(msg.sender, reason);
        emit BoardMemberResigned(msg.sender, reason);
    }

    /// @notice Tạo đề xuất Đại hội đồng Cổ đông bỏ phiếu bãi nhiệm 1 hoặc nhiều thành viên HĐQT
    function createDismissalProposal(
        string calldata title,
        address[] calldata targets,
        string[] calldata reasons,
        uint256 duration
    )
        external
        whenNotPaused
        returns (uint256 proposalId)
    {
        require(
            hasRole(ELECTION_ADMIN_ROLE, msg.sender) || _checkActiveBoardMember(msg.sender),
            "Only Admin or Board Member can propose dismissal"
        );
        require(targets.length > 0 && targets.length == reasons.length, "Invalid targets/reasons");
        require(duration >= 1 days, "Duration at least 1 day");

        proposalId = ++dismissalProposalCount;
        DismissalProposal storage p = _dismissalProposals[proposalId];
        p.id = proposalId;
        p.title = title;
        p.snapshotBlock = block.number - 1;
        p.deadline = block.timestamp + duration;

        for (uint256 i = 0; i < targets.length; i++) {
            require(_checkActiveBoardMember(targets[i]), "Target is not currently a board member");
            p.targets.push(DismissalTarget({
                member: targets[i],
                reason: reasons[i],
                yesVotes: 0,
                noVotes: 0,
                executed: false,
                dismissed: false
            }));
        }

        emit DismissalProposed(proposalId, title, targets.length);
    }

    /// @notice Cổ đông bỏ phiếu bãi nhiệm riêng biệt cho từng người
    function voteDismissal(
        uint256 proposalId,
        uint256 targetIndex,
        bool supportDismissal
    )
        external
        whenNotPaused
        nonReentrant
    {
        DismissalProposal storage p = _dismissalProposals[proposalId];
        require(p.id != 0, "Proposal not found");
        require(block.timestamp <= p.deadline, "Voting ended");
        require(targetIndex < p.targets.length, "Invalid target index");
        require(!p.hasVotedTarget[msg.sender][targetIndex], "Already voted on this target");

        uint256 votes = shareToken.getPastVotes(msg.sender, p.snapshotBlock);
        require(votes > 0, "No voting power");

        p.hasVotedTarget[msg.sender][targetIndex] = true;

        if (supportDismissal) {
            p.targets[targetIndex].yesVotes += votes;
        } else {
            p.targets[targetIndex].noVotes += votes;
        }

        emit DismissalVoteCast(proposalId, targetIndex, msg.sender, supportDismissal, votes);
    }

    /// @notice Thực thi kết quả bãi nhiệm sau khi kết thúc bỏ phiếu
    function finalizeDismissal(uint256 proposalId) external nonReentrant {
        DismissalProposal storage p = _dismissalProposals[proposalId];
        require(p.id != 0, "Proposal not found");
        require(block.timestamp > p.deadline, "Voting not ended");
        require(!p.finalized, "Already finalized");

        for (uint256 i = 0; i < p.targets.length; i++) {
            DismissalTarget storage t = p.targets[i];
            if (!t.executed) {
                t.executed = true;
                uint256 totalVotes = t.yesVotes + t.noVotes;
                // Nếu > 50% số phiếu bầu chọn Đồng ý bãi nhiệm -> Tước quyền HĐQT ngay lập tức
                if (totalVotes > 0 && (t.yesVotes * 2 > totalVotes)) {
                    t.dismissed = true;
                    if (_isBoardMember[t.member]) {
                        _removeBoardMember(t.member, "Dismissed by shareholder vote");
                    }
                    emit DismissalFinalized(proposalId, i, t.member, true);
                } else {
                    emit DismissalFinalized(proposalId, i, t.member, false);
                }
            }
        }

        p.finalized = true;
    }

    // =========================================================
    //  TRUY VẤN DỮ LIỆU & BẢO MẬT BỎ PHIẾU
    // =========================================================

    function getElection(uint256 electionId)
        external
        view
        returns (
            string memory title,
            uint8 seats,
            ElectionType electionType,
            Status status,
            uint256 snapshotBlock,
            uint256 startTime,
            uint256 endTime,
            uint256 candidateCount,
            uint256 termStartTime,
            uint256 termEndTime
        )
    {
        Election storage e = _elections[electionId];
        Status effectiveStatus = _isAutoCancelled(e) ? Status.Cancelled : e.status;
        return (
            e.title,
            e.seats,
            e.electionType,
            effectiveStatus,
            e.snapshotBlock,
            e.startTime,
            e.endTime,
            e.candidates.length,
            e.termStartTime,
            e.termEndTime
        );
    }

    /// @notice Lấy thông tin ứng viên theo nguyên tắc "Bí mật lựa chọn":
    /// - Khi đang diễn ra: votes trả về 0, votesRevealed = false.
    /// - Khi đã đóng phiên: votes trả về thực tế, votesRevealed = true.
    function getCandidate(uint256 electionId, uint256 candidateId)
        external
        view
        returns (
            address wallet,
            string memory name,
            string memory profileCid,
            uint256 votes,
            bool votesRevealed
        )
    {
        Election storage e = _elections[electionId];
        Candidate storage c = e.candidates[candidateId];
        if (e.status == Status.Closed) {
            return (c.wallet, c.name, c.profileCid, c.votes, true);
        } else {
            return (c.wallet, c.name, c.profileCid, 0, false);
        }
    }

    /// @notice Tra cứu trạng thái cử tri theo nguyên tắc "Công khai quyền lực"
    function getVoterStatus(uint256 electionId, address voter)
        external
        view
        returns (bool hasVoted, uint256 votingPower)
    {
        Election storage e = _elections[electionId];
        hasVoted = e.hasVoted[voter];
        if (e.status == Status.None || e.status == Status.Registration) {
            votingPower = 0;
        } else {
            votingPower = shareToken.getPastVotes(voter, e.snapshotBlock) * e.seats;
        }
    }

    /// @notice Tỷ lệ và số lượng cử tri tham gia bỏ phiếu
    function getParticipation(uint256 electionId)
        external
        view
        returns (
            uint256 votersVoted,
            uint256 powerUsed,
            uint256 eligiblePower
        )
    {
        Election storage e = _elections[electionId];
        return (e.totalVotersVoted, e.totalVotingPowerUsed, e.totalEligiblePower);
    }

    function hasVotedCheck(uint256 electionId, address voter) external view returns (bool) {
        return _elections[electionId].hasVoted[voter];
    }

    function votingPowerOf(uint256 electionId, address voter) external view returns (uint256) {
        Election storage e = _elections[electionId];
        if (e.status == Status.None || e.status == Status.Registration) return 0;
        return shareToken.getPastVotes(voter, e.snapshotBlock) * e.seats;
    }

    function getWinners(uint256 electionId)
        external
        view
        inStatus(electionId, Status.Closed)
        returns (uint256[] memory winners, bool tied)
    {
        Election storage e = _elections[electionId];
        uint256 n = e.candidates.length;
        uint256[] memory order = new uint256[](n);
        for (uint256 i = 0; i < n; i++) order[i] = i;

        for (uint256 i = 0; i < n; i++) {
            uint256 best = i;
            for (uint256 j = i + 1; j < n; j++) {
                if (e.candidates[order[j]].votes > e.candidates[order[best]].votes) best = j;
            }
            (order[i], order[best]) = (order[best], order[i]);
        }

        winners = new uint256[](e.seats);
        for (uint256 i = 0; i < e.seats; i++) winners[i] = order[i];
        tied = n > e.seats && e.candidates[order[e.seats - 1]].votes == e.candidates[order[e.seats]].votes;
    }

    // =========================================================
    //  KIỂM TRA TƯ CÁCH THÀNH VIÊN HĐQT & NHIỆM KỲ
    // =========================================================

    /// @notice Kiểm tra thành viên có đang là HĐQT hợp lệ hay không:
    /// 1. Phải nằm trong danh sách HĐQT.
    /// 2. Bắt buộc phải còn nắm giữ ít nhất 1 cổ phần (balance > 0).
    /// 3. Thời gian hiện tại phải nằm trong khung thời gian của nhiệm kỳ.
    function isCurrentlyBoardMember(address user) external view returns (bool) {
        return _checkActiveBoardMember(user);
    }

    function _checkActiveBoardMember(address user) internal view returns (bool) {
        if (!_isBoardMember[user]) return false;

        // Tự động mất tư cách nếu bán hết toàn bộ cổ phần
        if (shareTokenERC20.balanceOf(user) == 0) return false;

        MemberTermInfo storage info = _memberTermInfo[user];
        if (info.resignedOrDismissed) return false;

        Term storage term = _terms[info.termId];
        if (!term.active) return false;

        // Kiểm tra khung thời gian nhiệm kỳ
        if (block.timestamp < term.startTime || block.timestamp > term.endTime) {
            return false;
        }

        return true;
    }

    function getCurrentBoard() external view returns (address[] memory activeMembers) {
        uint256 count = 0;
        for (uint256 i = 0; i < _currentBoard.length; i++) {
            if (_checkActiveBoardMember(_currentBoard[i])) {
                count++;
            }
        }

        activeMembers = new address[](count);
        uint256 idx = 0;
        for (uint256 i = 0; i < _currentBoard.length; i++) {
            if (_checkActiveBoardMember(_currentBoard[i])) {
                activeMembers[idx++] = _currentBoard[i];
            }
        }
    }

    function getTerm(uint256 termId)
        external
        view
        returns (
            uint256 id,
            uint256 electionId,
            uint256 startTime,
            uint256 endTime,
            bool active
        )
    {
        Term storage t = _terms[termId];
        return (t.termId, t.electionId, t.startTime, t.endTime, t.active);
    }

    function getMemberCurrentTerm(address member)
        external
        view
        returns (
            uint256 termId,
            uint256 startTime,
            uint256 endTime,
            uint256 joinedAt,
            bool isSupplementary,
            bool isActive
        )
    {
        MemberTermInfo storage info = _memberTermInfo[member];
        termId = info.termId;
        joinedAt = info.joinedAt;
        isSupplementary = info.isSupplementary;
        Term storage t = _terms[termId];
        startTime = t.startTime;
        endTime = t.endTime;
        isActive = _checkActiveBoardMember(member);
    }

    function getDismissalProposal(uint256 proposalId)
        external
        view
        returns (
            uint256 id,
            string memory title,
            uint256 deadline,
            bool finalized,
            uint256 targetCount
        )
    {
        DismissalProposal storage p = _dismissalProposals[proposalId];
        return (p.id, p.title, p.deadline, p.finalized, p.targets.length);
    }

    function getDismissalTarget(uint256 proposalId, uint256 targetIndex)
        external
        view
        returns (
            address member,
            string memory reason,
            uint256 yesVotes,
            uint256 noVotes,
            bool executed,
            bool dismissed
        )
    {
        DismissalTarget storage t = _dismissalProposals[proposalId].targets[targetIndex];
        return (t.member, t.reason, t.yesVotes, t.noVotes, t.executed, t.dismissed);
    }

    // =========================================================
    //  NỘI BỘ (INTERNAL HELPERS)
    // =========================================================

    function _isAutoCancelled(Election storage e) internal view returns (bool) {
        return e.status == Status.Registration
            && e.startTime > 0
            && block.timestamp >= e.startTime
            && e.candidates.length < e.seats;
    }

    function _addBoardMember(address member, uint256 termId, bool isSupplementary) internal {
        _isBoardMember[member] = true;
        _currentBoard.push(member);
        _memberTermInfo[member] = MemberTermInfo({
            termId: termId,
            joinedAt: block.timestamp,
            isSupplementary: isSupplementary,
            resignedOrDismissed: false
        });
        _termMembers[termId].push(member);
        emit BoardMemberAdded(member);
    }

    function _removeBoardMember(address member, string memory reason) internal {
        _isBoardMember[member] = false;
        _memberTermInfo[member].resignedOrDismissed = true;

        // Xóa khỏi danh sách _currentBoard
        for (uint256 i = 0; i < _currentBoard.length; i++) {
            if (_currentBoard[i] == member) {
                _currentBoard[i] = _currentBoard[_currentBoard.length - 1];
                _currentBoard.pop();
                break;
            }
        }

        emit BoardMemberRemoved(member, reason);
    }

    function _clearBoard(string memory reason) internal {
        for (uint256 i = 0; i < _currentBoard.length; i++) {
            address member = _currentBoard[i];
            _isBoardMember[member] = false;
            _memberTermInfo[member].resignedOrDismissed = true;
            emit BoardMemberRemoved(member, reason);
        }
        delete _currentBoard;

        if (currentTermId != 0) {
            _terms[currentTermId].active = false;
        }
    }

    function _finalizeElectedBoard(
        uint256 electionId,
        Election storage e,
        address[] memory elected
    ) internal {
        e.status = Status.Closed;

        if (e.electionType == ElectionType.MAIN) {
            // Đóng nhiệm kỳ cũ và tạo nhiệm kỳ mới
            _clearBoard("New term started");

            currentTermId = ++termCount;
            _terms[currentTermId] = Term({
                termId: currentTermId,
                electionId: electionId,
                startTime: e.termStartTime,
                endTime: e.termEndTime,
                active: true
            });

            emit TermCreated(currentTermId, electionId, e.termStartTime, e.termEndTime);

            for (uint256 i = 0; i < elected.length; i++) {
                _addBoardMember(elected[i], currentTermId, false);
            }
        } else {
            // SUPPLEMENTARY: Giữ nguyên HĐQT hiện tại, thêm thành viên mới vào nhiệm kỳ hiện hành
            for (uint256 i = 0; i < elected.length; i++) {
                if (!_isBoardMember[elected[i]]) {
                    _addBoardMember(elected[i], currentTermId, true);
                }
            }
        }

        emit ElectionFinalized(electionId, e.electionType, _currentBoard);
    }

    function _sortCandidateIndices(uint256 electionId) internal view returns (uint256[] memory order) {
        Election storage e = _elections[electionId];
        uint256 n = e.candidates.length;
        order = new uint256[](n);
        for (uint256 i = 0; i < n; i++) order[i] = i;

        for (uint256 i = 0; i < n; i++) {
            uint256 best = i;
            for (uint256 j = i + 1; j < n; j++) {
                if (e.candidates[order[j]].votes > e.candidates[order[best]].votes) best = j;
            }
            (order[i], order[best]) = (order[best], order[i]);
        }
    }
}
