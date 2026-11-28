import fs from 'fs';
import path from 'path';
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  AlignmentType,
  HeadingLevel,
  BorderStyle,
  ShadingType,
  Header,
  Footer,
  PageNumber,
  ImageRun
} from 'docx';

const COLOR_PRIMARY = "1F4E78";
const COLOR_SECONDARY = "2E75B6";
const COLOR_TEXT = "262626";
const COLOR_MUTED = "595959";
const COLOR_BG_ZEBRA = "F2F4F7";
const COLOR_BORDER = "D0D5DD";
const COLOR_PASS_BG = "E2F0D9";
const COLOR_PASS_TXT = "166534";
const FONT_FAMILY = "Times New Roman";

function pCenter(text, size = 26, bold = false, color = COLOR_TEXT, spacing = { before: 80, after: 80 }) {
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing,
    children: [new TextRun({ text, bold, size, color, font: FONT_FAMILY })]
  });
}

function h1(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 280, after: 140 },
    children: [new TextRun({ text, bold: true, size: 30, color: COLOR_PRIMARY, font: FONT_FAMILY })]
  });
}

function h2(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 220, after: 100 },
    children: [new TextRun({ text, bold: true, size: 26, color: COLOR_SECONDARY, font: FONT_FAMILY })]
  });
}

function p(text, opts = {}) {
  return new Paragraph({
    alignment: AlignmentType.BOTH,
    spacing: { before: 50, after: 80, line: 276 },
    children: [
      new TextRun({
        text,
        size: opts.size || 24,
        bold: Boolean(opts.bold),
        color: opts.color || COLOR_TEXT,
        font: FONT_FAMILY
      })
    ]
  });
}

function makeTable(headers, rowsData, colWidths, highlightLastPass = false) {
  const headerRow = new TableRow({
    tableHeader: true,
    children: headers.map(
      (head, idx) =>
        new TableCell({
          width: colWidths ? { size: colWidths[idx], type: WidthType.PERCENTAGE } : undefined,
          shading: { fill: COLOR_PRIMARY, type: ShadingType.CLEAR },
          margins: { top: 90, bottom: 90, left: 100, right: 100 },
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [new TextRun({ text: head, bold: true, size: 21, color: "FFFFFF", font: FONT_FAMILY })]
            })
          ]
        })
    )
  });

  const bodyRows = rowsData.map(
    (row, rIdx) =>
      new TableRow({
        children: row.map((cellText, cIdx) => {
          const isPassCol = highlightLastPass && cIdx === row.length - 1;
          return new TableCell({
            width: colWidths ? { size: colWidths[cIdx], type: WidthType.PERCENTAGE } : undefined,
            shading: isPassCol
              ? { fill: COLOR_PASS_BG, type: ShadingType.CLEAR }
              : (rIdx % 2 === 1 ? { fill: COLOR_BG_ZEBRA, type: ShadingType.CLEAR } : undefined),
            borders: {
              top: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER },
              bottom: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER },
              left: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER },
              right: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER }
            },
            margins: { top: 75, bottom: 75, left: 100, right: 100 },
            children: [
              new Paragraph({
                alignment: isPassCol ? AlignmentType.CENTER : AlignmentType.LEFT,
                spacing: { before: 15, after: 15, line: 250 },
                children: [
                  new TextRun({
                    text: cellText,
                    bold: isPassCol || cIdx === 0,
                    size: 21,
                    color: isPassCol ? COLOR_PASS_TXT : COLOR_TEXT,
                    font: FONT_FAMILY
                  })
                ]
              })
            ]
          });
        })
      })
  );

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headerRow, ...bodyRows]
  });
}

const DETAILED_TESTS = [
  [
    "TC01",
    "ShareToken (Treasury)",
    "Đúc 100% tổng cung vào Ví Quỹ Treasury khi deploy",
    "Deploy ShareToken với initialSupply = 1.000.000 CP cho treasury.\nKiểm tra decimals() và balanceOf(treasury) sau khi phân phối 160 CP cho 7 ví.",
    "decimals() == 0; balanceOf(treasury) == 999.840 CP.",
    "PASS"
  ],
  [
    "TC02",
    "ShareToken (Treasury)",
    "allocateShares() chuyển cổ phần từ Treasury sang cổ đông",
    "Admin (ALLOCATOR_ROLE) gọi allocateShares(eve, 50).\nKiểm tra số dư ví Eve và ví Treasury trước/sau.",
    "Eve tăng +50 CP; Treasury giảm -50 CP; phát SharesAllocated.",
    "PASS"
  ],
  [
    "TC03",
    "ShareToken (Treasury)",
    "reclaimShares() thu hồi cổ phần về lại Treasury",
    "Admin gọi reclaimShares(eve, 5) khi Eve đang có 10 CP.\nKiểm tra số dư của Eve và Treasury.",
    "Eve còn 5 CP; Treasury tăng +5 CP; phát SharesReclaimed.",
    "PASS"
  ],
  [
    "TC04",
    "ShareToken (Phân quyền)",
    "Chặn tài khoản không có ALLOCATOR_ROLE phân phối cổ phần",
    "Cổ đông thường (Alice) gọi allocateShares(bob, 10).",
    "Revert với lỗi AccessControlUnauthorizedAccount.",
    "PASS"
  ],
  [
    "TC05",
    "BoardElection (MAIN)",
    "Tạo kỳ bầu cử MAIN yêu cầu thời gian nhiệm kỳ hợp lệ",
    "1. Admin tạo MAIN với termStart=0, termEnd=0.\n2. Admin tạo MAIN với termStart > 0 và termEnd > termStart.",
    "1. Revert 'Invalid term times for MAIN election'.\n2. Tạo thành công & emit ElectionCreated.",
    "PASS"
  ],
  [
    "TC05b",
    "BoardElection (Chống trùng lịch)",
    "Chặn tạo 2 cuộc bầu cử MAIN có thời gian bỏ phiếu chồng lấn nhau",
    "1. Tạo kỳ MAIN 1: Poll [now+100..now+500], Term [now+1000..now+2000].\n2. Tạo kỳ MAIN 2: Poll [now+300..now+700], Term [now+2500..now+3500].",
    "Revert 'MAIN election poll time overlaps with another MAIN election'.",
    "PASS"
  ],
  [
    "TC05c",
    "BoardElection (Chống trùng lịch)",
    "Chặn tạo 2 cuộc bầu cử MAIN có thời gian hiệu lực nhiệm kỳ chồng lấn nhau",
    "1. Tạo kỳ MAIN 1: Poll [now+100..now+500], Term [now+1000..now+2000].\n2. Tạo kỳ MAIN 2: Poll [now+600..now+800] (không trùng poll), Term [now+1500..now+2500].",
    "Revert 'MAIN election term overlaps with another MAIN election term'.",
    "PASS"
  ],
  [
    "TC05d",
    "BoardElection (Tách bạch Poll/Term)",
    "Cho phép mở bỏ phiếu kỳ mới trong lúc nhiệm kỳ cũ đang chạy",
    "1. Tạo kỳ 2026-2027 (Poll 12h ở quá khứ, Term đang chạy đến now+315 ngày).\n2. Tạo kỳ 2027-2028 với Poll diễn ra tại now+5 ngày (24h, nằm trong Term 1) và Term bắt đầu sau Term 1.",
    "Tạo thành công, emit ElectionCreated; getElection(2) trả về đúng poll & term.",
    "PASS"
  ],
  [
    "TC05e",
    "BoardElection (Voting)",
    "startVoting() ngăn chặn 2 cuộc bầu cử MAIN đồng thời ở trạng thái Voting",
    "Tạo 2 kỳ MAIN không trùng lịch, nạp đủ ứng viên.\nMở phiên Kỳ 1, sau đó gọi startVoting() cho Kỳ 2 khi Kỳ 1 chưa hết hạn.",
    "Revert 'Another MAIN election is currently voting'.",
    "PASS"
  ],
  [
    "TC05f",
    "BoardElection (Hủy kỳ)",
    "cancelElection() hủy kỳ ở Registration và cho phép tạo lại kỳ MAIN cùng thời gian",
    "1. Tạo kỳ MAIN 1 ở Registration.\n2. Alice thử hủy -> revert.\n3. Admin gọi cancelElection(1) -> Cancelled (4).\n4. Tạo lại kỳ MAIN 2 với cùng poll & term.",
    "Hủy thành công (ElectionCancelled); Kỳ 2 tạo lại được bình thường.",
    "PASS"
  ],
  [
    "TC05g",
    "BoardElection (Bổ sung)",
    "Bầu bổ sung (SUPPLEMENTARY) yêu cầu có nhiệm kỳ chính đang active",
    "Khi chưa có nhiệm kỳ MAIN nào hoạt động, Admin gọi createElection(..., SUPPLEMENTARY, 0, 0).",
    "Revert 'No active term for SUPPLEMENTARY election'.",
    "PASS"
  ],
  [
    "TC05h",
    "BoardElection (Tự động hủy)",
    "Tự động hủy khi đến startTime mà số ứng viên < số ghế",
    "Tạo kỳ 3 ghế nhưng chỉ nạp 1 ứng viên. Tua EVM qua startTime.\nGọi getElection(1), thử addCandidate(), startVoting(), tạo kỳ thay thế và gọi cancelExpiredElection(1).",
    "status == Cancelled (4); addCandidate & startVoting revert; tạo lại kỳ mới thành công.",
    "PASS"
  ],
  [
    "TC05i",
    "BoardElection (24h & Tự ứng cử)",
    "Giới hạn poll <= 24h và Ứng viên tự đăng ký ứng cử (selfRegisterCandidate)",
    "1. Tạo kỳ poll 25h -> revert.\n2. Tạo kỳ poll 24h -> OK.\n3. Dave, Bob tự gọi selfRegisterCandidate().\n4. Chốt kỳ xong, Dave là HĐQT thử tự ứng cử kỳ SUPPLEMENTARY.",
    "Poll >24h revert; tự ứng cử thành công; HĐQT đương nhiệm tự ứng cử bổ sung bị chặn.",
    "PASS"
  ],
  [
    "TC06",
    "BoardElection (Bí mật)",
    "Quy tắc 'Công khai quyền lực - Bí mật lựa chọn'",
    "Alice (60 CP, 2 ghế) bầu Dave=60, Eve=10.\nKiểm tra getCandidate() & getParticipation() lúc Voting; sau đó tua hết hạn, finalizeElection(1) và kiểm tra lại.",
    "Lúc Voting: votes=0, votesRevealed=false, powerUsed=70.\nSau Closed: votes=60, votesRevealed=true.",
    "PASS"
  ],
  [
    "TC06b",
    "BoardElection (Đồng phiếu)",
    "Xử lý đồng phiếu (Tie-breaker) bởi Admin cho ghế cuối cùng",
    "Kịch bản 1 (3 ghế, 5 UV: Dave=100, Eve=80, Frank=20, Grace=20, Carol=20): thử finalizeElection(), chọn sai người, chọn sai số lượng, rồi chọn Grace [3].\nKịch bản 2 (5 UV đều 0 phiếu): thử chọn trùng, rồi chọn [1,3,4].",
    "finalizeElection revert; chọn sai/trùng revert; finalizeElectionWithTieBreaker chốt đúng [Dave,Eve,Grace] và [Eve,Grace,Carol].",
    "PASS"
  ],
  [
    "TC07",
    "BoardElection (Bổ sung)",
    "Bầu bổ sung chặn HĐQT đương nhiệm & mở rộng HĐQT hiện hành",
    "Sau kỳ MAIN gồm [Dave, Eve], tạo kỳ SUPPLEMENTARY (1 ghế).\nThử nạp Dave -> revert; nạp Frank & Grace -> mở phiên -> Alice bầu Frank -> chốt.",
    "Chặn Dave thành công; HĐQT mới gồm đủ 3 người [Dave, Eve, Frank].",
    "PASS"
  ],
  [
    "TC08",
    "BoardElection (Từ nhiệm)",
    "Thành viên HĐQT tự nguyện từ nhiệm (resignFromBoard)",
    "Dave (đang là HĐQT) gọi resignFromBoard('Ly do ca nhan').",
    "Emit BoardMemberResigned; isCurrentlyBoardMember(dave) == false.",
    "PASS"
  ],
  [
    "TC09",
    "BoardElection (Mất tư cách)",
    "Tự động mất tư cách HĐQT khi chuyển hết cổ phần về 0",
    "Dave (đang là HĐQT, có 10 CP) chuyển toàn bộ 10 CP sang cho Alice.",
    "balanceOf(dave) == 0 => isCurrentlyBoardMember(dave) tự động chuyển thành false.",
    "PASS"
  ],
  [
    "TC10",
    "BoardElection (Bãi nhiệm)",
    "Bãi nhiệm HĐQT bởi ĐHĐCĐ (>50% đồng thuận tước quyền)",
    "Admin tạo đề xuất bãi nhiệm Dave & Eve.\nAlice (60 CP) & Carol (35 CP) vote bãi nhiệm Dave (95 phiếu > 25 phiếu của Bob) và giữ lại Eve.",
    "finalizeDismissal() tước quyền Dave (isCurrentlyBoardMember == false), Eve vẫn giữ ghế.",
    "PASS"
  ],
  [
    "TC11",
    "ShareToken (Gov Mint)",
    "HĐQT biểu quyết tăng vốn điều lệ (>50% ghế HĐQT đồng thuận)",
    "HĐQT gồm 2 ghế (Dave, Eve). Dave gọi proposeMint(500.000 CP) -> 1/2 (50% chưa đủ >50%) -> Eve gọi voteMint() -> 2/2 -> gọi executeMint().",
    "Khi mới 1/2 vote -> executeMint revert; khi đủ 2/2 -> đúc 500.000 CP vào Treasury.",
    "PASS"
  ],
  [
    "Solidity + Counter (5 tests)",
    "Foundry & Hardhat",
    "3 test Foundry (kèm testFuzz_Inc 256 runs) + 2 Mocha test Counter",
    "Chạy npx hardhat test toàn bộ dự án.",
    "5/5 tests pass (256 fuzz runs không có lỗi).",
    "PASS"
  ]
];

async function run() {
  const chartPath = path.join(process.cwd(), "baocao", "charts", "chart_test_results.png");
  const chartChildren = fs.existsSync(chartPath)
    ? [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 120, after: 60 },
          children: [new ImageRun({ data: fs.readFileSync(chartPath), transformation: { width: 560, height: 280 } })]
        }),
        pCenter("Hình 1: Biểu đồ thống kê kết quả kiểm thử tự động (25/25 Test Cases PASS — 100%)", 22, true, COLOR_PRIMARY)
      ]
    : [];

  const doc = new Document({
    styles: {
      default: { document: { run: { font: FONT_FAMILY, size: 24, color: COLOR_TEXT } } }
    },
    sections: [
      {
        properties: { page: { margin: { top: 1000, bottom: 1000, left: 1134, right: 1000 } } },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [new TextRun({ text: "Báo cáo Kết quả Kiểm thử — Hệ thống Bầu cử HĐQT Blockchain", italics: true, size: 18, color: COLOR_MUTED, font: FONT_FAMILY })]
              })
            ]
          })
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({ text: "Trang ", size: 20, color: COLOR_MUTED, font: FONT_FAMILY }),
                  new TextRun({ children: [PageNumber.CURRENT], size: 20, color: COLOR_MUTED, font: FONT_FAMILY }),
                  new TextRun({ text: " / ", size: 20, color: COLOR_MUTED, font: FONT_FAMILY }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 20, color: COLOR_MUTED, font: FONT_FAMILY })
                ]
              })
            ]
          })
        },
        children: [
          pCenter("BÁO CÁO KẾT QUẢ KIỂM THỬ TỰ ĐỘNG SMART CONTRACT", 32, true, COLOR_PRIMARY, { before: 200, after: 120 }),
          pCenter("Hệ thống Bầu cử & Quản trị Hội đồng Quản trị Doanh nghiệp trên Ethereum", 24, true, COLOR_SECONDARY, { before: 40, after: 200 }),

          h1("1. Thông tin môi trường & Tổng quan đợt kiểm thử"),
          makeTable(
            ["Thông số kiểm thử", "Giá trị ghi nhận"],
            [
              ["Lệnh thực thi", "npx hardhat test"],
              ["Trình biên dịch", "Solidity 0.8.34 (EVM target: Osaka)"],
              ["File nguồn kiểm thử", "test/BoardElection.test.ts, contracts/Counter.t.sol, test/Counter.ts"],
              ["Tổng số Test Case", "25 Test Cases (3 Solidity/Foundry Fuzz tests + 22 Mocha/Chai tests)"],
              ["Kết quả chung", "25 / 25 PASS (Tỷ lệ thành công: 100% — 0 lỗi)"]
            ],
            [32, 68]
          ),
          ...chartChildren,

          h1("2. Chi tiết Kịch bản & Kết quả từng Test Case"),
          p("Bảng dưới đây trình bày đầy đủ điều kiện đầu vào, các bước thực thi, kết quả mong đợi và trạng thái thực tế của toàn bộ các test case đã chạy sau lần chỉnh sửa cuối cùng:"),
          makeTable(
            ["Mã TC", "Phân hệ", "Mục tiêu kiểm thử", "Các bước thực hiện & Đầu vào", "Kết quả mong đợi / Ghi nhận", "Trạng thái"],
            DETAILED_TESTS,
            [9, 14, 19, 28, 22, 8],
            true
          ),

          h1("3. Kết luận kiểm thử"),
          p("Toàn bộ các luồng nghiệp vụ trọng tâm và các trường hợp biên (tách bạch thời gian bỏ phiếu và nhiệm kỳ, giới hạn 24h, tự động hủy kỳ thiếu ứng viên, hủy thủ công giải phóng lịch, ứng viên tự đăng ký, xử lý đồng phiếu Tie-breaker, kiểm soát hạn mức Ví Quỹ Treasury, tăng vốn Governance Mint >50% và bãi nhiệm HĐQT) đều đã được kiểm chứng tự động bằng code với tỷ lệ đạt 100% (25/25 test case).")
        ]
      }
    ]
  });

  const outPath = path.join(process.cwd(), "baocao", "Ket_Qua_Kiem_Thu_Moi_2026.docx");
  const buffer = await Packer.toBuffer(doc);
  fs.writeFileSync(outPath, buffer);
  console.log("Generated test report at:", outPath);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
