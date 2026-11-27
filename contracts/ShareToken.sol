// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Votes.sol";
import "@openzeppelin/contracts/utils/Nonces.sol";
import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IBoardElectionChecker {
    function isCurrentlyBoardMember(address user) external view returns (bool);
    function getCurrentBoard() external view returns (address[] memory);
}

/// @title ShareToken - Cổ phần biểu quyết chuẩn Treasury & Tăng vốn Governance
/// @notice 1 token = 1 cổ phần (decimals = 0).
/// - 100% tổng cung đúc sẵn vào Treasury khi deploy.
/// - Admin dùng ALLOCATOR_ROLE để chuyển cổ phần cho cổ đông mới.
/// - Thu hồi (reclaim) cổ phần về lại Treasury.
/// - Tăng vốn (Mint thêm) chỉ được thực thi khi HĐQT biểu quyết đạt >50% số phiếu.
contract ShareToken is ERC20, ERC20Permit, ERC20Votes, AccessControl, ReentrancyGuard {
    bytes32 public constant ALLOCATOR_ROLE = keccak256("ALLOCATOR_ROLE");

    address public immutable treasury;
    IBoardElectionChecker public boardElection;
    bool public isBoardElectionSet;

    struct MintProposal {
        uint256 id;
        uint256 amount;
        string reason;
        uint256 createdAt;
        uint256 deadline;
        uint256 yesVotes;
        bool executed;
        bool cancelled;
        mapping(address => bool) hasVoted;
    }

    uint256 public proposalCount;
    mapping(uint256 => MintProposal) private _proposals;

    event SharesAllocated(address indexed to, uint256 amount);
    event SharesReclaimed(address indexed from, uint256 amount);
    event BoardElectionContractSet(address indexed boardElection);
    event MintProposed(uint256 indexed proposalId, address indexed proposer, uint256 amount, string reason);
    event MintVoted(uint256 indexed proposalId, address indexed voter);
    event MintExecuted(uint256 indexed proposalId, uint256 amount);
    event MintCancelled(uint256 indexed proposalId);

    constructor(
        address admin,
        address _treasury,
        uint256 initialSupply
    ) ERC20("Share Token", "SHARE") ERC20Permit("Share Token") {
        require(admin != address(0), "Zero admin");
        require(_treasury != address(0), "Zero treasury");
        require(initialSupply > 0, "Zero supply");

        treasury = _treasury;

        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(ALLOCATOR_ROLE, admin);

        // Đúc 100% cổ phần ban đầu vào ví Quỹ (Treasury)
        _mint(_treasury, initialSupply);
    }

    function decimals() public pure override returns (uint8) {
        return 0;
    }

    /// @notice Kết nối với BoardElection contract (chỉ gọi 1 lần bởi Admin)
    function setBoardElection(address _boardElection) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(!isBoardElectionSet, "Already set");
        require(_boardElection != address(0), "Zero address");
        boardElection = IBoardElectionChecker(_boardElection);
        isBoardElectionSet = true;
        emit BoardElectionContractSet(_boardElection);
    }

    /// @notice Phân phối cổ phần từ Treasury sang ví cổ đông mới hoặc thưởng ESOP
    function allocateShares(address to, uint256 amount) external onlyRole(ALLOCATOR_ROLE) nonReentrant {
        require(to != address(0), "Zero recipient");
        require(to != treasury, "Cannot allocate to treasury");
        require(balanceOf(treasury) >= amount, "Treasury insufficient shares");

        _transfer(treasury, to, amount);
        emit SharesAllocated(to, amount);
    }

    /// @notice Thu hồi cổ phần về lại Treasury (khi nhân viên nghỉ việc hoặc vi phạm)
    /// @dev Có thể gọi nếu Admin có allowance hoặc chính sách cam kết rút về Treasury
    function reclaimShares(address from, uint256 amount) external onlyRole(ALLOCATOR_ROLE) nonReentrant {
        require(from != address(0), "Zero from");
        require(balanceOf(from) >= amount, "Insufficient shares to reclaim");

        // Nếu caller có allowance từ cổ đông thì tiêu trừ allowance, nếu admin có quyền tối cao thì transfer trực tiếp về treasury
        if (allowance(from, msg.sender) >= amount) {
            _spendAllowance(from, msg.sender, amount);
        }
        _transfer(from, treasury, amount);
        emit SharesReclaimed(from, amount);
    }

    // =========================================================
    //  QUẢN TRỊ TĂNG VỐN ĐIỀU LỆ (GOVERNANCE MINT BỞI HĐQT)
    // =========================================================

    modifier onlyActiveBoardMember() {
        require(isBoardElectionSet, "BoardElection not configured");
        require(boardElection.isCurrentlyBoardMember(msg.sender), "Caller is not an active Board Member");
        _;
    }

    /// @notice Thành viên HĐQT tạo đề xuất phát hành thêm cổ phần (Tăng vốn điều lệ)
    function proposeMint(uint256 amount, string calldata reason, uint256 votingDuration)
        external
        onlyActiveBoardMember
        returns (uint256 proposalId)
    {
        require(amount > 0, "Amount must be > 0");
        require(votingDuration >= 1 days, "Voting duration at least 1 day");

        proposalId = ++proposalCount;
        MintProposal storage p = _proposals[proposalId];
        p.id = proposalId;
        p.amount = amount;
        p.reason = reason;
        p.createdAt = block.timestamp;
        p.deadline = block.timestamp + votingDuration;

        // Người đề xuất tự động tính 1 phiếu đồng ý
        p.hasVoted[msg.sender] = true;
        p.yesVotes = 1;

        emit MintProposed(proposalId, msg.sender, amount, reason);
        emit MintVoted(proposalId, msg.sender);
    }

    /// @notice Thành viên HĐQT bỏ phiếu đồng ý tăng vốn
    function voteMint(uint256 proposalId) external onlyActiveBoardMember {
        MintProposal storage p = _proposals[proposalId];
        require(p.id != 0, "Proposal not found");
        require(block.timestamp <= p.deadline, "Voting ended");
        require(!p.hasVoted[msg.sender], "Already voted");
        require(!p.executed && !p.cancelled, "Proposal not active");

        p.hasVoted[msg.sender] = true;
        p.yesVotes++;

        emit MintVoted(proposalId, msg.sender);
    }

    /// @notice Thực thi đúc thêm cổ phần vào Treasury khi đạt >50% số ghế HĐQT đồng thuận
    function executeMint(uint256 proposalId) external nonReentrant {
        MintProposal storage p = _proposals[proposalId];
        require(p.id != 0, "Proposal not found");
        require(!p.executed && !p.cancelled, "Proposal closed");

        address[] memory board = boardElection.getCurrentBoard();
        uint256 boardSize = board.length;
        require(boardSize > 0, "Board has no members");

        // Điều kiện: > 50% số ghế HĐQT hiện tại đồng ý
        require(p.yesVotes * 2 > boardSize, "Quorum not met (>50% board required)");

        p.executed = true;
        _mint(treasury, p.amount); // Đúc đúng số cổ phần vào ví Quỹ

        emit MintExecuted(proposalId, p.amount);
    }

    function cancelProposal(uint256 proposalId) external onlyRole(DEFAULT_ADMIN_ROLE) {
        MintProposal storage p = _proposals[proposalId];
        require(p.id != 0, "Proposal not found");
        require(!p.executed && !p.cancelled, "Already finalized");

        p.cancelled = true;
        emit MintCancelled(proposalId);
    }

    function getProposal(uint256 proposalId)
        external
        view
        returns (
            uint256 id,
            uint256 amount,
            string memory reason,
            uint256 createdAt,
            uint256 deadline,
            uint256 yesVotes,
            bool executed,
            bool cancelled
        )
    {
        MintProposal storage p = _proposals[proposalId];
        return (
            p.id,
            p.amount,
            p.reason,
            p.createdAt,
            p.deadline,
            p.yesVotes,
            p.executed,
            p.cancelled
        );
    }

    function hasVotedProposal(uint256 proposalId, address voter) external view returns (bool) {
        return _proposals[proposalId].hasVoted[voter];
    }

    // =========================================================
    //  GHI ĐÈ BẮT BUỘC DO KẾ THỪA ERC20 & ERC20Votes
    // =========================================================

    function _update(address from, address to, uint256 value)
        internal
        override(ERC20, ERC20Votes)
    {
        if (to != address(0) && delegates(to) == address(0)) {
            _delegate(to, to);
        }
        super._update(from, to, value);
    }

    function nonces(address owner)
        public
        view
        override(ERC20Permit, Nonces)
        returns (uint256)
    {
        return super.nonces(owner);
    }
}
