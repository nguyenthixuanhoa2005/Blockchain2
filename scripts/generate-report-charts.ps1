Add-Type -AssemblyName System.Drawing

$outDir = Join-Path (Get-Location) "baocao\charts"
if (!(Test-Path $outDir)) { New-Item -ItemType Directory -Path $outDir -Force | Out-Null }

function RectF([float]$x, [float]$y, [float]$w, [float]$h) {
    return New-Object System.Drawing.RectangleF($x, $y, $w, $h)
}

function New-Canvas([int]$w, [int]$h, [string]$title) {
    $bmp = New-Object System.Drawing.Bitmap($w, $h)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    $g.Clear([System.Drawing.Color]::White)

    # Border frame
    $framePen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(203, 213, 225), 2)
    $g.DrawRectangle($framePen, 8, 8, $w - 16, $h - 16)

    # Header bar
    $hdrBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(31, 78, 120))
    $g.FillRectangle($hdrBrush, 8, 8, $w - 16, 54)
    $titleFont = New-Object System.Drawing.Font("Segoe UI", 16, [System.Drawing.FontStyle]::Bold)
    $sf = New-Object System.Drawing.StringFormat
    $sf.Alignment = [System.Drawing.StringAlignment]::Center
    $sf.LineAlignment = [System.Drawing.StringAlignment]::Center
    $g.DrawString($title, $titleFont, [System.Drawing.Brushes]::White, (RectF 12 8 ($w - 24) 54), $sf)

    return @{ Bmp = $bmp; G = $g }
}

function Draw-RoundBox($g, [int]$x, [int]$y, [int]$w, [int]$h, [string]$fillHex, [string]$borderHex, [string]$title, [string]$sub = "", [int]$titleSize = 11) {
    $fill = [System.Drawing.ColorTranslator]::FromHtml($fillHex)
    $border = [System.Drawing.ColorTranslator]::FromHtml($borderHex)
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $r = 12
    $path.AddArc($x, $y, $r, $r, 180, 90)
    $path.AddArc($x + $w - $r, $y, $r, $r, 270, 90)
    $path.AddArc($x + $w - $r, $y + $h - $r, $r, $r, 0, 90)
    $path.AddArc($x, $y + $h - $r, $r, $r, 90, 90)
    $path.CloseFigure()

    $brush = New-Object System.Drawing.SolidBrush($fill)
    $pen = New-Object System.Drawing.Pen($border, 2)
    $g.FillPath($brush, $path)
    $g.DrawPath($pen, $path)

    $sf = New-Object System.Drawing.StringFormat
    $sf.Alignment = [System.Drawing.StringAlignment]::Center
    $sf.LineAlignment = [System.Drawing.StringAlignment]::Center
    $tFont = New-Object System.Drawing.Font("Segoe UI", $titleSize, [System.Drawing.FontStyle]::Bold)
    $sFont = New-Object System.Drawing.Font("Segoe UI", 9.5, [System.Drawing.FontStyle]::Regular)
    $tBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(15, 23, 42))
    $sBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(71, 85, 105))

    if ($sub -ne "") {
        $g.DrawString($title, $tFont, $tBrush, (RectF ($x + 6) ($y + 6) ($w - 12) ($h * 0.45)), $sf)
        $g.DrawString($sub, $sFont, $sBrush, (RectF ($x + 6) ($y + $h * 0.42) ($w - 12) ($h * 0.54)), $sf)
    } else {
        $g.DrawString($title, $tFont, $tBrush, (RectF ($x + 6) ($y + 4) ($w - 12) ($h - 8)), $sf)
    }
}

function Draw-Arrow($g, [int]$x1, [int]$y1, [int]$x2, [int]$y2, [string]$colorHex = "#334155", [string]$label = "", [bool]$dashed = $false) {
    $col = [System.Drawing.ColorTranslator]::FromHtml($colorHex)
    $pen = New-Object System.Drawing.Pen($col, 2.2)
    if ($dashed) { $pen.DashStyle = [System.Drawing.Drawing2D.DashStyle]::Dash }
    $cap = New-Object System.Drawing.Drawing2D.AdjustableArrowCap(5, 6)
    $pen.CustomEndCap = $cap
    $g.DrawLine($pen, $x1, $y1, $x2, $y2)

    if ($label -ne "") {
        $mx = [int](($x1 + $x2) / 2)
        $my = [int](($y1 + $y2) / 2) - 12
        $lFont = New-Object System.Drawing.Font("Segoe UI", 9, [System.Drawing.FontStyle]::Bold)
        $lBrush = New-Object System.Drawing.SolidBrush($col)
        $sf = New-Object System.Drawing.StringFormat
        $sf.Alignment = [System.Drawing.StringAlignment]::Center
        $bgRect = RectF ($mx - 110) ($my - 9) 220 20
        $g.FillRectangle([System.Drawing.Brushes]::White, $bgRect)
        $g.DrawString($label, $lFont, $lBrush, $bgRect, $sf)
    }
}

# 1. Architecture Diagram
$c1 = New-Canvas 1200 720 "SO DO KIEN TRUC TONG THE 3 TANG HE THONG BAU CU HDQT BLOCKCHAIN"
$g = $c1.G
Draw-RoundBox $g 60 90 1080 120 "#EFF6FF" "#2563EB" "TANG 1: GIAO DIEN NGUOI DUNG (FRONTEND dApp - HTML5 / JS / Ethers.js v6)" "Admin Dashboard | Quan ly Vi noi bo | Quan ly Ung vien & Tu ung cu | Co dong Bo phieu | HDQT Tang von & Bai nhiem" 12
Draw-Arrow $g 600 210 600 265 "#2563EB" "Ket noi RPC & Yeu cau ky so (window.ethereum)"
Draw-RoundBox $g 220 265 760 100 "#FFFBEB" "#D97706" "TANG 2: VI DIEN TU & XAC THUC (METAMASK PROVIDER)" "Quan ly Private Key cuc bo | Ky so giao dich (Sign Tx) | Ket noi mang Ethereum Sepolia Testnet (Chain ID: 11155111)" 12
Draw-Arrow $g 400 365 320 430 "#059669" "Giao dich Co phan & Tang von"
Draw-Arrow $g 800 365 880 430 "#7C3AED" "Giao dich Bau cu & Quan tri"
Draw-RoundBox $g 60 430 510 190 "#ECFDF5" "#059669" "SMART CONTRACT: ShareToken.sol" "Chuan ERC20 + ERC20Votes + ERC20Permit (decimals = 0)`n- 100% Tong cung ban dau duc vao Vi Quy (Treasury)`n- allocateShares() / reclaimShares() [ALLOCATOR_ROLE]`n- Governance Mint: proposeMint -> voteMint -> executeMint (>50%)" 11
Draw-RoundBox $g 630 430 510 190 "#F5F3FF" "#7C3AED" "SMART CONTRACT: BoardElection.sol" "AccessControl + Pausable + ReentrancyGuard`n- Ky MAIN (chong trung poll & term, <=24h) & SUPPLEMENTARY`n- Tu ung cu (selfRegisterCandidate) & Tu huy thieu nguoi`n- Bau don phieu, An phieu (Voting) & TieBreaker (Dong phieu)`n- Bai nhiem (>50%) & Tu mat tu cach (balance == 0 / het han)" 11
Draw-Arrow $g 570 525 630 525 "#0F172A" "Kiem tra HDQT"
Draw-Arrow $g 630 555 570 555 "#0F172A" "" $true
Draw-RoundBox $g 60 645 1080 50 "#F1F5F9" "#64748B" "HA TANG MANG BLOCKCHAIN (ETHEREUM SEPOLIA TESTNET / HARDHAT LOCAL EVM) & METADATA JSON" "" 10
$c1.Bmp.Save((Join-Path $outDir "chart_architecture.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $c1.Bmp.Dispose()

# 2. Use Case Diagram
$c2 = New-Canvas 1200 760 "BIEU DO USE CASE TONG QUAT HE THONG BAU CU & QUAN TRI HDQT"
$g = $c2.G
Draw-RoundBox $g 290 85 620 645 "#F8FAFC" "#475569" "" ""
$hdrF = New-Object System.Drawing.Font("Segoe UI", 11, [System.Drawing.FontStyle]::Bold)
$g.DrawString("PHAM VI HE THONG DAPP & SMART CONTRACT", $hdrF, [System.Drawing.Brushes]::DarkSlateGray, 430, 95)

# Actors Left
Draw-RoundBox $g 35 120 200 95 "#FEF2F2" "#DC2626" "ADMIN GOC" "DEFAULT_ADMIN +`nELECTION_ADMIN +`nALLOCATOR_ROLE" 11
Draw-RoundBox $g 35 340 200 90 "#EFF6FF" "#2563EB" "CO DONG (VOTER)" "So huu ShareToken`n(>0 CP tai snapshot)" 11
Draw-RoundBox $g 35 550 200 90 "#F5F3FF" "#7C3AED" "UNG VIEN" "Candidate /`nVoter-Candidate" 11

# Actors Right
Draw-RoundBox $g 965 180 200 105 "#ECFDF5" "#059669" "THANH VIEN HDQT" "Active Board Member`n(_checkActive == true)" 11
Draw-RoundBox $g 965 490 200 95 "#F1F5F9" "#64748B" "CONG CHUNG" "Public / Bat ky ai`n(Permissionless)" 11

# Use cases inside
$ucs = @(
    @(340, 130, 240, 50, "#FEE2E2", "#DC2626", "UC01: Tao ky MAIN / Bo sung"),
    @(610, 130, 260, 50, "#FEE2E2", "#DC2626", "UC02: Nap UV, Mo/Dong & Huy ky"),
    @(340, 200, 240, 50, "#FEE2E2", "#DC2626", "UC03: Phan phoi / Thu hoi CP"),
    @(610, 200, 260, 50, "#FEE2E2", "#DC2626", "UC04: Xu ly Dong phieu (TieBreaker)"),
    @(340, 275, 240, 50, "#FEF3C7", "#D97706", "UC05: Pause / Unpause khan cap"),
    @(610, 275, 260, 50, "#DCFCE7", "#059669", "UC06: De xuat & Vote Tang von"),
    @(340, 355, 240, 50, "#DBEAFE", "#2563EB", "UC07: Bo phieu Bau don (Vote)"),
    @(610, 355, 260, 50, "#DCFCE7", "#059669", "UC08: Tu nguyen Tu nhiem (Resign)"),
    @(340, 435, 240, 50, "#DBEAFE", "#2563EB", "UC09: Bo phieu Bai nhiem HDQT"),
    @(610, 435, 260, 50, "#FFE4E6", "#E11D48", "UC10: Tao De xuat Bai nhiem"),
    @(340, 515, 240, 50, "#EDE9FE", "#7C3AED", "UC11: Tu dang ky Ung cu"),
    @(610, 515, 260, 50, "#F1F5F9", "#475569", "UC12: Thuc thi Mint / Bai nhiem"),
    @(340, 595, 240, 50, "#EDE9FE", "#7C3AED", "UC13: Xem Lich su & Diem so"),
    @(610, 595, 260, 50, "#F1F5F9", "#475569", "UC14: Xem Ket qua & Huy qua han")
)
foreach ($u in $ucs) {
    Draw-RoundBox $g $u[0] $u[1] $u[2] $u[3] $u[4] $u[5] $u[6] "" 10
}
Draw-Arrow $g 235 155 340 155 "#DC2626"
Draw-Arrow $g 235 170 340 225 "#DC2626"
Draw-Arrow $g 235 185 340 300 "#D97706"
Draw-Arrow $g 235 380 340 380 "#2563EB"
Draw-Arrow $g 235 395 340 460 "#2563EB"
Draw-Arrow $g 235 585 340 540 "#7C3AED"
Draw-Arrow $g 235 605 340 620 "#7C3AED"
Draw-Arrow $g 965 225 870 300 "#059669"
Draw-Arrow $g 965 240 870 380 "#059669"
Draw-Arrow $g 965 255 870 460 "#E11D48"
Draw-Arrow $g 965 535 870 540 "#475569"
Draw-Arrow $g 965 550 870 620 "#475569"
$c2.Bmp.Save((Join-Path $outDir "chart_usecase.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $c2.Bmp.Dispose()

# 3. State Machine Diagram
$c3 = New-Canvas 1200 680 "BIEU DO CHUYEN TRANG THAI KY BAU CU (STATE MACHINE)"
$g = $c3.G
Draw-RoundBox $g 50 260 150 80 "#F1F5F9" "#64748B" "None (0)" "Chua khoi tao" 11
Draw-RoundBox $g 300 245 230 110 "#FEF3C7" "#D97706" "Registration (1)" "Cho nap ung vien`n(Admin add / Tu ung cu)" 11
Draw-RoundBox $g 300 470 230 100 "#FEE2E2" "#DC2626" "Cancelled (4)" "Da huy / Tu huy`n(Giai phong lich MAIN)" 11
Draw-RoundBox $g 650 245 220 110 "#DBEAFE" "#2563EB" "Voting (2)" "Dang bo phieu (<=24h)`n(An so phieu ung vien)" 11
Draw-RoundBox $g 960 245 190 110 "#DCFCE7" "#059669" "Closed (3)" "Da chot ket qua`n(Cong khai & Mo Term)" 11
Draw-RoundBox $g 650 470 280 100 "#FFFBEB" "#D97706" "Tie-Breaker Check" "Neu dong phieu ghe cuoi:`nAdmin chon trong nhom hoa" 10

Draw-Arrow $g 200 300 300 300 "#0F172A" "createElection()"
Draw-Arrow $g 415 355 415 470 "#DC2626" "cancelElection / Qua startTime < seats"
Draw-Arrow $g 530 300 650 300 "#2563EB" "startVoting(>=seats, <=24h)"
Draw-Arrow $g 870 300 960 300 "#059669" "finalizeElection() [Khong hoa]"
Draw-Arrow $g 760 355 760 470 "#D97706" "Neu tied == true"
Draw-Arrow $g 930 520 1055 355 "#059669" "finalizeWithTieBreaker()"
$c3.Bmp.Save((Join-Path $outDir "chart_state_machine.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $c3.Bmp.Dispose()

# 4. Timeline Separation Diagram (Poll vs Term)
$c4 = New-Canvas 1200 640 "BIEU DO TACH BACH THOI GIAN BO PHIEU (POLL) VA HIEU LUC NHIEM KY (TERM)"
$g = $c4.G
# Axis
$axisPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(51, 65, 85), 3)
$g.DrawLine($axisPen, 70, 520, 1130, 520)
$axFont = New-Object System.Drawing.Font("Segoe UI", 10, [System.Drawing.FontStyle]::Bold)
$g.DrawString("11/2025", $axFont, [System.Drawing.Brushes]::Black, 100, 535)
$g.DrawString("01/01/2026", $axFont, [System.Drawing.Brushes]::Black, 240, 535)
$g.DrawString("11/2026 (Hien tai)", $axFont, [System.Drawing.Brushes]::DarkBlue, 520, 535)
$g.DrawString("31/12/2026", $axFont, [System.Drawing.Brushes]::Black, 690, 535)
$g.DrawString("01/01/2027", $axFont, [System.Drawing.Brushes]::Black, 790, 535)
$g.DrawString("31/12/2027", $axFont, [System.Drawing.Brushes]::Black, 1030, 535)

# Term 1 & Poll 1
Draw-RoundBox $g 90 130 140 70 "#DBEAFE" "#2563EB" "Poll Ky 1" "11/2025 (<=24h)" 10
Draw-RoundBox $g 250 240 460 80 "#DCFCE7" "#059669" "HIEU LUC NHIEM KY 2026 - 2027 (Term #1)" "01/01/2026  --->  31/12/2026" 11

# Poll 2 & Term 2
Draw-RoundBox $g 540 130 150 70 "#EDE9FE" "#7C3AED" "Poll Ky 2" "11/2026 (<=24h)" 10
Draw-RoundBox $g 780 240 330 80 "#E0F2FE" "#0284C7" "HIEU LUC NHIEM KY 2027 - 2028 (Term #2)" "01/01/2027  --->  31/12/2027" 11

# Rules boxes
Draw-RoundBox $g 90 365 490 120 "#ECFDF5" "#059669" "HOP LE: Bau cu Ky 2 dien ra trong luc Term 1 dang chay" "Poll Ky 2 (11/2026) KHONG trung Poll Ky 1 (11/2025)`nTerm Ky 2 (2027) KHONG trung Term Ky 1 (2026)`n=> Cho phep to chuc chuan bi truoc nhiem ky ke tiep!" 10
Draw-RoundBox $g 620 365 490 120 "#FEF2F2" "#DC2626" "BI CHAN: Chong lan 2 ky MAIN cung luc" "- Neu tao Poll moi trung ngay voi Poll Ky 2 => REVERT`n- Neu tao Term moi trung vao nam 2026 => REVERT`n(Trong nam 2026 chi duoc phep Bau bo sung SUPPLEMENTARY)" 10
Draw-Arrow $g 615 200 615 240 "#7C3AED" "" $true
$c4.Bmp.Save((Join-Path $outDir "chart_timeline_overlap.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $c4.Bmp.Dispose()

# 5. Sequence Diagram Voting & TieBreaker
$c5 = New-Canvas 1200 720 "BIEU DO TUAN TU (SEQUENCE DIAGRAM): BAU DON PHIEU & XU LY DONG PHIEU"
$g = $c5.G
$actors = @(
    @(110, "Admin Goc", "#DC2626"),
    @(370, "Ung Vien", "#7C3AED"),
    @(630, "Co Dong", "#2563EB"),
    @(940, "BoardElection.sol", "#059669")
)
$lifePen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(148, 163, 184), 2)
$lifePen.DashStyle = [System.Drawing.Drawing2D.DashStyle]::Dash
foreach ($a in $actors) {
    Draw-RoundBox $g ($a[0]-75) 85 150 45 "#F8FAFC" $a[2] $a[1] "" 10
    $g.DrawLine($lifePen, $a[0], 130, $a[0], 680)
}
Draw-Arrow $g 110 175 940 175 "#DC2626" "1. createElection(MAIN, poll<=24h, term)"
Draw-Arrow $g 370 230 940 230 "#7C3AED" "2. selfRegisterCandidate() / addCandidate()"
Draw-Arrow $g 110 285 940 285 "#DC2626" "3. startVoting() [>= seats, chot snapshotBlock]"
Draw-Arrow $g 630 340 940 340 "#2563EB" "4. vote(ids, amounts) [sum <= pastVotes*seats]"
Draw-Arrow $g 940 395 630 395 "#059669" "5. getCandidate() => An phieu (votes=0, revealed=false)" $true
Draw-Arrow $g 110 455 940 455 "#DC2626" "6. finalizeElection() [Neu khong dong phieu -> Closed]"
Draw-Arrow $g 940 510 110 510 "#D97706" "7. Revert 'Tie detected' neu hoa o ghe cuoi" $true
Draw-Arrow $g 110 570 940 570 "#D97706" "8. finalizeElectionWithTieBreaker(chosenTieIds)"
Draw-Arrow $g 940 625 370 625 "#059669" "9. Cong khai phieu, tao Term moi & nap HDQT" $true
$c5.Bmp.Save((Join-Path $outDir "chart_sequence_voting.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $c5.Bmp.Dispose()

# 6. Treasury & Governance Mint + Dismissal Flow
$c6 = New-Canvas 1200 680 "LUONG QUAN TRI TAI CHINH (TREASURY MINT) & BAI NHIEM HDQT"
$g = $c6.G
Draw-RoundBox $g 50 95 520 550 "#F0FDF4" "#16A34A" "" ""
$g.DrawString("LUONG 1: VI QUY TREASURY & TANG VON GOVERNANCE", $hdrF, [System.Drawing.Brushes]::DarkGreen, 90, 105)
Draw-RoundBox $g 90 150 440 70 "#FFFFFF" "#16A34A" "Vi Quy Treasury (100% Initial Supply)" "Giu co phan chua phan phoi" 10
Draw-RoundBox $g 90 265 440 75 "#DCFCE7" "#059669" "allocateShares(to, amt) / reclaimShares()" "Admin phan phoi <= so du Quy / Thu hoi ve Quy" 10
Draw-RoundBox $g 90 385 440 75 "#EFF6FF" "#2563EB" "HDQT De xuat & Vote Tang von" "proposeMint() -> voteMint() [1 ghe = 1 phieu]" 10
Draw-RoundBox $g 90 505 440 85 "#D1FAE5" "#047857" "executeMint() [Dat > 50% so ghe HDQT]" "Duc them co phan vao Treasury" 10
Draw-Arrow $g 310 220 310 265 "#16A34A"
Draw-Arrow $g 310 460 310 505 "#059669"

Draw-RoundBox $g 630 95 520 550 "#FFF1F2" "#E11D48" "" ""
$g.DrawString("LUONG 2: BAI NHIEM HDQT & TU MAT TU CACH", $hdrF, [System.Drawing.Brushes]::DarkRed, 690, 105)
Draw-RoundBox $g 670 150 440 75 "#FFFFFF" "#E11D48" "Chon Nhiệm kỳ & TV HDQT tu Dropdown" "Admin / HDQT -> createDismissalProposal()" 10
Draw-RoundBox $g 670 270 440 75 "#FFE4E6" "#BE123C" "Co dong Bo phieu Bai nhiem" "voteDismissal(proposalId, idx, true/false)" 10
Draw-RoundBox $g 670 390 440 75 "#FECDD3" "#9F1239" "finalizeDismissal() [> 50% dong y]" "Tuoc quyen HDQT ngay lap tuc" 10
Draw-RoundBox $g 670 505 440 85 "#FEF3C7" "#D97706" "Tu dong mat tu cach HDQT" "Khi balance == 0, resignFromBoard() hoac het Term" 10
Draw-Arrow $g 890 225 890 270 "#E11D48"
Draw-Arrow $g 890 345 890 390 "#9F1239"
$c6.Bmp.Save((Join-Path $outDir "chart_treasury_mint.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $c6.Bmp.Dispose()

# 7. Bar Chart of Test Results (25/25 Pass)
$c7 = New-Canvas 1200 600 "BIEU DO THONG KE KET QUA KIEM THU TU DONG (25/25 TEST CASES PASS - 100%)"
$g = $c7.G
$groups = @(
    @("Treasury &`nAllocation", 4, "#059669"),
    @("Term & Poll`nOverlap (MAIN)", 6, "#2563EB"),
    @("AutoCancel &`n24h & SelfReg", 3, "#7C3AED"),
    @("Voting, Secrecy`n& TieBreaker", 3, "#D97706"),
    @("Resign, Dismissal`n& Gov Mint", 4, "#E11D48"),
    @("Foundry & Counter`nUnit Tests", 5, "#0284C7")
)
$baseY = 480
$g.DrawLine((New-Object System.Drawing.Pen([System.Drawing.Color]::Black, 2)), 100, $baseY, 1120, $baseY)
$g.DrawLine((New-Object System.Drawing.Pen([System.Drawing.Color]::Black, 2)), 100, 120, 100, $baseY)
$barW = 100
$gap = 65
$curX = 145
$bFont = New-Object System.Drawing.Font("Segoe UI", 10, [System.Drawing.FontStyle]::Bold)
$nFont = New-Object System.Drawing.Font("Segoe UI", 13, [System.Drawing.FontStyle]::Bold)
$sfC = New-Object System.Drawing.StringFormat
$sfC.Alignment = [System.Drawing.StringAlignment]::Center

foreach ($grp in $groups) {
    $cnt = $grp[1]
    $h = $cnt * 48
    $y = $baseY - $h
    $col = [System.Drawing.ColorTranslator]::FromHtml($grp[2])
    $br = New-Object System.Drawing.SolidBrush($col)
    $g.FillRectangle($br, $curX, $y, $barW, $h)
    $g.DrawString("$cnt/$cnt PASS", $nFont, $br, (RectF ($curX - 15) ($y - 32) ($barW + 30) 28), $sfC)
    $g.DrawString($grp[0], $bFont, [System.Drawing.Brushes]::DarkSlateGray, (RectF ($curX - 25) ($baseY + 12) ($barW + 50) 48), $sfC)
    $curX += ($barW + $gap)
}
$c7.Bmp.Save((Join-Path $outDir "chart_test_results.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $c7.Bmp.Dispose()

Write-Output "Generated 7 PNG charts in $outDir"
