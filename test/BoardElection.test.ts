import { expect } from "chai";
import { network } from "hardhat";
import type { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";

const { ethers } = await network.create();

const DURATION = 3600; // 1 giờ
const MAIN = 0n;         // ElectionType.MAIN
const SUPPLEMENTARY = 1n; // ElectionType.SUPPLEMENTARY
const INITIAL_SUPPLY = 1_000_000n; // 1 triệu cổ phần

// ===================== FIXTURES =====================

async function deployFixture() {
  const signers = await ethers.getSigners();
  const [admin, treasury, alice, bob, carol, dave, eve, frank, grace] = signers;

  // Deploy ShareToken với cơ chế Treasury (100% cổ phần ban đầu vào ví treasury)
  const TokenFactory = await ethers.getContractFactory("ShareToken");
  const token = await TokenFactory.deploy(admin.address, treasury.address, INITIAL_SUPPLY);
  await token.waitForDeployment();

  // Deploy BoardElection
  const ElectionFactory = await ethers.getContractFactory("BoardElection");
  const election = await ElectionFactory.deploy(await token.getAddress(), admin.address);
  await election.waitForDeployment();

  // Kết nối ShareToken với BoardElection để hỗ trợ Governance Mint
  await token.connect(admin).setBoardElection(await election.getAddress());

  // Phân phối cổ phần từ Treasury cho cổ đông:
  // Alice: 60, Bob: 25, Carol: 35, Dave: 10, Eve: 10, Frank: 10, Grace: 10
  await token.connect(admin).allocateShares(alice.address, 60n);
  await token.connect(admin).allocateShares(bob.address, 25n);
  await token.connect(admin).allocateShares(carol.address, 35n);
  await token.connect(admin).allocateShares(dave.address, 10n);
  await token.connect(admin).allocateShares(eve.address, 10n);
  await token.connect(admin).allocateShares(frank.address, 10n);
  await token.connect(admin).allocateShares(grace.address, 10n);

  return { token, election, admin, treasury, alice, bob, carol, dave, eve, frank, grace };
}

// ===================== TESTS =====================

describe("ShareToken - Chuẩn Treasury & Governance Mint", function () {
  it("TC01 - Đúc 100% tổng cung vào Treasury khi deploy", async function () {
    const { token, treasury } = await deployFixture();
    expect(await token.decimals()).to.equal(0n);
    // Tổng 1.000.000 CP - (60 + 25 + 35 + 10*4) = 1.000.000 - 160 = 999.840 CP còn lại trong Treasury
    expect(await token.balanceOf(treasury.address)).to.equal(999840n);
  });

  it("TC02 - AllocateShares chuyển token từ Treasury sang cổ đông", async function () {
    const { token, admin, treasury, eve } = await deployFixture();
    const prevEve = await token.balanceOf(eve.address);
    const prevTreasury = await token.balanceOf(treasury.address);

    await token.connect(admin).allocateShares(eve.address, 50n);

    expect(await token.balanceOf(eve.address)).to.equal(prevEve + 50n);
    expect(await token.balanceOf(treasury.address)).to.equal(prevTreasury - 50n);
  });

  it("TC03 - ReclaimShares thu hồi cổ phần về lại Treasury", async function () {
    const { token, admin, treasury, eve } = await deployFixture();
    const prevTreasury = await token.balanceOf(treasury.address);

    await token.connect(admin).reclaimShares(eve.address, 5n);

    expect(await token.balanceOf(eve.address)).to.equal(5n);
    expect(await token.balanceOf(treasury.address)).to.equal(prevTreasury + 5n);
  });

  it("TC04 - Tài khoản không có ALLOCATOR_ROLE không thể phân phối cổ phần", async function () {
    const { token, alice, bob } = await deployFixture();
    await expect(
      token.connect(alice).allocateShares(bob.address, 10n)
    ).to.be.revertedWithCustomError(token, "AccessControlUnauthorizedAccount");
  });
});

describe("BoardElection - Bầu cử & Quản lý Nhiệm kỳ (Term Timing)", function () {
  it("TC05 - Tạo kỳ bầu cử MAIN yêu cầu thời gian nhiệm kỳ hợp lệ", async function () {
    const { election, admin } = await deployFixture();
    const now = Math.floor(Date.now() / 1000);
    const termStart = now + 1000;
    const termEnd = termStart + 365 * 86400;

    await expect(
      election.connect(admin).createElection("HDQT 2027", 3, MAIN, 0, 0)
    ).to.be.revertedWith("Invalid term times for MAIN election");

    await expect(
      election.connect(admin).createElection("HDQT 2027", 3, MAIN, termStart, termEnd)
    ).to.emit(election, "ElectionCreated");
  });

  it("TC05b - Chặn tạo 2 cuộc bầu cử MAIN có thời gian bỏ phiếu chồng lấn nhau (poll_start đến poll_end)", async function () {
    const { election, admin } = await deployFixture();
    const now = Math.floor(Date.now() / 1000);
    const pollStart1 = now + 100;
    const pollEnd1 = now + 500;
    const termStart1 = now + 1000;
    const termEnd1 = now + 2000;

    // Kỳ 1: Poll [now+100, now+500], Term [now+1000, now+2000]
    await election.connect(admin)["createElection(string,uint8,uint8,uint256,uint256,uint256,uint256)"](
      "HDQT MAIN 1",
      3,
      MAIN,
      pollStart1,
      pollEnd1,
      termStart1,
      termEnd1
    );

    // Kỳ 2 có thời gian bỏ phiếu giao nhau: Poll [now+300, now+700] (Term [now+2500, now+3500] không trùng)
    await expect(
      election.connect(admin)["createElection(string,uint8,uint8,uint256,uint256,uint256,uint256)"](
        "HDQT MAIN 2",
        3,
        MAIN,
        now + 300,
        now + 700,
        now + 2500,
        now + 3500
      )
    ).to.be.revertedWith("MAIN election poll time overlaps with another MAIN election");
  });

  it("TC05c - Chặn tạo 2 cuộc bầu cử MAIN có thời gian hiệu lực nhiệm kỳ chồng lấn nhau (term_start đến term_end)", async function () {
    const { election, admin } = await deployFixture();
    const now = Math.floor(Date.now() / 1000);
    const pollStart1 = now + 100;
    const pollEnd1 = now + 500;
    const termStart1 = now + 1000;
    const termEnd1 = now + 2000;

    await election.connect(admin)["createElection(string,uint8,uint8,uint256,uint256,uint256,uint256)"](
      "HDQT MAIN 1",
      3,
      MAIN,
      pollStart1,
      pollEnd1,
      termStart1,
      termEnd1
    );

    // Kỳ 2: Poll [now+600, now+800] không trùng poll 1, nhưng Term [now+1500, now+2500] trùng với Term 1 [now+1000, now+2000]
    await expect(
      election.connect(admin)["createElection(string,uint8,uint8,uint256,uint256,uint256,uint256)"](
        "HDQT MAIN 2",
        3,
        MAIN,
        now + 600,
        now + 800,
        now + 1500,
        now + 2500
      )
    ).to.be.revertedWith("MAIN election term overlaps with another MAIN election term");
  });

  it("TC05d - Cho phép mở cuộc bỏ phiếu bầu cử mới diễn ra trong lúc nhiệm kỳ cũ đang chạy", async function () {
    const { election, admin } = await deployFixture();
    const now = Math.floor(Date.now() / 1000);

    // Kỳ 1 (Nhiệm kỳ 2026-2027):
    // Poll đã diễn ra từ 2 tháng trước trong vòng 12 tiếng
    // Nhiệm kỳ đang có hiệu lực chạy suốt 1 năm: [now - 50 ngày, now + 315 ngày]
    const pollStart1 = now - 60 * 86400;
    const pollEnd1 = pollStart1 + 12 * 3600;
    const termStart1 = now - 50 * 86400;
    const termEnd1 = now + 315 * 86400;

    await election.connect(admin)["createElection(string,uint8,uint8,uint256,uint256,uint256,uint256)"](
      "HDQT 2026-2027",
      3,
      MAIN,
      pollStart1,
      pollEnd1,
      termStart1,
      termEnd1
    );

    // Kỳ 2 (Bầu cho Nhiệm kỳ 2027-2028):
    // Mở bỏ phiếu vào tháng 11/2026 trong vòng 24 tiếng (NẰM TRONG LÚC NHIỆM KỲ CŨ ĐANG CHẠY)
    // Thời gian hiệu lực nhiệm kỳ mới: [termEnd1, termEnd1 + 365 ngày] (KHÔNG TRÙNG NHIỆM KỲ CŨ)
    const pollStart2 = now + 5 * 86400;
    const pollEnd2 = pollStart2 + 24 * 3600;
    const termStart2 = termEnd1;
    const termEnd2 = termEnd1 + 365 * 86400;

    // Phải tạo thành công hoàn toàn mà không bị lỗi
    await expect(
      election.connect(admin)["createElection(string,uint8,uint8,uint256,uint256,uint256,uint256)"](
        "HDQT 2027-2028",
        3,
        MAIN,
        pollStart2,
        pollEnd2,
        termStart2,
        termEnd2
      )
    ).to.emit(election, "ElectionCreated");

    // Kiểm tra thông tin kỳ 2 lưu on-chain chính xác
    const el2 = await election.getElection(2);
    expect(el2.title).to.equal("HDQT 2027-2028");
    expect(el2.startTime).to.equal(BigInt(pollStart2));
    expect(el2.endTime).to.equal(BigInt(pollEnd2));
    expect(el2.termStartTime).to.equal(BigInt(termStart2));
    expect(el2.termEndTime).to.equal(BigInt(termEnd2));
  });

  it("TC05e - startVoting ngăn chặn 2 cuộc bầu cử MAIN đồng thời ở trạng thái Voting", async function () {
    const { election, admin, dave, eve, frank, grace } = await deployFixture();
    const latestBlock = await ethers.provider.getBlock("latest");
    const now = latestBlock!.timestamp;

    // Tạo 2 kỳ MAIN không trùng poll hay term trên lịch dự kiến
    await election.connect(admin)["createElection(string,uint8,uint8,uint256,uint256,uint256,uint256)"](
      "HDQT K1",
      2,
      MAIN,
      now + 100,
      now + 1000,
      now + 2000,
      now + 4000
    );
    await election.connect(admin)["createElection(string,uint8,uint8,uint256,uint256,uint256,uint256)"](
      "HDQT K2",
      2,
      MAIN,
      now + 1100,
      now + 1900,
      now + 4100,
      now + 6000
    );

    await election.connect(admin).addCandidate(1, dave.address, "Dave", "cid1");
    await election.connect(admin).addCandidate(1, eve.address, "Eve", "cid2");
    await election.connect(admin).addCandidate(2, frank.address, "Frank", "cid3");
    await election.connect(admin).addCandidate(2, grace.address, "Grace", "cid4");

    // Mở phiên cho Kỳ 1
    await election.connect(admin).startVoting(1, 3600);

    // Cố gắng mở phiên cho Kỳ 2 khi Kỳ 1 đang Voting -> Phải revert
    await expect(
      election.connect(admin).startVoting(2, 3600)
    ).to.be.revertedWith("Another MAIN election is currently voting");
  });

  it("TC05f - cancelElection hủy kỳ ở Registration và cho phép tạo lại kỳ MAIN mới cùng thời gian", async function () {
    const { election, admin, alice } = await deployFixture();
    const now = Math.floor(Date.now() / 1000);
    const pollStart = now + 100;
    const pollEnd = now + 1000;
    const termStart = now + 2000;
    const termEnd = now + 5000;

    // Tạo kỳ 1 ở Registration
    await election.connect(admin)["createElection(string,uint8,uint8,uint256,uint256,uint256,uint256)"](
      "HDQT 2027 L1",
      3,
      MAIN,
      pollStart,
      pollEnd,
      termStart,
      termEnd
    );

    // User thường không được hủy
    await expect(
      election.connect(alice).cancelElection(1)
    ).to.be.revertedWithCustomError(election, "AccessControlUnauthorizedAccount");

    // Admin hủy kỳ 1 do chưa đủ ứng viên
    await expect(election.connect(admin).cancelElection(1))
      .to.emit(election, "ElectionCancelled")
      .withArgs(1n);

    // Trạng thái kỳ 1 chuyển sang Cancelled (4)
    const el1 = await election.getElection(1);
    expect(el1.status).to.equal(4n);

    // Không thể hủy lại hoặc mở phiên kỳ đã hủy
    await expect(election.connect(admin).cancelElection(1)).to.be.revertedWith("Invalid election status");
    await expect(election.connect(admin).startVoting(1, 3600)).to.be.revertedWith("Invalid election status");

    // Tạo lại kỳ MAIN mới với CÙNG khung giờ bỏ phiếu & khung nhiệm kỳ -> Thành công vì kỳ 1 đã Cancelled
    await expect(
      election.connect(admin)["createElection(string,uint8,uint8,uint256,uint256,uint256,uint256)"](
        "HDQT 2027 L2",
        3,
        MAIN,
        pollStart,
        pollEnd,
        termStart,
        termEnd
      )
    ).to.emit(election, "ElectionCreated");
  });

  it("TC05g - Bầu bổ sung (SUPPLEMENTARY) yêu cầu đã có nhiệm kỳ chính đang hoạt động", async function () {
    const { election, admin } = await deployFixture();
    await expect(
      election.connect(admin).createElection("HDQT BO SUNG", 1, SUPPLEMENTARY, 0, 0)
    ).to.be.revertedWith("No active term for SUPPLEMENTARY election");
  });

  it("TC05i - Giới hạn thời gian mở/đóng <= 24h và ứng viên tự đăng ký ứng cử (selfRegisterCandidate)", async function () {
    const { election, admin, alice, bob, dave } = await deployFixture();
    const latestBlock = await ethers.provider.getBlock("latest");
    const now = latestBlock!.timestamp;

    // Không cho tạo kỳ có thời gian bỏ phiếu > 24h
    await expect(
      election.connect(admin)["createElection(string,uint8,uint8,uint256,uint256,uint256,uint256)"](
        "HDQT Qua 24h",
        2,
        MAIN,
        now + 100,
        now + 100 + 25 * 3600,
        now + 2000,
        now + 365 * 86400
      )
    ).to.be.revertedWith("Poll duration exceeds 24 hours");

    // Tạo kỳ hợp lệ trong 24h
    await election.connect(admin)["createElection(string,uint8,uint8,uint256,uint256,uint256,uint256)"](
      "HDQT 24h",
      2,
      MAIN,
      now + 100,
      now + 100 + 24 * 3600,
      now - 10,
      now + 365 * 86400
    );

    // Ứng viên tự bấm ứng cử
    await expect(election.connect(dave).selfRegisterCandidate(1, "Dave", "ipfs://dave"))
      .to.emit(election, "CandidateAdded")
      .withArgs(1n, 0n, dave.address, "Dave");
    await expect(election.connect(bob).selfRegisterCandidate(1, "Bob", "ipfs://bob"))
      .to.emit(election, "CandidateAdded");

    // Không thể tự ứng cử trùng 2 lần
    await expect(
      election.connect(dave).selfRegisterCandidate(1, "Dave", "ipfs://dave")
    ).to.be.revertedWith("Duplicate candidate");

    // startVoting quá 24h bị chặn
    await expect(
      election.connect(admin).startVoting(1, 25 * 3600)
    ).to.be.revertedWith("Duration must be between 1s and 24h");

    await election.connect(admin).startVoting(1, 24 * 3600);
    await election.connect(alice).vote(1, [0n, 1n], [60n, 40n]);

    const evm = ethers.provider as any;
    await evm.send("evm_increaseTime", [24 * 3600 + 10]);
    await evm.send("evm_mine", []);
    await election.connect(admin).finalizeElection(1);

    // Kỳ SUPPLEMENTARY chặn thành viên HĐQT đương nhiệm (Dave) tự ứng cử
    await election.connect(admin).createElection("HDQT Bo Sung", 1, SUPPLEMENTARY, 0, 0);
    await expect(
      election.connect(dave).selfRegisterCandidate(2, "Dave", "ipfs://dave")
    ).to.be.revertedWith("Current board member cannot run in supplementary election");
  });

  it("TC05h - Tự động hủy khi đến thời gian bắt đầu mà số ứng viên < số ghế", async function () {
    const { election, admin, dave, eve } = await deployFixture();
    const latestBlock = await ethers.provider.getBlock("latest");
    const now = latestBlock!.timestamp;

    const pollStart = now + 100;
    const pollEnd = now + 1000;
    const termStart = now + 2000;
    const termEnd = now + 5000;

    // Tạo kỳ 3 ghế nhưng chỉ thêm 1 ứng viên
    await election.connect(admin)["createElection(string,uint8,uint8,uint256,uint256,uint256,uint256)"](
      "HDQT Thieu Ung Vien",
      3,
      MAIN,
      pollStart,
      pollEnd,
      termStart,
      termEnd
    );
    await election.connect(admin).addCandidate(1, dave.address, "Dave", "cid1");

    // Tua thời gian vượt quá pollStart (đã đến giờ mở phiên)
    const evm = ethers.provider as any;
    await evm.send("evm_increaseTime", [120]);
    await evm.send("evm_mine", []);

    // getElection tự động trả về trạng thái Cancelled (4)
    const el1 = await election.getElection(1);
    expect(el1.status).to.equal(4n);

    // Không thể thêm ứng viên hay mở phiên nữa
    await expect(
      election.connect(admin).addCandidate(1, eve.address, "Eve", "cid2")
    ).to.be.revertedWith("Election cancelled: insufficient candidates before startTime");
    await expect(
      election.connect(admin).startVoting(1, 3600)
    ).to.be.revertedWith("Election cancelled: insufficient candidates before startTime");

    // Cho phép tạo lại kỳ MAIN mới cùng khung nhiệm kỳ ngay lập tức
    await expect(
      election.connect(admin)["createElection(string,uint8,uint8,uint256,uint256,uint256,uint256)"](
        "HDQT Moi Thay The",
        3,
        MAIN,
        now + 200,
        now + 1200,
        termStart,
        termEnd
      )
    ).to.emit(election, "ElectionCreated");

    // Đồng bộ trạng thái Cancelled on-chain qua cancelExpiredElection
    await expect(election.cancelExpiredElection(1))
      .to.emit(election, "ElectionCancelled")
      .withArgs(1n);
  });

  it("TC06 - Quy tắc 'Bí mật lựa chọn': Ẩn số phiếu khi đang bầu cử và công khai khi kết thúc", async function () {
    const { election, admin, alice, dave, eve, frank } = await deployFixture();
    const now = Math.floor(Date.now() / 1000);
    const termStart = now - 100;
    const termEnd = now + 365 * 86400;

    await election.connect(admin).createElection("HDQT 2027", 2, MAIN, termStart, termEnd);
    await election.connect(admin).addCandidate(1, dave.address, "Dave", "cid-dave");
    await election.connect(admin).addCandidate(1, eve.address, "Eve", "cid-eve");
    await election.connect(admin).addCandidate(1, frank.address, "Frank", "cid-frank");

    await election.connect(admin).startVoting(1, DURATION);

    // Alice dồn 60 phiếu cho Dave và 10 phiếu cho Eve (tránh đồng phiếu 0-0 giữa Eve và Frank)
    await election.connect(alice).vote(1, [0n, 1n], [60n, 10n]);

    // Trong lúc Voting: votes trả về 0, votesRevealed = false
    const cand = await election.getCandidate(1, 0);
    expect(cand.votes).to.equal(0n);
    expect(cand.votesRevealed).to.equal(false);

    // Kiểm tra tỷ lệ tham gia (Participation)
    const [votersVoted, powerUsed] = await election.getParticipation(1);
    expect(votersVoted).to.equal(1n);
    expect(powerUsed).to.equal(70n);

    // Kết thúc bỏ phiếu
    const evm = ethers.provider as any;
    await evm.send("evm_increaseTime", [DURATION + 10]);
    await evm.send("evm_mine", []);
    await election.connect(admin).finalizeElection(1);

    // Sau khi finalize: votesRevealed = true và votes hiển thị chính xác
    const candAfter = await election.getCandidate(1, 0);
    expect(candAfter.votes).to.equal(60n);
    expect(candAfter.votesRevealed).to.equal(true);
  });

  it("TC06b - Đồng phiếu (Tie-breaker): Chặn finalizeElection thường và cho Admin chọn trong nhóm đồng phiếu", async function () {
    const { election, admin, alice, bob, carol, dave, eve, frank, grace } = await deployFixture();
    const latestBlock = await ethers.provider.getBlock("latest");
    const now = latestBlock!.timestamp;

    // Kịch bản 1: 3 ghế, 5 ứng viên: 2 người cao phiếu hơn (Dave=100, Eve=80), 3 người sau đồng phiếu 20 (Frank, Grace, Carol)
    await election.connect(admin).createElection("HDQT Tie 1", 3, MAIN, now + 1000, now + 365 * 86400);
    await election.connect(admin).addCandidate(1, dave.address, "Dave", "c1");   // 0
    await election.connect(admin).addCandidate(1, eve.address, "Eve", "c2");     // 1
    await election.connect(admin).addCandidate(1, frank.address, "Frank", "c3"); // 2
    await election.connect(admin).addCandidate(1, grace.address, "Grace", "c4"); // 3
    await election.connect(admin).addCandidate(1, carol.address, "Carol", "c5"); // 4
    await election.connect(admin).startVoting(1, DURATION);

    // Alice (max 180): Dave=100, Eve=80
    await election.connect(alice).vote(1, [0n, 1n], [100n, 80n]);
    // Bob (max 75): Frank=20, Grace=20, Carol=20
    await election.connect(bob).vote(1, [2n, 3n, 4n], [20n, 20n, 20n]);

    const evm = ethers.provider as any;
    await evm.send("evm_increaseTime", [DURATION + 10]);
    await evm.send("evm_mine", []);

    // finalizeElection thường bị chặn vì có đồng phiếu ở ghế thứ 3
    await expect(
      election.connect(admin).finalizeElection(1)
    ).to.be.revertedWith("Tie detected: use finalizeElectionWithTieBreaker");

    // Admin cố tình chọn Dave (không thuộc nhóm đồng phiếu) -> revert
    await expect(
      election.connect(admin).finalizeElectionWithTieBreaker(1, [0n])
    ).to.be.revertedWith("Candidate is not in the tied group");

    // Admin cố tình chọn 2 người thay vì 1 ghế còn thiếu -> revert
    await expect(
      election.connect(admin).finalizeElectionWithTieBreaker(1, [2n, 3n])
    ).to.be.revertedWith("Invalid chosen tie count");

    // Admin chọn Grace (ID 3) cho ghế thứ 3 -> Thành công, HĐQT gồm [Dave, Eve, Grace]
    await expect(election.connect(admin).finalizeElectionWithTieBreaker(1, [3n]))
      .to.emit(election, "TieBreakerResolved")
      .withArgs(1n, [3n]);

    const board1 = await election.getCurrentBoard();
    expect(board1.length).to.equal(3);
    expect(board1).to.include(dave.address);
    expect(board1).to.include(eve.address);
    expect(board1).to.include(grace.address);

    // Kịch bản 2: Cả 5 người đều bằng phiếu nhau (0 phiếu) cho 3 ghế -> Admin chọn 3 trong 5 người
    const ctx2 = await deployFixture();
    const now2 = (await ethers.provider.getBlock("latest"))!.timestamp;
    await ctx2.election.connect(ctx2.admin).createElection("HDQT Tie 2", 3, MAIN, now2 - 10, now2 + 365 * 86400);
    await ctx2.election.connect(ctx2.admin).addCandidate(1, ctx2.dave.address, "Dave", "c1");   // 0
    await ctx2.election.connect(ctx2.admin).addCandidate(1, ctx2.eve.address, "Eve", "c2");     // 1
    await ctx2.election.connect(ctx2.admin).addCandidate(1, ctx2.frank.address, "Frank", "c3"); // 2
    await ctx2.election.connect(ctx2.admin).addCandidate(1, ctx2.grace.address, "Grace", "c4"); // 3
    await ctx2.election.connect(ctx2.admin).addCandidate(1, ctx2.carol.address, "Carol", "c5"); // 4
    await ctx2.election.connect(ctx2.admin).startVoting(1, DURATION);

    await evm.send("evm_increaseTime", [DURATION + 10]);
    await evm.send("evm_mine", []);

    // Chặn chọn trùng lặp
    await expect(
      ctx2.election.connect(ctx2.admin).finalizeElectionWithTieBreaker(1, [1n, 1n, 3n])
    ).to.be.revertedWith("Duplicate chosen candidate");

    // Admin chọn [1, 3, 4] (Eve, Grace, Carol)
    await expect(ctx2.election.connect(ctx2.admin).finalizeElectionWithTieBreaker(1, [1n, 3n, 4n]))
      .to.emit(ctx2.election, "TieBreakerResolved");

    const board2 = await ctx2.election.getCurrentBoard();
    expect(board2.length).to.equal(3);
    expect(board2).to.include(ctx2.eve.address);
    expect(board2).to.include(ctx2.grace.address);
    expect(board2).to.include(ctx2.carol.address);
  });

  it("TC07 - Bầu bổ sung (SUPPLEMENTARY): Chặn thành viên đương nhiệm và mở rộng HĐQT", async function () {
    const { election, admin, alice, dave, eve, frank, grace } = await deployFixture();
    const now = Math.floor(Date.now() / 1000);
    const termStart = now - 100;
    const termEnd = now + 365 * 86400;

    // Bầu cử MAIN tạo HĐQT ban đầu gồm [Dave, Eve]
    await election.connect(admin).createElection("HDQT MAIN", 2, MAIN, termStart, termEnd);
    await election.connect(admin).addCandidate(1, dave.address, "Dave", "cid");
    await election.connect(admin).addCandidate(1, eve.address, "Eve", "cid");
    await election.connect(admin).startVoting(1, DURATION);
    await election.connect(alice).vote(1, [0n, 1n], [60n, 60n]);

    let evm = ethers.provider as any;
    await evm.send("evm_increaseTime", [DURATION + 10]);
    await evm.send("evm_mine", []);
    await election.connect(admin).finalizeElection(1);

    expect(await election.isCurrentlyBoardMember(dave.address)).to.equal(true);

    // Tạo bầu cử SUPPLEMENTARY
    await election.connect(admin).createElection("HDQT BO SUNG", 1, SUPPLEMENTARY, 0, 0);

    // Chặn Dave (đang là HĐQT) ứng cử bổ sung
    await expect(
      election.connect(admin).addCandidate(2, dave.address, "Dave", "cid")
    ).to.be.revertedWith("Current board member cannot run in supplementary election");

    // Cho Frank và Grace ứng cử
    await election.connect(admin).addCandidate(2, frank.address, "Frank", "cid");
    await election.connect(admin).addCandidate(2, grace.address, "Grace", "cid");
    await election.connect(admin).startVoting(2, DURATION);

    // Alice bầu cho Frank
    await election.connect(alice).vote(2, [0n], [60n]);

    await evm.send("evm_increaseTime", [DURATION + 10]);
    await evm.send("evm_mine", []);
    await election.connect(admin).finalizeElection(2);

    // HĐQT hiện tại gồm Dave, Eve (cũ) và Frank (mới bổ sung)
    const board = await election.getCurrentBoard();
    expect(board.length).to.equal(3);
    expect(board).to.include(dave.address);
    expect(board).to.include(eve.address);
    expect(board).to.include(frank.address);
  });
});

describe("BoardElection - Bãi nhiệm & Tự động mất tư cách HĐQT", function () {
  async function electionWithBoard() {
    const ctx = await deployFixture();
    const { election, admin, alice, dave, eve } = ctx;
    const now = Math.floor(Date.now() / 1000);
    const termStart = now - 100;
    const termEnd = now + 365 * 86400;

    await election.connect(admin).createElection("HDQT", 2, MAIN, termStart, termEnd);
    await election.connect(admin).addCandidate(1, dave.address, "Dave", "cid");
    await election.connect(admin).addCandidate(1, eve.address, "Eve", "cid");
    await election.connect(admin).startVoting(1, DURATION);
    await election.connect(alice).vote(1, [0n, 1n], [60n, 60n]);

    const evm = ethers.provider as any;
    await evm.send("evm_increaseTime", [DURATION + 10]);
    await evm.send("evm_mine", []);
    await election.connect(admin).finalizeElection(1);

    return ctx;
  }

  it("TC08 - Tự nguyện từ nhiệm (Resign): HĐQT tự rời ghế thành công", async function () {
    const { election, dave } = await electionWithBoard();
    expect(await election.isCurrentlyBoardMember(dave.address)).to.equal(true);

    await expect(election.connect(dave).resignFromBoard("Ly do ca nhan"))
      .to.emit(election, "BoardMemberResigned")
      .withArgs(dave.address, "Ly do ca nhan");

    expect(await election.isCurrentlyBoardMember(dave.address)).to.equal(false);
  });

  it("TC09 - Tự động mất tư cách HĐQT khi chuyển hết sạch cổ phần về 0 (Balance == 0)", async function () {
    const { token, election, dave, alice } = await electionWithBoard();
    expect(await election.isCurrentlyBoardMember(dave.address)).to.equal(true);

    // Dave chuyển hết 10 cổ phần cho Alice
    await token.connect(dave).transfer(alice.address, 10n);
    expect(await token.balanceOf(dave.address)).to.equal(0n);

    // isCurrentlyBoardMember tự động nhận diện balance == 0 và trả về false
    expect(await election.isCurrentlyBoardMember(dave.address)).to.equal(false);
  });

  it("TC10 - Bãi nhiệm ĐHĐCĐ: Cổ đông vote riêng cho từng người, >50% tước quyền", async function () {
    const { election, admin, alice, bob, dave, eve } = await electionWithBoard();

    // Tạo đề xuất bãi nhiệm Dave và Eve với lý do riêng (duration = 86400 = 1 ngày)
    await election.connect(admin).createDismissalProposal(
      "Bai nhiem vi pham 2027",
      [dave.address, eve.address],
      ["Bo hop 6 thang lien tiep", "Nghi van truc loi ca nhan"],
      86400
    );

    // Alice (60 CP): Đồng ý bãi nhiệm Dave, KHÔNG đồng ý bãi nhiệm Eve
    await election.connect(alice).voteDismissal(1, 0, true);  // Đồng ý bãi nhiệm Dave
    await election.connect(alice).voteDismissal(1, 1, false); // Không đồng ý bãi nhiệm Eve

    // Bob (25 CP): Không đồng ý bãi nhiệm Dave
    await election.connect(bob).voteDismissal(1, 0, false);

    const evm = ethers.provider as any;
    await evm.send("evm_increaseTime", [86400 + 10]);
    await evm.send("evm_mine", []);

    // Thực thi kết quả bãi nhiệm
    await election.connect(admin).finalizeDismissal(1);

    // Dave: 60 Yes / 25 No (> 50%) -> BỊ BÃI NHIỆM
    expect(await election.isCurrentlyBoardMember(dave.address)).to.equal(false);

    // Eve: 0 Yes / 60 No (<= 50%) -> GIỮ NGUYÊN VỊ TRÍ HĐQT
    expect(await election.isCurrentlyBoardMember(eve.address)).to.equal(true);
  });

  it("TC11 - Governance Mint: HĐQT biểu quyết tăng vốn điều lệ >50% đồng thuận", async function () {
    const { token, election, treasury, dave, eve } = await electionWithBoard();
    const prevTreasury = await token.balanceOf(treasury.address);

    // Dave (HĐQT) tạo đề xuất đúc thêm 500.000 CP vào Treasury
    await token.connect(dave).proposeMint(500000n, "Tang von kinh doanh quy 4", 86400 * 2);

    // Eve (HĐQT thứ 2) vào biểu quyết đồng ý
    await token.connect(eve).voteMint(1);

    // 2/2 thành viên HĐQT đồng ý (>50%) -> Thực thi đúc thêm cổ phần vào Treasury
    await token.connect(dave).executeMint(1);

    expect(await token.balanceOf(treasury.address)).to.equal(prevTreasury + 500000n);
  });
});
