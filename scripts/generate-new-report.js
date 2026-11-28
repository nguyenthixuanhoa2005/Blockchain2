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
  PageBreak,
  ImageRun
} from 'docx';

const COLOR_PRIMARY = "1F4E78";
const COLOR_SECONDARY = "2E75B6";
const COLOR_TEXT = "262626";
const COLOR_MUTED = "595959";
const COLOR_BG_ZEBRA = "F2F4F7";
const COLOR_CODE_BG = "F4F6F8";
const COLOR_BORDER = "D0D5DD";
const COLOR_PLACEHOLDER_BG = "F8FAFC";
const COLOR_PLACEHOLDER_BORDER = "94A3B8";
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
    spacing: { before: 320, after: 160 },
    children: [new TextRun({ text, bold: true, size: 32, color: COLOR_PRIMARY, font: FONT_FAMILY })]
  });
}

function h2(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 240, after: 110 },
    children: [new TextRun({ text, bold: true, size: 28, color: COLOR_SECONDARY, font: FONT_FAMILY })]
  });
}

function h3(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_3,
    spacing: { before: 180, after: 90 },
    children: [new TextRun({ text, bold: true, size: 24, color: COLOR_TEXT, font: FONT_FAMILY })]
  });
}

function p(text, opts = {}) {
  return new Paragraph({
    alignment: opts.align || AlignmentType.BOTH,
    spacing: { before: 60, after: 90, line: 288 },
    children: [
      new TextRun({
        text,
        size: opts.size || 24,
        bold: Boolean(opts.bold),
        italics: Boolean(opts.italics),
        color: opts.color || COLOR_TEXT,
        font: FONT_FAMILY
      })
    ]
  });
}

function bullet(leadBold, text) {
  return new Paragraph({
    bullet: { level: 0 },
    alignment: AlignmentType.BOTH,
    spacing: { before: 40, after: 75, line: 288 },
    children: [
      new TextRun({ text: leadBold, bold: true, size: 24, color: COLOR_TEXT, font: FONT_FAMILY }),
      new TextRun({ text: text ? " " + text : "", size: 24, color: COLOR_TEXT, font: FONT_FAMILY })
    ]
  });
}

function noteBox(title, bodyText, bgHex = "EFF6FF", borderHex = "2E75B6") {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            shading: { fill: bgHex, type: ShadingType.CLEAR },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 6, color: borderHex },
              bottom: { style: BorderStyle.SINGLE, size: 6, color: borderHex },
              left: { style: BorderStyle.SINGLE, size: 24, color: borderHex },
              right: { style: BorderStyle.SINGLE, size: 6, color: borderHex }
            },
            margins: { top: 140, bottom: 140, left: 180, right: 180 },
            children: [
              new Paragraph({
                spacing: { before: 0, after: 60 },
                children: [new TextRun({ text: title, bold: true, size: 24, color: COLOR_PRIMARY, font: FONT_FAMILY })]
              }),
              new Paragraph({
                alignment: AlignmentType.BOTH,
                spacing: { before: 0, after: 0, line: 276 },
                children: [new TextRun({ text: bodyText, size: 23, color: COLOR_TEXT, font: FONT_FAMILY })]
              })
            ]
          })
        ]
      })
    ]
  });
}

function embedChart(fileName, caption, widthPx = 580, heightPx = 350) {
  const imgPath = path.join(process.cwd(), "baocao", "charts", fileName);
  const data = fs.readFileSync(imgPath);
  return [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 120, after: 60 },
      children: [
        new ImageRun({
          data,
          transformation: { width: widthPx, height: heightPx }
        })
      ]
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 20, after: 140 },
      children: [new TextRun({ text: caption, italics: true, bold: true, size: 22, color: COLOR_PRIMARY, font: FONT_FAMILY })]
    })
  ];
}

function imagePlaceholder(figTitle, description) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            shading: { fill: COLOR_PLACEHOLDER_BG, type: ShadingType.CLEAR },
            borders: {
              top: { style: BorderStyle.DASHED, size: 12, color: COLOR_PLACEHOLDER_BORDER },
              bottom: { style: BorderStyle.DASHED, size: 12, color: COLOR_PLACEHOLDER_BORDER },
              left: { style: BorderStyle.DASHED, size: 12, color: COLOR_PLACEHOLDER_BORDER },
              right: { style: BorderStyle.DASHED, size: 12, color: COLOR_PLACEHOLDER_BORDER }
            },
            margins: { top: 900, bottom: 900, left: 240, right: 240 },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 40, after: 80 },
                children: [
                  new TextRun({
                    text: `[ KHUNG CHÈN ẢNH CHỤP MÀN HÌNH: ${figTitle} ]`,
                    bold: true,
                    size: 24,
                    color: COLOR_SECONDARY,
                    font: FONT_FAMILY
                  })
                ]
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 40, after: 40 },
                children: [
                  new TextRun({
                    text: `Hướng dẫn chèn: ${description}`,
                    italics: true,
                    size: 22,
                    color: COLOR_MUTED,
                    font: FONT_FAMILY
                  })
                ]
              })
            ]
          })
        ]
      })
    ]
  });
}

function makeTable(headers, rowsData, colWidths) {
  const headerRow = new TableRow({
    tableHeader: true,
    children: headers.map(
      (head, idx) =>
        new TableCell({
          width: colWidths ? { size: colWidths[idx], type: WidthType.PERCENTAGE } : undefined,
          shading: { fill: COLOR_PRIMARY, type: ShadingType.CLEAR },
          margins: { top: 100, bottom: 100, left: 120, right: 120 },
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [new TextRun({ text: head, bold: true, size: 22, color: "FFFFFF", font: FONT_FAMILY })]
            })
          ]
        })
    )
  });

  const bodyRows = rowsData.map(
    (row, rIdx) =>
      new TableRow({
        children: row.map(
          (cellText, cIdx) =>
            new TableCell({
              width: colWidths ? { size: colWidths[cIdx], type: WidthType.PERCENTAGE } : undefined,
              shading: rIdx % 2 === 1 ? { fill: COLOR_BG_ZEBRA, type: ShadingType.CLEAR } : undefined,
              borders: {
                top: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER },
                bottom: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER },
                left: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER },
                right: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER }
              },
              margins: { top: 80, bottom: 80, left: 120, right: 120 },
              children: [
                new Paragraph({
                  spacing: { before: 20, after: 20, line: 260 },
                  children: [new TextRun({ text: cellText, size: 22, color: COLOR_TEXT, font: FONT_FAMILY })]
                })
              ]
            })
        )
      })
  );

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headerRow, ...bodyRows]
  });
}

function makeUseCaseTable(uc) {
  const rows = [
    ["Mã & Tên Use Case", `${uc.id} — ${uc.name}`],
    ["Tác nhân (Actor)", uc.actor],
    ["Mô tả tóm tắt", uc.desc],
    ["Tiền điều kiện", uc.pre],
    ["Luồng sự kiện chính", uc.main],
    ["Luồng rẽ nhánh / Ngoại lệ", uc.alt],
    ["Hậu điều kiện", uc.post]
  ];
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: rows.map(([k, v], idx) =>
      new TableRow({
        children: [
          new TableCell({
            width: { size: 26, type: WidthType.PERCENTAGE },
            shading: { fill: idx === 0 ? COLOR_PRIMARY : COLOR_BG_ZEBRA, type: ShadingType.CLEAR },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER },
              bottom: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER },
              left: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER },
              right: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER }
            },
            margins: { top: 80, bottom: 80, left: 120, right: 120 },
            children: [
              new Paragraph({
                children: [
                  new TextRun({
                    text: k,
                    bold: true,
                    size: 22,
                    color: idx === 0 ? "FFFFFF" : COLOR_PRIMARY,
                    font: FONT_FAMILY
                  })
                ]
              })
            ]
          }),
          new TableCell({
            width: { size: 74, type: WidthType.PERCENTAGE },
            shading: idx === 0 ? { fill: COLOR_PRIMARY, type: ShadingType.CLEAR } : undefined,
            borders: {
              top: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER },
              bottom: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER },
              left: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER },
              right: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER }
            },
            margins: { top: 80, bottom: 80, left: 120, right: 120 },
            children: [
              new Paragraph({
                spacing: { before: 20, after: 20, line: 260 },
                children: [
                  new TextRun({
                    text: v,
                    bold: idx === 0,
                    size: 22,
                    color: idx === 0 ? "FFFFFF" : COLOR_TEXT,
                    font: FONT_FAMILY
                  })
                ]
              })
            ]
          })
        ]
      })
    )
  });
}

function spacer() {
  return new Paragraph({ spacing: { before: 90, after: 90 }, children: [new TextRun({ text: "" })] });
}

function pageBreak() {
  return new Paragraph({ children: [new PageBreak()] });
}

const USE_CASES = [
  {
    id: "UC01",
    name: "Khởi tạo kỳ bầu cử mới (Nhiệm kỳ chính / Bổ sung)",
    actor: "Admin gốc (ELECTION_ADMIN_ROLE)",
    desc: "Admin thiết lập thông số kỳ bầu cử gồm tên kỳ, số ghế HĐQT, loại kỳ (MAIN hoặc SUPPLEMENTARY), thời gian mở–đóng hòm phiếu (trong vòng 24h) và khung thời gian hiệu lực nhiệm kỳ mới (nếu là MAIN).",
    pre: "Ví kết nối là Admin gốc; hệ thống không ở trạng thái tạm dừng (whenNotPaused).",
    main: "1. Admin mở Modal Tạo kỳ bầu cử.\n2. Chọn loại kỳ (MAIN/SUPPLEMENTARY), nhập số ghế (>0), khung giờ bỏ phiếu (<= 24h) và khung nhiệm kỳ (nếu MAIN).\n3. Frontend kiểm tra validate thời gian thực (không trùng poll & term với kỳ MAIN khác).\n4. Admin ký giao dịch createElection() qua MetaMask.\n5. Contract lưu Election ở trạng thái Registration và phát sự kiện ElectionCreated.",
    alt: "- Nếu MAIN trùng thời gian bỏ phiếu hoặc trùng thời gian nhiệm kỳ với kỳ MAIN khác (chưa hủy): revert.\n- Nếu thời lượng bỏ phiếu > 24 giờ: revert 'Poll duration exceeds 24 hours'.\n- Nếu SUPPLEMENTARY nhưng chưa có nhiệm kỳ chính nào đang active: revert.",
    post: "Kỳ bầu cử mới được tạo trên Blockchain với trạng thái Registration."
  },
  {
    id: "UC02",
    name: "Phê duyệt & Nạp ứng viên vào kỳ bầu cử",
    actor: "Admin gốc (ELECTION_ADMIN_ROLE)",
    desc: "Admin duyệt tư cách ứng viên cho nhân sự nội bộ và nạp danh sách ứng viên (địa chỉ ví, họ tên, CID hồ sơ IPFS) vào kỳ bầu cử đang ở trạng thái Registration.",
    pre: "Kỳ bầu cử ở trạng thái Registration và chưa bị tự động hủy do quá startTime khi thiếu ứng viên.",
    main: "1. Admin chọn kỳ bầu cử cần nạp ứng viên.\n2. Chọn nhanh từ danh sách ứng viên đã duyệt hoặc nhập thông tin ví mới.\n3. Gọi addCandidate(electionId, wallet, name, cid) và ký MetaMask.\n4. Contract kiểm tra hợp lệ và phát sự kiện CandidateAdded.",
    alt: "- Nếu số lượng ứng viên đạt MAX_CANDIDATES (50) hoặc ví bị trùng trong cùng kỳ: revert.\n- Nếu kỳ là SUPPLEMENTARY và ứng viên đang là thành viên HĐQT đương nhiệm: revert.\n- Nếu đã quá startTime mà số ứng viên vẫn < seats: revert 'Election cancelled: insufficient candidates before startTime'.",
    post: "Ứng viên xuất hiện trong danh sách tranh cử của kỳ bầu cử."
  },
  {
    id: "UC03",
    name: "Ứng viên tự đăng ký ứng cử (Self-Nomination)",
    actor: "Ứng viên / Cổ đông (Candidate / Voter-Candidate)",
    desc: "Ứng viên chủ động bấm nút 'Tự Ứng Cử Ngay' trên màn hình Quản lý ứng cử để đăng ký vào các kỳ bầu cử đang ở giai đoạn Registration.",
    pre: "Ví đã kết nối, kỳ ở trạng thái Registration và chưa quá giờ mở phiên thiếu người.",
    main: "1. Ứng viên xem danh sách kỳ đang mở đăng ký.\n2. Bấm 'Tự Ứng Cử Ngay' -> hệ thống mở Modal tự động lấy sẵn họ tên, chức danh, ví và cổ phần của tài khoản.\n3. Xác nhận ký giao dịch selfRegisterCandidate(electionId, name, cid).\n4. Contract ghi nhận ứng viên bằng msg.sender và phát CandidateAdded.",
    alt: "- Nếu đã tự ứng cử hoặc đã được Admin nạp trước đó: revert 'Duplicate candidate'.\n- Nếu kỳ là SUPPLEMENTARY và msg.sender đang là HĐQT đương nhiệm: revert.",
    post: "Ứng viên chính thức tham gia tranh cử và theo dõi được tiến độ tại tab Lịch sử ứng cử."
  },
  {
    id: "UC04",
    name: "Mở phiên bỏ phiếu & Chốt block Snapshot",
    actor: "Admin gốc (ELECTION_ADMIN_ROLE)",
    desc: "Admin kích hoạt chuyển kỳ bầu cử từ Registration sang Voting, chốt snapshotBlock để tính quyền biểu quyết cổ đông.",
    pre: "Kỳ ở trạng thái Registration; số ứng viên >= số ghế; thời lượng 0 < duration <= 24h.",
    main: "1. Hệ thống kiểm tra pre-flight checklist (đủ ứng viên, hệ thống không pause).\n2. Admin bấm Mở phiên hoặc bộ đếm tự kích hoạt khi đến startTime.\n3. Contract kiểm tra không có kỳ MAIN nào khác đang Voting.\n4. Lưu snapshotBlock = block.number - 1, endTime = block.timestamp + duration, status = Voting.",
    alt: "- Nếu candidates.length < seats: chặn mở phiên ('Not enough candidates').\n- Nếu có kỳ MAIN khác đang Voting chưa hết hạn: revert 'Another MAIN election is currently voting'.",
    post: "Cổ đông có thể bắt đầu bỏ phiếu; quyền biểu quyết được khóa cố định tại snapshotBlock."
  },
  {
    id: "UC05",
    name: "Hủy kỳ bầu cử & Tự động hủy quá hạn",
    actor: "Admin gốc / Công chúng",
    desc: "Hủy kỳ bầu cử ở trạng thái Registration khi có sự cố hoặc tự động hủy khi đã quá giờ bắt đầu mà chưa đủ ứng viên, giải phóng lịch cho kỳ MAIN mới.",
    pre: "Kỳ đang ở trạng thái Registration.",
    main: "1. Trường hợp chủ động: Admin gọi cancelElection(electionId) -> status = Cancelled.\n2. Trường hợp tự động: Khi block.timestamp >= startTime mà candidates.length < seats, getElection() tự trả về Cancelled; ai cũng có thể gọi cancelExpiredElection(electionId) để ghi nhận on-chain.",
    alt: "- Nếu kỳ đã chuyển sang Voting hoặc Closed: không thể hủy ('Invalid election status').",
    post: "Khung thời gian poll & term của kỳ hủy được giải phóng để tạo lại kỳ MAIN mới."
  },
  {
    id: "UC06",
    name: "Bỏ phiếu Bầu dồn (Cumulative Voting)",
    actor: "Cổ đông (Shareholder / Voter)",
    desc: "Cổ đông phân bổ quyền biểu quyết (getPastVotes * seats) cho một hoặc nhiều ứng viên theo phương thức bầu dồn phiếu.",
    pre: "Kỳ đang ở trạng thái Voting, block.timestamp <= endTime, cổ đông có >0 cổ phần tại snapshotBlock và chưa từng vote trong kỳ.",
    main: "1. Cổ đông chọn kỳ đang diễn ra, xem danh sách ứng viên (số phiếu người khác đang ẩn = 0).\n2. Nhập số phiếu phân bổ cho từng ứng viên (tổng <= maxVotes).\n3. Ký giao dịch vote(electionId, candidateIds, amounts).\n4. Contract cộng dồn phiếu, đánh dấu hasVoted = true và phát sự kiện VoteCast.",
    alt: "- Nếu tổng phiếu > maxVotes: revert 'Exceeds voting power'.\n- Nếu danh sách candidateIds không tăng dần hoặc trùng lặp: revert.\n- Nếu đã bỏ phiếu trước đó: revert 'Already voted'.",
    post: "Phiếu bầu được ghi nhận bất biến trên Blockchain; số phiếu chi tiết vẫn giữ bí mật đến khi đóng phiên."
  },
  {
    id: "UC07",
    name: "Đóng phiên & Chốt kết quả bầu cử (Không đồng phiếu)",
    actor: "Admin gốc (ELECTION_ADMIN_ROLE)",
    desc: "Khi hết thời gian bỏ phiếu, Admin đóng phiên để công khai số phiếu, tạo nhiệm kỳ mới (nếu MAIN) và cập nhật danh sách HĐQT.",
    pre: "Kỳ ở trạng thái Voting và block.timestamp > endTime.",
    main: "1. Admin bấm Đóng phiên.\n2. Contract sắp xếp ứng viên theo số phiếu giảm dần.\n3. Kiểm tra không có đồng phiếu ở ghế cuối cùng.\n4. Chuyển status = Closed, đóng HĐQT cũ (nếu MAIN), tạo Term mới và nạp top seats người trúng cử.",
    alt: "- Nếu chưa hết thời gian bỏ phiếu: revert 'Voting not ended'.\n- Nếu phát hiện đồng phiếu ở ghế cuối: revert 'Tie detected: use finalizeElectionWithTieBreaker'.",
    post: "Kết quả và số phiếu được công khai toàn hệ thống; HĐQT mới bắt đầu nhiệm kỳ."
  },
  {
    id: "UC08",
    name: "Xử lý Đồng phiếu ở ghế cuối cùng (Tie-Breaker)",
    actor: "Admin gốc (ELECTION_ADMIN_ROLE)",
    desc: "Khi có từ 2 ứng viên trở lên bằng phiếu nhau tại ranh giới ghế cuối cùng, Admin mở Modal Tie-Breaker để chọn đúng số ghế còn thiếu trong nhóm đồng phiếu.",
    pre: "Kỳ ở trạng thái Voting, đã hết hạn bỏ phiếu và tồn tại đồng phiếu tại vị trí ghế cuối (tied == true).",
    main: "1. Contract tự động xác định nhóm chắc chắn trúng (votes > tieVotes).\n2. Giao diện hiển thị Modal liệt kê danh sách nhóm đồng phiếu (votes == tieVotes).\n3. Admin tick chọn đúng (seats - guaranteedCount) ứng viên và ký finalizeElectionWithTieBreaker().\n4. Contract kiểm tra hợp lệ, phát TieBreakerResolved và chốt HĐQT.",
    alt: "- Nếu Admin chọn người ngoài nhóm đồng phiếu, chọn trùng ID, hoặc chọn sai số lượng: Contract revert ngay lập tức.",
    post: "Kết quả đồng phiếu được giải quyết minh bạch và lưu vết sự kiện trên Blockchain."
  },
  {
    id: "UC09",
    name: "Phân phối & Thu hồi cổ phần từ Ví Quỹ (Treasury)",
    actor: "Admin gốc (ALLOCATOR_ROLE)",
    desc: "Admin phân phối cổ phần từ Ví Quỹ công ty cho cổ đông nội bộ hoặc thu hồi cổ phần về lại Treasury khi nhân sự nghỉ việc/vi phạm.",
    pre: "Caller có ALLOCATOR_ROLE; Ví Quỹ đủ số dư (khi phân phối) hoặc Ví cổ đông đủ số dư (khi thu hồi).",
    main: "1. Admin vào bảng Danh sách Cổ đông & Cổ phần nội bộ (đã ẩn ví Admin).\n2. Bấm 'Cấp CP' -> kiểm tra số dư Treasury -> gọi allocateShares(to, amount).\n3. Hoặc bấm 'Thu hồi' -> nhập số lượng trong Modal -> gọi reclaimShares(from, amount).",
    alt: "- Nếu số lượng cấp > số dư Treasury: UI cảnh báo ngay và Contract revert 'Treasury insufficient shares'.\n- Nếu thu hồi hết cổ phần của thành viên HĐQT (balance == 0): người đó tự động mất tư cách HĐQT.",
    post: "Số dư cổ phần và quyền biểu quyết được cập nhật tức thì trên ShareToken."
  },
  {
    id: "UC10",
    name: "Đề xuất & Biểu quyết Tăng vốn Điều lệ (Governance Mint)",
    actor: "Thành viên HĐQT đương nhiệm & Công chúng",
    desc: "Khi cần tăng vốn điều lệ vào Treasury, thành viên HĐQT tạo đề xuất và các ghế HĐQT biểu quyết (mỗi ghế 1 phiếu); đạt >50% tổng số ghế thì thực thi đúc thêm cổ phần.",
    pre: "Người đề xuất và người bỏ phiếu phải là HĐQT đương nhiệm hợp lệ (_checkActiveBoardMember == true).",
    main: "1. Thành viên HĐQT bấm Đề xuất Tăng vốn -> gọi proposeMint(amount, reason, duration >= 1 day).\n2. Các thành viên HĐQT khác bấm 'HĐQT Đồng Ý' -> gọi voteMint(proposalId).\n3. Khi yesVotes * 2 > boardSize, bấm 'Thực Thi Đúc CP' -> gọi executeMint(proposalId) đúc vào Treasury.",
    alt: "- Nếu chưa đạt >50% số ghế HĐQT: executeMint revert 'Quorum not met'.\n- Super Admin có thể hủy đề xuất chưa thực thi qua cancelProposal().",
    post: "Tổng cung cổ phần tăng lên và toàn bộ phần tăng thêm được đưa vào Ví Quỹ Treasury."
  },
  {
    id: "UC11",
    name: "Tạo đề xuất & Biểu quyết Bãi nhiệm thành viên HĐQT",
    actor: "Admin gốc / HĐQT (tạo) & Cổ đông (bỏ phiếu)",
    desc: "Chọn nhiệm kỳ và thành viên HĐQT đương nhiệm từ dropdown để đề xuất bãi nhiệm; ĐHĐCĐ bỏ phiếu riêng từng người, >50% đồng ý sẽ tước quyền HĐQT.",
    pre: "Mục tiêu phải đang là HĐQT đương nhiệm; thời hạn bỏ phiếu >= 24h.",
    main: "1. Mở Modal Bãi nhiệm -> chọn Nhiệm kỳ và Thành viên HĐQT từ dropdown (không nhập tay).\n2. Ký createDismissalProposal().\n3. Cổ đông bỏ phiếu Đồng ý / Phản đối qua voteDismissal().\n4. Hết hạn, gọi finalizeDismissal(); nếu yesVotes > 50% totalVotes -> tước quyền HĐQT ngay.",
    alt: "- Nếu chọn mục tiêu không còn là HĐQT: revert.\n- Nếu bỏ phiếu 2 lần cho cùng 1 mục tiêu: revert.",
    post: "Thành viên bị bãi nhiệm bị xóa khỏi _currentBoard và đánh dấu resignedOrDismissed = true."
  },
  {
    id: "UC12",
    name: "Thành viên HĐQT tự nguyện từ nhiệm & Tự mất tư cách",
    actor: "Thành viên HĐQT đương nhiệm",
    desc: "Thành viên HĐQT tự xin rút khỏi HĐQT bằng resignFromBoard(reason), hoặc tự động mất tư cách khi bán hết cổ phần / hết hạn nhiệm kỳ.",
    pre: "Caller đang là HĐQT đương nhiệm hợp lệ.",
    main: "1. Thành viên HĐQT gọi resignFromBoard(reason).\n2. Contract xóa khỏi _currentBoard và phát sự kiện BoardMemberResigned.\n3. Trường hợp chuyển hết cổ phần (balanceOf == 0) hoặc hết term.endTime: isCurrentlyBoardMember() tự động trả về false.",
    alt: "- Nếu người ngoài HĐQT gọi resignFromBoard: revert 'Caller is not an active board member'.",
    post: "Thành viên không còn quyền biểu quyết tăng vốn hoặc tham gia quản trị HĐQT."
  }
];

const TEST_CASES = [
  ["TC01", "ShareToken", "Đúc 100% tổng cung (1.000.000 CP) vào Ví Quỹ Treasury khi deploy; decimals() == 0.", "PASS"],
  ["TC02", "ShareToken", "allocateShares() chuyển đúng số cổ phần từ Treasury sang cổ đông mới.", "PASS"],
  ["TC03", "ShareToken", "reclaimShares() thu hồi cổ phần từ ví cổ đông về lại Treasury.", "PASS"],
  ["TC04", "ShareToken", "Chặn tài khoản không có ALLOCATOR_ROLE gọi allocateShares().", "PASS"],
  ["TC05", "BoardElection", "Tạo kỳ bầu cử MAIN bắt buộc phải có termStartTime > 0 và termEndTime > termStartTime.", "PASS"],
  ["TC05b", "BoardElection", "Chặn tạo 2 cuộc bầu cử MAIN có thời gian bỏ phiếu (poll_start..poll_end) chồng lấn nhau.", "PASS"],
  ["TC05c", "BoardElection", "Chặn tạo 2 cuộc bầu cử MAIN có thời gian hiệu lực nhiệm kỳ (term_start..term_end) chồng lấn nhau.", "PASS"],
  ["TC05d", "BoardElection", "Cho phép mở cuộc bỏ phiếu cho nhiệm kỳ 2027-2028 diễn ra trong lúc nhiệm kỳ 2026-2027 đang chạy (không trùng poll & term).", "PASS"],
  ["TC05e", "BoardElection", "startVoting() ngăn chặn 2 cuộc bầu cử MAIN cùng ở trạng thái Voting tại 1 thời điểm.", "PASS"],
  ["TC05f", "BoardElection", "cancelElection() hủy kỳ ở Registration và giải phóng khung lịch để tạo lại kỳ MAIN mới cùng thời gian.", "PASS"],
  ["TC05g", "BoardElection", "Chặn tạo kỳ bầu bổ sung (SUPPLEMENTARY) khi chưa có nhiệm kỳ chính nào đang active.", "PASS"],
  ["TC05h", "BoardElection", "Tự động hủy kỳ bầu cử khi đã đến startTime mà số ứng viên < số ghế; cho phép tạo kỳ thay thế & đồng bộ cancelExpiredElection().", "PASS"],
  ["TC05i", "BoardElection", "Giới hạn thời gian mở/đóng <= 24h; Ứng viên tự đăng ký ứng cử (selfRegisterCandidate); Chặn HĐQT đương nhiệm tự ứng cử bổ sung.", "PASS"],
  ["TC06", "BoardElection", "Quy tắc 'Bí mật lựa chọn': Ẩn số phiếu ứng viên (votes = 0, revealed = false) khi Voting và mở công khai khi Closed.", "PASS"],
  ["TC06b", "BoardElection", "Xử lý đồng phiếu (Tie-breaker): Chặn finalizeElection thường; Admin chọn đúng số ghế thiếu trong nhóm đồng phiếu (cả 2 kịch bản 2+3 và 5 bằng nhau).", "PASS"],
  ["TC07", "BoardElection", "Bầu bổ sung (SUPPLEMENTARY): Chặn thành viên HĐQT đương nhiệm ứng cử và mở rộng HĐQT hiện tại.", "PASS"],
  ["TC08", "BoardElection", "Tự nguyện từ nhiệm (resignFromBoard): Thành viên HĐQT tự rời ghế thành công và phát sự kiện.", "PASS"],
  ["TC09", "BoardElection", "Tự động mất tư cách HĐQT ngay lập tức khi chuyển hết sạch cổ phần về 0 (balance == 0).", "PASS"],
  ["TC10", "BoardElection", "Bãi nhiệm ĐHĐCĐ: Cổ đông vote riêng cho từng người, >50% đồng ý sẽ tước quyền HĐQT.", "PASS"],
  ["TC11", "ShareToken", "Governance Mint: Thành viên HĐQT đề xuất và biểu quyết tăng vốn >50% đồng thuận đúc vào Treasury.", "PASS"],
  ["Counter (5 tests)", "Foundry + Mocha", "Kiểm tra unit test & fuzz test (256 runs) hệ thống Hardhat v3.", "PASS"]
];

async function generateReport() {
  const children = [
    // ==================== TRANG BÌA ====================
    pCenter("TRƯỜNG ĐẠI HỌC / KHOA CÔNG NGHỆ THÔNG TIN", 26, true, COLOR_MUTED, { before: 400, after: 80 }),
    pCenter("BÁO CÁO ĐỒ ÁN CHUYÊN NGÀNH BLOCKCHAIN", 28, true, COLOR_PRIMARY, { before: 180, after: 400 }),
    pCenter("XÂY DỰNG HỆ THỐNG BẦU CỬ VÀ QUẢN TRỊ HỘI ĐỒNG QUẢN TRỊ DOANH NGHIỆP TRÊN NỀN TẢNG ETHEREUM BLOCKCHAIN", 34, true, COLOR_PRIMARY, { before: 120, after: 220 }),
    pCenter("Phương thức Bầu dồn phiếu (Cumulative Voting) • Quản lý Nhiệm kỳ Tách bạch • Ví Quỹ Treasury • Xử lý Đồng phiếu • Bãi nhiệm & Tăng vốn Governance", 24, false, COLOR_SECONDARY, { before: 80, after: 600 }),

    makeTable(
      ["Hạng mục kỹ thuật", "Chi tiết công nghệ & Chuẩn triển khai"],
      [
        ["Ngôn ngữ Smart Contract", "Solidity 0.8.24 / 0.8.34 (EVM target: Osaka)"],
        ["Thư viện bảo mật chuẩn", "OpenZeppelin Contracts v5.1.0 (AccessControl, Pausable, ReentrancyGuard, ERC20Votes, ERC20Permit)"],
        ["Framework kiểm thử", "Hardhat v3.18.0, Ethers.js v6.17.0, Mocha/Chai, Foundry Forge-std (Fuzzing 256 runs)"],
        ["Mạng triển khai", "Ethereum Sepolia Testnet (Chain ID: 11155111) & Hardhat Local EVM"],
        ["Frontend dApp", "HTML5, CSS3, Vanilla JavaScript (ES6), Ethers.js v6 UMD, MetaMask Provider"],
        ["Hợp đồng cốt lõi", "ShareToken.sol (Cổ phần biểu quyết & Treasury) + BoardElection.sol (Bầu cử & Quản trị HĐQT)"]
      ],
      [34, 66]
    ),

    pCenter("Hà Nội, Tháng 11 năm 2026", 24, true, COLOR_PRIMARY, { before: 1100, after: 100 }),
    pageBreak(),

    // ==================== LỜI MỞ ĐẦU & DANH MỤC ====================
    h1("LỜI NÓI ĐẦU & TÓM TẮT DỰ ÁN"),
    p("Trong quản trị doanh nghiệp hiện đại, Đại hội đồng Cổ đông (ĐHĐCĐ) và việc bầu cử Hội đồng Quản trị (HĐQT) đóng vai trò tối quan trọng, quyết định chiến lược phát triển và quyền lợi của tất cả cổ đông. Tuy nhiên, quy trình bỏ phiếu truyền thống (bỏ phiếu giấy hoặc phần mềm tập trung truyền thống) thường tồn tại nhiều bất cập như: thiếu minh bạch trong khâu kiểm phiếu, nguy cơ chỉnh sửa dữ liệu từ quản trị viên cơ sở dữ liệu, khó xác minh tỷ lệ quyền biểu quyết tại thời điểm chốt danh sách cổ đông, và thiếu cơ chế tự động hóa các ràng buộc pháp lý doanh nghiệp."),
    p("Đồ án này giải quyết triệt để các bài toán trên bằng cách xây dựng một ứng dụng phi tập trung (dApp) chạy trên mạng Ethereum (Sepolia Testnet). Toàn bộ logic nghiệp vụ từ khâu quản lý cổ phần theo mô hình Ví Quỹ (Treasury), tổ chức kỳ bầu cử Nhiệm kỳ chính (MAIN) và Bổ sung (SUPPLEMENTARY), bỏ phiếu bầu dồn (Cumulative Voting), bảo mật phiếu bầu trong lúc diễn ra, xử lý đồng phiếu (Tie-breaker), đến biểu quyết tăng vốn điều lệ và bãi nhiệm thành viên HĐQT đều được mã hóa bất biến trên Smart Contract."),

    h2("Danh mục các Từ viết tắt"),
    makeTable(
      ["Từ viết tắt", "Thuật ngữ đầy đủ", "Ý nghĩa trong hệ thống"],
      [
        ["HĐQT", "Hội đồng Quản trị", "Cơ quan quản lý cao nhất giữa hai kỳ ĐHĐCĐ của doanh nghiệp."],
        ["ĐHĐCĐ", "Đại hội đồng Cổ đông", "Tập thể các cổ đông có quyền biểu quyết trong doanh nghiệp."],
        ["dApp", "Decentralized Application", "Ứng dụng phi tập trung kết nối trực tiếp ví MetaMask với Smart Contract."],
        ["CP", "Cổ phần (Share Token)", "Đơn vị biểu quyết trên hệ thống (1 ShareToken = 1 cổ phần, decimals = 0)."],
        ["MAIN", "Main Term Election", "Cuộc bầu cử nhiệm kỳ chính thức mới của HĐQT."],
        ["SUPPLEMENTARY", "Supplementary Election", "Cuộc bầu cử bổ sung thành viên mới vào HĐQT trong nhiệm kỳ đang chạy."],
        ["Treasury", "Ví Quỹ Công ty", "Địa chỉ lưu giữ 100% cổ phần chưa phân phối của doanh nghiệp."],
        ["CID", "Content Identifier", "Mã định danh nội dung hồ sơ ứng viên lưu trữ trên hệ thống IPFS."]
      ],
      [20, 32, 48]
    ),
    spacer(),

    h2("Danh mục Biểu đồ & Sơ đồ trong Báo cáo"),
    bullet("Hình 2.1:", "Biểu đồ Use Case tổng quát hệ thống Bầu cử & Quản trị HĐQT."),
    bullet("Hình 3.1:", "Biểu đồ tách bạch Thời gian Bỏ phiếu (Poll <= 24h) và Thời gian Hiệu lực Nhiệm kỳ (Term)."),
    bullet("Hình 4.1:", "Sơ đồ Kiến trúc tổng thể 3 tầng (Frontend dApp – MetaMask – Smart Contracts)."),
    bullet("Hình 4.2:", "Biểu đồ chuyển trạng thái Kỳ Bầu cử (State Machine)."),
    bullet("Hình 4.3:", "Biểu đồ Tuần tự (Sequence Diagram): Bỏ phiếu Bầu dồn & Xử lý Đồng phiếu."),
    bullet("Hình 4.4:", "Sơ đồ luồng Quản trị Tài chính (Treasury Mint) & Bãi nhiệm HĐQT."),
    bullet("Hình 5.1:", "Biểu đồ thống kê Kết quả Kiểm thử tự động (25/25 Test Cases Pass)."),
    bullet("Hình 6.1 – 6.10:", "Hệ thống khung chèn ảnh chụp màn hình minh họa giao diện thực tế."),
    pageBreak(),

    // ==================== CHƯƠNG 1 ====================
    h1("CHƯƠNG 1: TỔNG QUAN ĐỀ TÀI & CƠ SỞ LÝ THUYẾT"),

    h2("1.1. Đặt vấn đề & Bài toán thực tế"),
    p("Theo Luật Doanh nghiệp và thông lệ quản trị công ty cổ phần, việc bầu cử thành viên HĐQT được thực hiện theo phương thức bầu dồn phiếu (Cumulative Voting) nhằm bảo vệ quyền lợi cho nhóm cổ đông thiểu số. Tuy nhiên, nếu triển khai bằng hệ thống web tập trung thông thường, doanh nghiệp phải đối mặt với 4 rủi ro lớn:"),
    bullet("1. Rủi ro thao túng dữ liệu tập trung:", "Quản trị viên hệ thống có quyền truy cập cơ sở dữ liệu SQL/NoSQL có thể sửa đổi số phiếu bầu hoặc thay đổi danh sách cổ đông chốt quyền sau khi cuộc bỏ phiếu đã diễn ra."),
    bullet("2. Thiếu minh bạch khi đồng phiếu & chồng lấn nhiệm kỳ:", "Khi có hai cuộc bầu cử tổ chức chồng chéo hoặc khi xảy ra đồng phiếu ở ghế cuối cùng, việc xử lý thủ công ngoài hệ thống dễ gây tranh cãi pháp lý."),
    bullet("3. Rủi ro tự ý phát hành cổ phần khống:", "Nếu Admin có quyền mint (đúc) token trực tiếp cho bất kỳ ví nào, Admin có thể tự tạo ra lượng lớn cổ phần ảo để thao túng kết quả biểu quyết."),
    bullet("4. Độ trễ trong việc thu hồi tư cách HĐQT:", "Khi thành viên HĐQT đã bán hết cổ phần hoặc bị ĐHĐCĐ bỏ phiếu bãi nhiệm, hệ thống truyền thống cần nhiều bước cập nhật thủ công mới khóa được quyền hạn của thành viên đó."),

    h2("1.2. Cơ sở lý thuyết về Bầu dồn phiếu (Cumulative Voting)"),
    p("Khác với phương thức bầu phổ thông (mỗi cổ đông bầu tối đa số cổ phần của mình cho mỗi ứng viên, dẫn đến nhóm cổ đông nắm >50% cổ phần sẽ thâu tóm 100% số ghế HĐQT), phương thức Bầu dồn phiếu cho phép cổ đông dồn toàn bộ tổng quyền biểu quyết của mình cho một hoặc một vài ứng viên."),
    p("Công thức tính tổng quyền biểu quyết tối đa của một cổ đông i trong kỳ bầu cử có S ghế:"),
    pCenter("MaxVotes(i) = BalanceAtSnapshot(i) × S", 26, true, COLOR_PRIMARY, { before: 80, after: 80 }),
    noteBox(
      "Ví dụ minh họa toán học về sức mạnh bảo vệ cổ đông thiểu số của Bầu dồn phiếu:",
      "Giả sử công ty có 100 cổ phần lưu hành (Cổ đông A nắm 60 CP, Cổ đông B nắm 25 CP, Cổ đông C nắm 15 CP) và cần bầu 3 ghế HĐQT (S = 3). Tổng quyền biểu quyết toàn công ty là 100 × 3 = 300 phiếu (A có 180 phiếu, B có 75 phiếu, C có 45 phiếu). Nếu A chia đều 180 phiếu cho 3 người thân cận (mỗi người 60 phiếu), thì Cổ đông B chỉ cần dồn toàn bộ 75 phiếu cho 1 ứng viên duy nhất là chắc chắn giành được 1 ghế trong HĐQT (75 > 60). Nhờ vậy, cổ đông thiểu số vẫn có tiếng nói đại diện trong HĐQT."
    ),
    spacer(),

    h2("1.3. Cơ sở công nghệ Ethereum, ERC20Votes & OpenZeppelin"),
    bullet("Chuẩn ERC20Votes & Cơ chế Snapshot Block:", "ShareToken kế thừa ERC20Votes của OpenZeppelin, lưu lại lịch sử số dư quyền biểu quyết theo từng số thứ tự khối (Checkpoints). Khi Admin mở phiên bỏ phiếu (startVoting), hệ thống chốt snapshotBlock = block.number - 1. Nhờ đó, dù cổ đông chuyển nhượng cổ phần ngay sau khi phiên mở, quyền biểu quyết của họ trong kỳ bầu cử đó vẫn cố định tại snapshotBlock, chống hoàn toàn tấn công mua bán/mượn cổ phần để bầu 2 lần (Double Voting)."),
    bullet("Cơ chế phân quyền AccessControl:", "Sử dụng cây phân quyền role-based trên Smart Contract với hàm băm keccak256 cho từng vai trò (DEFAULT_ADMIN_ROLE, ELECTION_ADMIN_ROLE, ALLOCATOR_ROLE). Mọi giao dịch trái phép đều bị EVM revert với lỗi AccessControlUnauthorizedAccount."),
    bullet("Cơ chế chống tái nhập (ReentrancyGuard) & Ngắt mạch (Pausable):", "Tất cả các hàm thay đổi trạng thái tài sản hoặc bỏ phiếu (vote, voteDismissal, finalizeDismissal, allocateShares, reclaimShares, executeMint) đều được bảo vệ bởi modifier nonReentrant và/hoặc whenNotPaused."),
    pageBreak(),

    // ==================== CHƯƠNG 2 ====================
    h1("CHƯƠNG 2: PHÂN TÍCH YÊU CẦU, ACTOR & ĐẶC TẢ USE CASE"),

    h2("2.1. Phân tích các Tác nhân (Actors) trong hệ thống"),
    p("Hệ thống được thiết kế xoay quanh 5 nhóm Actor chính với ranh giới quyền hạn rõ ràng nhằm đảm bảo tính tách bạch giữa người tổ chức, người nắm cổ phần, người ứng cử và người điều hành:"),

    h3("1. Admin gốc (Super Admin / Election Admin / Allocator)"),
    p("Mặc định khi triển khai hai Smart Contract ShareToken và BoardElection, địa chỉ ví quản trị gốc (0xeD9D...3F66) được gán đồng thời 3 quyền: DEFAULT_ADMIN_ROLE (ngắt mạch khẩn cấp pause/unpause, hủy đề xuất tăng vốn cancelProposal, liên kết contract), ELECTION_ADMIN_ROLE (tạo/hủy kỳ bầu cử, nạp ứng viên, mở/đóng phiên, giải quyết đồng phiếu) và ALLOCATOR_ROLE (phân phối/thu hồi cổ phần từ Ví Quỹ Treasury). Trên giao diện vận hành thực tế, tính năng ủy quyền Admin phụ đã được khóa để đảm bảo chỉ có 1 Admin gốc duy nhất điều phối toàn hệ thống. Admin gốc không được nắm giữ cổ phần lưu hành để tránh xung đột lợi ích."),

    h3("2. Cổ đông (Shareholder / Voter)"),
    p("Là các cá nhân/tổ chức trong danh sách nội bộ được phân phối ShareToken từ Ví Quỹ Treasury. Cổ đông có quyền xem thông tin kỳ bầu cử, thực hiện bỏ phiếu bầu dồn (vote), bỏ phiếu bãi nhiệm thành viên HĐQT (voteDismissal) và tra cứu kết quả kiểm toán minh bạch."),

    h3("3. Ứng cử viên (Candidate) & Cổ đông kiêm Ứng viên (Voter-Candidate)"),
    p("Gồm ứng viên bên ngoài/nội bộ chưa có cổ phần (role = candidate) và cổ đông vừa có cổ phần vừa tham gia tranh cử (role = voter_candidate). Hệ thống cung cấp màn hình Quản lý ứng cử riêng cho Actor này để xem thông tin cá nhân, thống kê tỷ lệ đắc cử, theo dõi số phiếu theo từng kỳ và chủ động bấm nút 'Tự Ứng Cử Ngay' (selfRegisterCandidate)."),

    h3("4. Thành viên HĐQT đương nhiệm (Active Board Member)"),
    p("Là những ứng viên đã trúng cử và chưa kết thúc nhiệm kỳ. Tư cách này được xác thực tự động on-chain qua hàm _checkActiveBoardMember(user) với 4 điều kiện đồng thời: nằm trong _currentBoard, balanceOf(user) > 0, chưa từ nhiệm/bị bãi nhiệm, và block.timestamp nằm trong [term.startTime, term.endTime]. Thành viên HĐQT có quyền đề xuất & biểu quyết tăng vốn điều lệ (mỗi ghế 1 phiếu), đề xuất bãi nhiệm thành viên khác, hoặc tự nguyện từ nhiệm."),

    h3("5. Công chúng / Người thực thi không cần quyền (Public / Permissionless)"),
    p("Bất kỳ địa chỉ nào cũng có thể đọc dữ liệu minh bạch (sau khi kỳ bầu cử đóng), kích hoạt thực thi đúc vốn (executeMint) khi đã đủ >50% ghế HĐQT tán thành, kích hoạt chốt bãi nhiệm (finalizeDismissal) khi đã hết hạn bỏ phiếu, hoặc đồng bộ trạng thái hủy quá hạn (cancelExpiredElection)."),

    ...embedChart("chart_usecase.png", "Hình 2.1: Biểu đồ Use Case tổng quát Hệ thống Bầu cử & Quản trị HĐQT Blockchain", 580, 365),
    spacer(),

    h2("2.2. Ma trận phân quyền chi tiết (Actor × Chức năng × Điều kiện)"),
    makeTable(
      ["Chức năng / Hàm", "Actor", "Điều kiện kiểm tra bắt buộc"],
      [
        ["createElection (7 hoặc 5 tham số)", "Admin gốc", "ELECTION_ADMIN_ROLE; whenNotPaused; seats > 0; poll <= 24h; MAIN không trùng poll/term; SUPPLEMENTARY phải có term đang active."],
        ["addCandidate", "Admin gốc", "ELECTION_ADMIN_ROLE; Registration; chưa quá giờ mở thiếu người; < 50 UV; không trùng ví; SUPPLEMENTARY chặn HĐQT đương nhiệm."],
        ["selfRegisterCandidate", "Ứng viên / Cổ đông", "whenNotPaused; Registration; chưa quá giờ mở thiếu người; chưa trùng ví; SUPPLEMENTARY chặn HĐQT đương nhiệm."],
        ["startVoting", "Admin gốc", "ELECTION_ADMIN_ROLE; Registration; candidates.length >= seats; 0 < duration <= 24h; không có kỳ MAIN khác đang Voting."],
        ["cancelElection / cancelExpiredElection", "Admin gốc / Công chúng", "Registration; cancelExpiredElection yêu cầu block.timestamp >= startTime && candidates.length < seats."],
        ["vote", "Cổ đông", "Voting; <= endTime; !hasVoted; maxVotes = pastVotes * seats > 0; candidateIds tăng dần; tổng phiếu <= maxVotes."],
        ["finalizeElection", "Admin gốc", "Voting; block.timestamp > endTime; KHÔNG có đồng phiếu ở ghế cuối cùng."],
        ["finalizeElectionWithTieBreaker", "Admin gốc", "Voting; > endTime; CÓ đồng phiếu ở ghế cuối; Admin chỉ chọn đúng số ghế thiếu trong nhóm đồng phiếu."],
        ["allocateShares / reclaimShares", "Admin gốc", "ALLOCATOR_ROLE; nonReentrant; allocate yêu cầu balanceOf(treasury) >= amount; reclaim yêu cầu balanceOf(from) >= amount."],
        ["proposeMint / voteMint / executeMint", "HĐQT / Công chúng", "propose/vote: _checkActiveBoardMember == true; executeMint: yesVotes * 2 > boardSize (>50% ghế HĐQT)."],
        ["createDismissalProposal / vote / finalize", "Admin hoặc HĐQT / Cổ đông / Công chúng", "duration >= 24h; target đang là HĐQT; vote > 0 CP tại snapshot; >50% yesVotes thì tước quyền HĐQT."],
        ["resignFromBoard", "HĐQT đương nhiệm", "_checkActiveBoardMember(msg.sender) == true."]
      ],
      [25, 18, 57]
    ),
    spacer(),

    h2("2.3. Đặc tả chi tiết các Use Case (UC01 – UC12)"),
    ...USE_CASES.flatMap((uc) => [h3(`${uc.id}: ${uc.name}`), makeUseCaseTable(uc), spacer()]),

    pageBreak(),

    // ==================== CHƯƠNG 3 ====================
    h1("CHƯƠNG 3: PHÂN TÍCH NGHIỆP VỤ & HỆ THỐNG ĐIỀU KIỆN RÀNG BUỘC"),

    h2("3.1. Tách bạch Thời gian Bỏ phiếu (Poll) và Thời gian Hiệu lực Nhiệm kỳ (Term)"),
    p("Một sai lầm phổ biến trong các hệ thống bầu cử đơn giản là gộp chung thời gian diễn ra cuộc bỏ phiếu với thời gian nhiệm kỳ. Trong thực tế quản trị doanh nghiệp, cuộc bỏ phiếu bầu cho nhiệm kỳ kế tiếp luôn phải được tổ chức TRƯỚC khi nhiệm kỳ cũ kết thúc để đảm bảo bộ máy lãnh đạo chuyển giao liên tục."),
    p("Do đó, hệ thống tách bạch rõ ràng hai cặp mốc thời gian độc lập trên Smart Contract BoardElection.sol:"),
    bullet("Cặp 1 — Thời gian diễn ra cuộc bỏ phiếu (startTime đến endTime):", "Là khoảng thời gian mở và đóng hòm phiếu để cổ đông bỏ phiếu, bị giới hạn tối đa trong vòng 24 giờ (MAX_POLL_DURATION = 24 hours). Hai cuộc bầu cử MAIN bất kỳ (chưa bị hủy) tuyệt đối không được có thời gian bỏ phiếu chồng lấn nhau."),
    bullet("Cặp 2 — Thời gian hiệu lực nhiệm kỳ (termStartTime đến termEndTime):", "Là khoảng thời gian HĐQT trúng cử chính thức có tư cách pháp lý điều hành công ty. Hai cuộc bầu cử MAIN bất kỳ (chưa bị hủy) tuyệt đối không được có thời gian hiệu lực nhiệm kỳ chồng lấn nhau."),

    ...embedChart("chart_timeline_overlap.png", "Hình 3.1: Minh họa tách bạch Thời gian Bỏ phiếu (Poll) và Thời gian Hiệu lực Nhiệm kỳ (Term)", 580, 315),
    spacer(),

    h3("Công thức kiểm tra chồng lấn khoảng thời gian trên Smart Contract"),
    p("Cho hai khoảng thời gian đóng mở [S1, E1] và [S2, E2] với S1 < E1 và S2 < E2. Hai khoảng này KHÔNG chồng lấn nhau khi và chỉ khi:"),
    pCenter("E2 <= S1   HOẶC   S2 >= E1", 26, true, COLOR_PRIMARY, { before: 60, after: 60 }),
    p("Phép toán này cho phép hai nhiệm kỳ liên tiếp nối đuôi nhau sát nút (ví dụ Nhiệm kỳ 1 kết thúc lúc 23:59:59 ngày 31/12/2026 hoặc 00:00:00 ngày 01/01/2027, và Nhiệm kỳ 2 bắt đầu từ 00:00:00 ngày 01/01/2027) mà không bị báo lỗi trùng lịch."),

    makeTable(
      ["Kịch bản tạo kỳ mới", "Poll cũ / Term cũ", "Poll mới / Term mới", "Kết quả & Giải thích nghiệp vụ"],
      [
        ["1. Bầu sớm cho nhiệm kỳ kế tiếp", "Poll 1: 11/2025\nTerm 1: 01/2026–12/2026", "Poll 2: 11/2026 (24h)\nTerm 2: 01/2027–12/2027", "HỢP LỆ. Poll 2 diễn ra trong khi Term 1 đang chạy nhưng không trùng Poll 1 và không trùng Term 1."],
        ["2. Tạo 2 kỳ MAIN bỏ phiếu cùng lúc", "Poll 1: 10h–20h 15/11/26\nTerm 1: 2026", "Poll 2: 14h–22h 15/11/26\nTerm 2: 2027", "BỊ CHẶN. Vi phạm điều kiện không được tổ chức 2 cuộc bỏ phiếu MAIN cùng một thời điểm."],
        ["3. Tạo kỳ MAIN mới chen ngang vào nhiệm kỳ đang chạy", "Poll 1: 11/2025\nTerm 1: 01/2026–12/2026", "Poll 2: 06/2026 (24h)\nTerm 2: 07/2026–06/2027", "BỊ CHẶN. Term 2 chồng lấn lên Term 1 đang chạy. Trong năm 2026 chỉ được phép tạo kỳ SUPPLEMENTARY."],
        ["4. Tạo kỳ Bổ sung trong lúc Term 1 đang chạy", "Term 1 đang active", "Loại: SUPPLEMENTARY\nTerm: 0 (dùng Term 1)", "HỢP LỆ. Kỳ bổ sung thêm thành viên vào nhiệm kỳ hiện hành mà không tạo nhiệm kỳ mới."],
        ["5. Tạo kỳ Bổ sung khi chưa có Term nào", "Chưa có Term active", "Loại: SUPPLEMENTARY", "BỊ CHẶN. Revert 'No active term for SUPPLEMENTARY election'."],
        ["6. Tạo lại kỳ MAIN sau khi kỳ cũ bị Hủy", "Kỳ 1: Cancelled (hoặc quá startTime thiếu UV)", "Kỳ 2: Cùng Poll & Term với Kỳ 1", "HỢP LỆ. Hệ thống bỏ qua các kỳ đã Cancelled / _isAutoCancelled khi kiểm tra trùng lịch."]
      ],
      [22, 22, 22, 34]
    ),
    spacer(),

    h2("3.2. Điều kiện số ứng viên, Tự động hủy & Quy tắc tái đắc cử"),
    bullet("Điều kiện bắt buộc trước khi mở phiên:", "Hàm startVoting() kiểm tra candidates.length >= seats. Về mặt kỹ thuật, điều này ngăn lỗi tràn mảng trong vòng lặp lấy top seats người trúng cử; về mặt nghiệp vụ, không thể mở bầu 3 ghế nếu chỉ có 1 hoặc 2 người ứng cử."),
    bullet("Cơ chế Tự động hủy khi quá giờ bắt đầu mà thiếu ứng viên:", "Do Smart Contract EVM không có cron job tự chạy theo thời gian thực, hệ thống sử dụng hàm trạng thái động _isAutoCancelled(e): trả về true nếu e.status == Registration, e.startTime > 0, block.timestamp >= e.startTime và e.candidates.length < e.seats. Khi điều kiện này xảy ra, getElection() lập tức trả về Status.Cancelled, addCandidate() và startVoting() bị khóa cứng, và vòng lặp kiểm tra trùng lịch trong createElection() tự động bỏ qua kỳ hỏng này để Admin tạo kỳ thay thế ngay."),
    bullet("Quy tắc tham gia ứng cử giữa MAIN và SUPPLEMENTARY:", "Ở kỳ MAIN, tất cả ứng viên (kể cả thành viên HĐQT đương nhiệm muốn tái cử) đều được tham gia; khi tái đắc cử, thời gian nhiệm kỳ của họ tự động được cập nhật nối tiếp sang Term mới. Ở kỳ SUPPLEMENTARY, các thành viên đang là HĐQT đương nhiệm bị chặn ứng cử (cả qua Admin addCandidate lẫn tự ứng cử selfRegisterCandidate) nhằm đảm bảo chỉ bầu bổ sung nhân sự mới."),

    h2("3.3. Thuật toán Xử lý Đồng phiếu ở ghế cuối cùng (Tie-Breaker)"),
    p("Trong bầu cử HĐQT thực tế, tình huống có nhiều ứng viên đạt số phiếu bằng nhau ở ranh giới ghế cuối cùng xảy ra rất thường xuyên. Nếu hệ thống tự động chọn ngẫu nhiên hoặc chọn theo thứ tự đăng ký trước thì có thể thiếu công bằng so với điều lệ công ty; ngược lại, nếu cho Admin tự ý chọn lại toàn bộ danh sách trúng cử thì Admin có thể lạm quyền."),
    p("Giải pháp cân bằng tối ưu đã được triển khai trong BoardElection.sol như sau:"),
    bullet("Bước 1 — Chặn chốt tự động khi phát hiện đồng phiếu:", "Trong finalizeElection(), sau khi sắp xếp mảng chỉ số ứng viên giảm dần theo số phiếu (order), contract kiểm tra ranh giới giữa người hạng cuối cùng được trúng (order[seats - 1]) và người ngay sau đó (order[seats]). Nếu bằng phiếu nhau, finalizeElection() revert với thông báo 'Tie detected: use finalizeElectionWithTieBreaker'."),
    bullet("Bước 2 — Bảo vệ tuyệt đối nhóm chắc chắn thắng & nhóm thua:", "Trong finalizeElectionWithTieBreaker(electionId, chosenTieCandidateIds), contract tính mức phiếu đồng hạng tieVotes = candidates[order[seats - 1]].votes. Tất cả ứng viên có votes > tieVotes (guaranteedCount người) được đưa thẳng vào danh sách trúng cử — Admin KHÔNG thể loại họ. Tất cả ứng viên có votes < tieVotes bị loại hoàn toàn — Admin KHÔNG thể chọn họ."),
    bullet("Bước 3 — Admin chỉ định đủ số ghế thiếu trong nhóm đồng phiếu:", "Admin phải truyền vào mảng chosenTieCandidateIds có độ dài đúng bằng (seats - guaranteedCount), mỗi ID phải thuộc nhóm có votes == tieVotes và không được trùng lặp nhau."),

    makeTable(
      ["Trường hợp minh họa (3 ghế, 5 ứng viên)", "Số phiếu các ứng viên", "Tự động trúng", "Nhóm đồng phiếu (Admin chọn)"],
      [
        ["Trường hợp A: 2 người cao hẳn, 3 người sau bằng nhau", "Dave: 100, Eve: 80, Frank: 20, Grace: 20, Carol: 20", "Dave, Eve (2 ghế đầu)", "Frank, Grace, Carol (Admin chọn 1 trong 3 cho ghế số 3)"],
        ["Trường hợp B: Cả 5 người đều bằng phiếu nhau", "Cả 5 người cùng đạt 0 phiếu (hoặc cùng 50 phiếu)", "0 người", "Cả 5 người (Admin chọn 3 trong 5 người vào HĐQT)"],
        ["Trường hợp C: Không có đồng phiếu ở ranh giới", "Dave: 100, Eve: 80, Frank: 60, Grace: 20, Carol: 10", "Dave, Eve, Frank (3 ghế)", "Không cần Tie-breaker — dùng finalizeElection() tự động"]
      ],
      [25, 25, 20, 30]
    ),
    spacer(),

    h2("3.4. Mô hình Ví Quỹ Treasury, Tăng vốn Governance Mint & Bãi nhiệm HĐQT"),
    bullet("Kiểm soát tổng cung qua Treasury:", "Khi deploy ShareToken, 100% initialSupply (ví dụ 1.000.000 CP) được đúc vào Ví Quỹ Treasury. Admin chỉ có thể phân phối (allocateShares) không vượt quá số dư hiện có của Quỹ, và có thể thu hồi cổ phần (reclaimShares) từ ví cổ đông về lại Quỹ."),
    bullet("Tăng vốn điều lệ bởi HĐQT (Governance Mint):", "Chỉ thành viên HĐQT đương nhiệm mới có quyền tạo đề xuất tăng vốn (proposeMint) và biểu quyết (voteMint — mỗi ghế HĐQT 1 phiếu, không phụ thuộc số cổ phần cá nhân). Khi số phiếu đồng ý đạt >50% tổng số ghế HĐQT hiện hành (yesVotes * 2 > boardSize), bất kỳ ai cũng có thể gọi executeMint() để đúc thêm cổ phần vào Ví Quỹ Treasury."),
    bullet("Bãi nhiệm HĐQT & Tự động mất tư cách:", "Cổ đông bỏ phiếu bãi nhiệm riêng biệt cho từng thành viên HĐQT bị đề xuất; nếu >50% tổng phiếu hợp lệ chọn Đồng ý, thành viên đó bị tước quyền HĐQT ngay lập tức. Ngoài ra, nếu thành viên HĐQT chuyển hết cổ phần (balanceOf == 0) hoặc tự nguyện từ nhiệm (resignFromBoard) hoặc hết thời hạn nhiệm kỳ, tư cách HĐQT tự động mất hiệu lực."),

    pageBreak(),

    // ==================== CHƯƠNG 4 ====================
    h1("CHƯƠNG 4: THIẾT KẾ KIẾN TRÚC, SMART CONTRACT & LUỒNG HOẠT ĐỘNG"),

    h2("4.1. Sơ đồ Kiến trúc hệ thống 3 tầng"),
    p("Hệ thống được phân tách thành 3 tầng độc lập giúp tách biệt giao diện người dùng, lớp ký giao dịch bảo mật trên ví trình duyệt và lớp xử lý logic bất biến trên Blockchain:"),
    ...embedChart("chart_architecture.png", "Hình 4.1: Sơ đồ Kiến trúc tổng thể 3 tầng (Frontend dApp – MetaMask – Smart Contracts)", 580, 348),
    spacer(),

    h2("4.2. Biểu đồ chuyển trạng thái Kỳ Bầu cử (State Machine)"),
    ...embedChart("chart_state_machine.png", "Hình 4.2: Biểu đồ chuyển trạng thái Kỳ Bầu cử trên BoardElection.sol", 580, 328),
    spacer(),

    h2("4.3. Thiết kế cấu trúc dữ liệu Smart Contract"),
    h3("4.3.1. Cấu trúc dữ liệu trong BoardElection.sol"),
    makeTable(
      ["Struct / Enum", "Các trường dữ liệu chính", "Vai trò & Ý nghĩa lưu trữ On-chain"],
      [
        ["enum ElectionType", "MAIN (0), SUPPLEMENTARY (1)", "Phân biệt bầu cử nhiệm kỳ mới và bầu cử bổ sung."],
        ["enum Status", "None (0), Registration (1), Voting (2), Closed (3), Cancelled (4)", "Quản lý vòng đời hợp lệ của từng kỳ bầu cử."],
        ["struct Candidate", "address wallet, string name, string profileCid, uint256 votes", "Lưu thông tin ứng viên và tổng số phiếu dồn (ẩn khi Voting)."],
        ["struct Election", "title, seats, electionType, status, snapshotBlock, startTime, endTime, termStartTime, termEndTime, totalVotersVoted, totalVotingPowerUsed, totalEligiblePower, candidates[], hasVoted, isCandidateWallet", "Lưu toàn bộ cấu hình thời gian poll/term, thống kê tỷ lệ tham gia và danh sách ứng viên."],
        ["struct Term", "termId, electionId, startTime, endTime, active", "Quản lý khung thời gian hiệu lực của từng nhiệm kỳ HĐQT."],
        ["struct MemberTermInfo", "termId, joinedAt, isSupplementary, resignedOrDismissed", "Gắn kết từng thành viên HĐQT với nhiệm kỳ của họ và trạng thái thôi nhiệm."],
        ["struct DismissalProposal", "id, title, snapshotBlock, deadline, finalized, targets[], hasVotedTarget", "Lưu đề xuất bãi nhiệm nhiều mục tiêu kèm kết quả biểu quyết từng người."]
      ],
      [22, 38, 40]
    ),
    spacer(),

    h3("4.3.2. Cấu trúc dữ liệu trong ShareToken.sol"),
    makeTable(
      ["Thành phần", "Kiểu dữ liệu & Trường chính", "Vai trò & Ý nghĩa lưu trữ On-chain"],
      [
        ["treasury", "address public immutable", "Địa chỉ Ví Quỹ công ty nắm giữ lượng cổ phần chưa phân phối."],
        ["boardElection", "IBoardElectionChecker", "Tham chiếu tới BoardElection để kiểm tra tư cách HĐQT đương nhiệm."],
        ["struct MintProposal", "id, amount, reason, createdAt, deadline, yesVotes, executed, cancelled, hasVoted", "Lưu đề xuất tăng vốn điều lệ và số ghế HĐQT đã biểu quyết đồng ý."]
      ],
      [22, 36, 42]
    ),
    spacer(),

    h2("4.4. Biểu đồ Tuần tự (Sequence Diagrams) các luồng nghiệp vụ trọng tâm"),
    ...embedChart("chart_sequence_voting.png", "Hình 4.3: Biểu đồ Tuần tự — Bầu dồn phiếu, Xử lý Đồng phiếu & Chốt Nhiệm kỳ", 580, 348),
    spacer(),
    ...embedChart("chart_treasury_mint.png", "Hình 4.4: Sơ đồ luồng Quản trị Tài chính (Treasury Mint) & Bãi nhiệm HĐQT", 580, 328),

    pageBreak(),

    // ==================== CHƯƠNG 5 ====================
    h1("CHƯƠNG 5: TRIỂN KHAI, KIỂM THỬ & ĐÁNH GIÁ AN TOÀN BẢO MẬT"),

    h2("5.1. Môi trường triển khai & Cấu hình Sepolia Testnet"),
    p("Hệ thống được biên dịch bằng trình biên dịch Solidity solc 0.8.34 với bộ tối ưu optimizer (200 runs), triển khai lên mạng Ethereum Sepolia Testnet (Chain ID: 11155111) thông qua script tự động deploy-sepolia.js. Script thực hiện tuần tự 3 bước: (1) Deploy ShareToken đúc 1.000.000 CP vào Ví Quỹ Treasury; (2) Deploy BoardElection; (3) Gọi setBoardElection() liên kết 2 contract và tự động cập nhật địa chỉ + ABI mới vào frontend/config.js."),

    h2("5.2. Kết quả kiểm thử tự động (Hardhat & Foundry)"),
    p("Toàn bộ 25 kịch bản kiểm thử (3 Solidity Fuzz/Unit tests + 22 Mocha/Chai Integration tests) đều vượt qua 100% sau lần chỉnh sửa cuối cùng:"),
    ...embedChart("chart_test_results.png", "Hình 5.1: Biểu đồ thống kê kết quả kiểm thử tự động theo từng phân hệ (25/25 PASS)", 580, 290),
    spacer(),

    makeTable(
      ["Mã TC", "Phân hệ", "Kịch bản kiểm thử & Khẳng định (Assertions)", "Trạng thái"],
      TEST_CASES,
      [14, 16, 58, 12]
    ),
    spacer(),

    h2("5.3. Đánh giá An toàn & Bảo mật Smart Contract"),
    bullet("1. Phòng chống tấn công Reentrancy:", "Mọi hàm chuyển token (allocateShares, reclaimShares, executeMint) và bỏ phiếu/chốt bãi nhiệm (vote, voteDismissal, finalizeDismissal) đều gắn modifier nonReentrant của OpenZeppelin."),
    bullet("2. Phòng chống thao túng quyền biểu quyết (Flash-loan / Double Voting):", "Sử dụng cơ chế Snapshot Block (getPastVotes tại block.number - 1). Mọi giao dịch mua hoặc vay cổ phần sau thời điểm mở phiên đều có quyền biểu quyết = 0 trong kỳ đó."),
    bullet("3. Phòng chống DoS hết Gas (Unbounded Loop):", "Giới hạn tối đa MAX_CANDIDATES = 50 ứng viên mỗi kỳ bầu cử, đảm bảo vòng lặp sắp xếp kết quả không bao giờ vượt quá Block Gas Limit."),
    bullet("4. Ngăn chặn lạm quyền Admin:", "Admin không thể tự đúc thêm cổ phần (phải qua >50% ghế HĐQT duyệt); không thể xem hay sửa phiếu bầu; không thể loại người chắc chắn thắng hoặc chọn người thua khi xảy ra đồng phiếu."),

    pageBreak(),

    // ==================== CHƯƠNG 6 ====================
    h1("CHƯƠNG 6: THIẾT KẾ GIAO DIỆN & MINH HỌA VẬN HÀNH HỆ THỐNG"),
    p("Chương này mô tả chi tiết các màn hình giao diện người dùng (dApp) tương ứng với từng Actor và chừa sẵn các khung minh họa để gắn ảnh chụp màn hình thực tế khi vận hành trên mạng Sepolia."),

    h2("6.1. Màn hình Đăng nhập & Phân quyền Ví MetaMask"),
    p("Người dùng kết nối ví MetaMask. Hệ thống tự động kiểm tra Chain ID (Sepolia 11155111), truy vấn hasRole(ELECTION_ADMIN_ROLE) trên BoardElection.sol và balanceOf() trên ShareToken.sol để điều hướng chính xác vào màn hình Admin, Cổ đông, Ứng viên, Cổ đông kiêm Ứng viên hoặc Chế độ xem công khai."),
    imagePlaceholder("Hình 6.1 — Màn hình Đăng nhập & Kết nối Ví MetaMask", "Chụp màn hình trang đăng nhập hiển thị nút Kết nối MetaMask và huy hiệu mạng Sepolia 11155111."),
    spacer(),

    h2("6.2. Màn hình Admin — Tạo Kỳ Bầu Cử & Kiểm tra Điều kiện 24h / Trùng lịch"),
    p("Modal Tạo kỳ bầu cử cho phép Admin chọn loại kỳ (MAIN hoặc SUPPLEMENTARY), nhập số ghế, khung thời gian bỏ phiếu (tự động chặn nếu > 24 giờ hoặc trùng lịch với kỳ MAIN khác) và khung thời gian hiệu lực nhiệm kỳ mới."),
    imagePlaceholder("Hình 6.2 — Giao diện Admin: Modal Tạo Kỳ Bầu Cử Mới", "Chụp Modal Tạo kỳ bầu cử với các trường chọn Nhiệm kỳ mới/Bổ sung, Thời gian nhiệm kỳ, Thời gian mở-đóng <= 24h và Pre-flight summary."),
    spacer(),

    h2("6.3. Màn hình Admin — Quản lý Danh sách Cổ đông & Cổ phần Nội bộ"),
    p("Bảng quản lý danh sách cổ đông nội bộ đã tự động ẩn ví Admin gốc để tránh thao tác nhầm. Admin có thể thêm ví mới, gán vai trò (Cổ đông / Ứng viên / Cả 2), bấm 'Cấp CP' (allocateShares kiểm tra hạn mức Ví Quỹ) hoặc bấm 'Thu hồi' (reclaimShares đưa cổ phần về lại Ví Quỹ)."),
    imagePlaceholder("Hình 6.3 — Bảng Quản lý Danh sách Cổ đông & Cổ phần Nội bộ", "Chụp bảng Danh sách ví nội bộ với các nút Sửa, Cho Ứng Cử, Cấp CP, Thu hồi, Xóa (không hiển thị ví Admin)."),
    spacer(),

    h2("6.4. Màn hình Quản lý Ví Quỹ Treasury & HĐQT Biểu quyết Tăng vốn"),
    p("Hiển thị 3 chỉ số thời gian thực: Số dư Ví Quỹ (Treasury), Cổ phần đã phân phối lưu hành, và Tổng cung cổ phần. Khi thành viên HĐQT đương nhiệm đăng nhập, giao diện hiển thị thêm nút Đề xuất tăng vốn và các thẻ biểu quyết (HĐQT Đồng Ý / Thực Thi Đúc CP khi đạt >50% số ghế)."),
    imagePlaceholder("Hình 6.4 — Thống kê Ví Quỹ Treasury & Đề xuất Tăng vốn Điều lệ", "Chụp thẻ thống kê Ví Quỹ Treasury và danh sách Đề xuất tăng vốn kèm nút biểu quyết của HĐQT."),
    spacer(),

    h2("6.5. Màn hình Admin — Quản lý Ứng viên & Theo dõi Nhiệm kỳ"),
    p("Hiển thị toàn bộ danh sách ứng viên đã được duyệt hoặc đã tham gia tranh cử, kèm tên kỳ bầu cử, loại kỳ (Nhiệm kỳ chính / Bổ sung), khung thời gian nhiệm kỳ, số phiếu đạt được và trạng thái trúng cử."),
    imagePlaceholder("Hình 6.5 — Bảng Quản lý Ứng viên HĐQT của Admin", "Chụp tab Quản lý ứng viên hiển thị đầy đủ thông tin kỳ, nhiệm kỳ, điểm phiếu và huy hiệu Trúng cử."),
    spacer(),

    h2("6.6. Màn hình Ứng viên — Quản lý Ứng cử & Tự Ứng Cử Ngay"),
    p("Cung cấp cho Ứng viên và Cổ đông kiêm Ứng viên không gian riêng để xem thống kê tổng hợp (Tổng số phiếu, Số kỳ tham gia, Số kỳ đắc cử, Tỷ lệ trúng cử), danh sách các kỳ đang mở đăng ký kèm nút 'Tự Ứng Cử Ngay' (tự động điền sẵn thông tin tài khoản vào Modal xác nhận)."),
    imagePlaceholder("Hình 6.6 — Màn hình Quản lý Ứng cử & Modal Tự Ứng Cử", "Chụp tab Lịch sử ứng cử hiển thị khu vực các kỳ đang mở tự ứng cử và Modal Xác nhận Tự Ứng Cử đã điền sẵn thông tin tài khoản."),
    spacer(),

    h2("6.7. Màn hình Cổ đông — Bỏ phiếu Bầu dồn (Cumulative Voting)"),
    p("Hiển thị số dư cổ phần tại snapshot, tổng số phiếu tối đa được phép dồn (Balance × Seats), danh sách ứng viên (ẩn số phiếu người khác) và thanh nhập phân bổ phiếu cho từng ứng viên."),
    imagePlaceholder("Hình 6.7 — Giao diện Cổ đông Bỏ phiếu Bầu dồn", "Chụp màn hình bỏ phiếu của Cổ đông hiển thị quyền biểu quyết tối đa và các ô phân bổ phiếu cho ứng viên."),
    spacer(),

    h2("6.8. Giao diện Xử lý Đồng phiếu (Tie-Breaker) & Công bố Kết quả"),
    p("Khi kỳ bầu cử hết giờ và xảy ra đồng phiếu ở ghế cuối cùng, hệ thống hiển thị Modal Tie-Breaker liệt kê nhóm ứng viên đồng phiếu để Admin tick chọn đúng số ghế còn thiếu, sau đó công bố bảng điểm minh bạch."),
    imagePlaceholder("Hình 6.8 — Modal Xử lý Đồng phiếu (Tie-Breaker)", "Chụp Modal Admin chọn ứng viên trong nhóm đồng phiếu (finalizeElectionWithTieBreaker)."),
    spacer(),
    imagePlaceholder("Hình 6.9 — Bảng Công bố Kết quả & Thống kê Tỷ lệ tham gia", "Chụp bảng kết quả sau khi đóng phiên với đầy đủ số phiếu từng ứng viên và danh sách HĐQT trúng cử."),
    spacer(),

    h2("6.9. Giao diện Quản trị Bãi nhiệm HĐQT (Dropdown Nhiệm kỳ & Thành viên)"),
    p("Admin hoặc Thành viên HĐQT mở Modal Bãi nhiệm, chọn Nhiệm kỳ/Cuộc bầu cử và Thành viên HĐQT đương nhiệm trực tiếp từ danh sách dropdown tự động lấy từ Smart Contract, sau đó Cổ đông thực hiện bỏ phiếu Đồng ý / Phản đối và chốt kết quả bãi nhiệm."),
    imagePlaceholder("Hình 6.10 — Modal Đề xuất Bãi nhiệm (Dropdown) & Biểu quyết Bãi nhiệm", "Chụp Modal Tạo Đề Xuất Bãi Nhiệm dùng dropdown chọn Nhiệm kỳ và Thành viên HĐQT cùng danh sách biểu quyết bãi nhiệm."),

    pageBreak(),

    // ==================== CHƯƠNG 7 ====================
    h1("CHƯƠNG 7: KẾT LUẬN & HƯỚNG PHÁT TRIỂN"),

    h2("7.1. Kết quả đạt được"),
    p("Hệ thống Bầu cử và Quản trị HĐQT Doanh nghiệp trên nền tảng Blockchain đã giải quyết trọn vẹn bài toán minh bạch, an toàn và tự động hóa quy trình quản trị cổ đông:"),
    bullet("Hoàn thiện cặp Smart Contract chuẩn mực:", "ShareToken.sol và BoardElection.sol đáp ứng đầy đủ các quy tắc nghiệp vụ phức tạp như tách bạch poll/term, giới hạn 24h, tự động hủy khi thiếu ứng viên, tự ứng cử, xử lý đồng phiếu minh bạch, Ví Quỹ Treasury, Governance Mint và Bãi nhiệm HĐQT."),
    bullet("Giao diện dApp trực quan, đồng bộ:", "Tự động phân vai theo ví MetaMask, chặn lỗi đầu vào ngay trên UI trước khi tốn phí gas giao dịch trên Ethereum Sepolia."),
    bullet("Độ tin cậy kiểm chứng:", "100% các tình huống nghiệp vụ cốt lõi và tình huống biên đều đã được viết kiểm thử tự động với kết quả 25/25 test case đạt yêu cầu."),

    h2("7.2. Hướng phát triển trong tương lai"),
    bullet("Tích hợp Zero-Knowledge Proof (ZKP):", "Ẩn danh tính người bỏ phiếu (không chỉ ẩn số phiếu ứng viên trong lúc Voting mà ẩn hoàn toàn mối liên hệ giữa ví cổ đông và lựa chọn ứng viên kể cả sau khi đóng phiên)."),
    bullet("Ví đa chữ ký (Multi-sig Gnosis Safe):", "Thay thế ví đơn cho vai trò Super Admin bằng cơ chế Multi-sig (cần chữ ký của cả Chủ tịch HĐQT, Trưởng Ban Kiểm soát và Thư ký đại hội) để tăng cường bảo mật ở mức cao nhất."),
    bullet("Triển khai trên mạng Layer-2 (Arbitrum / Optimism / Base):", "Giảm chi phí gas giao dịch xuống mức rất thấp cho các doanh nghiệp có hàng chục nghìn cổ đông tham gia bỏ phiếu đồng thời.")
  ];

  const doc = new Document({
    styles: {
      default: {
        document: {
          run: { font: FONT_FAMILY, size: 24, color: COLOR_TEXT }
        }
      }
    },
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1134, bottom: 1134, left: 1417, right: 1134 }
          }
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: "Đồ án Blockchain: Hệ thống Bầu cử & Quản trị HĐQT Doanh nghiệp",
                    italics: true,
                    size: 18,
                    color: COLOR_MUTED,
                    font: FONT_FAMILY
                  })
                ]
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
        children
      }
    ]
  });

  const outPath = path.join(process.cwd(), "baocao", "Bao_Cao_Do_An_Bau_HDQT_Blockchain_Day_Du_2026.docx");
  const buffer = await Packer.toBuffer(doc);
  fs.writeFileSync(outPath, buffer);
  console.log("Generated comprehensive report successfully at:", outPath);
}

generateReport().catch((err) => {
  console.error("Failed to generate report:", err);
  process.exit(1);
});
