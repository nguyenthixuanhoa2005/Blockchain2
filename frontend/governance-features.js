// ============================================================
// HỆ THỐNG MỞ RỘNG: BÃI NHIỆM HĐQT, NHIỆM KỲ VÀ VÍ QUỸ TREASURY
// ============================================================

window.onElectionTypeChanged = function() {
  const sel = document.getElementById("newElectionType");
  const box = document.getElementById("termConfigBox");
  if (!sel || !box) return;
  box.style.display = sel.value === "0" ? "block" : "none";
};

function _resolveWalletDisplay(addr) {
  if (!addr) return "";
  const list = typeof companyWallets !== "undefined" ? companyWallets : [];
  const found = list.find(w => w.address && w.address.toLowerCase() === addr.toLowerCase());
  const short = `${addr.substring(0, 6)}...${addr.substring(38)}`;
  return found ? `${found.name} (${short})` : short;
}

// ============================================================
// QUẢN TRỊ BÃI NHIỆM HĐQT (DISMISSAL GOVERNANCE - DROPDOWN)
// ============================================================

window.openCreateDismissalModal = async function() {
  let modal = document.getElementById("modalCreateDismissal");
  if (!modal) {
    const div = document.createElement("div");
    div.id = "modalCreateDismissal";
    div.className = "modal-backdrop";
    div.innerHTML = `
      <div class="modal-dialog">
        <div class="modal-header" style="background:#fff1f2; border-bottom:1px solid #fecdd3;">
          <h3 style="margin:0; font-size:17px; font-weight:800; color:#881337;">Tạo Đề Xuất Bãi Nhiệm Thành Viên HĐQT</h3>
          <button type="button" class="modal-close-btn" onclick="document.getElementById('modalCreateDismissal').style.display='none'">&times;</button>
        </div>
        <div class="modal-body">
          <p style="font-size:12.5px; color:#9f1239; margin-bottom:12px;">
            Chọn nhiệm kỳ &amp; cuộc bầu cử, sau đó chọn thành viên HĐQT cần bãi nhiệm từ danh sách (không cần nhập tay địa chỉ ví).
          </p>
          <div class="form-group">
            <label class="form-label" style="font-weight:700;">1. Chọn Nhiệm kỳ / Cuộc bầu cử:</label>
            <select id="dismissalTermSelect" class="form-select" onchange="onDismissalTermChanged()"></select>
          </div>
          <div class="form-group">
            <label class="form-label" style="font-weight:700;">2. Chọn Thành viên HĐQT bị đề xuất bãi nhiệm:</label>
            <select id="dismissalTargetSelect" class="form-select"></select>
          </div>
          <div class="form-group">
            <label class="form-label" style="font-weight:700;">3. Tiêu đề đề xuất:</label>
            <input type="text" id="dismissalTitleInput" class="form-input" placeholder="VD: Bãi nhiệm thành viên vi phạm điều lệ">
          </div>
          <div class="form-group">
            <label class="form-label" style="font-weight:700;">4. Lý do bãi nhiệm:</label>
            <input type="text" id="dismissalReasonInput" class="form-input" placeholder="VD: Bỏ họp 6 tháng liên tiếp, vi phạm điều lệ">
          </div>
          <div class="form-group">
            <label class="form-label" style="font-weight:700;">5. Thời hạn biểu quyết (giờ, tối thiểu 24h):</label>
            <input type="number" id="dismissalDurationInput" class="form-input" value="24" min="24">
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-outline" onclick="document.getElementById('modalCreateDismissal').style.display='none'">Hủy</button>
          <button type="button" class="btn btn-danger" onclick="submitCreateDismissalProposal()" style="font-weight:700;">Gửi Đề Xuất On-Chain</button>
        </div>
      </div>
    `;
    document.body.appendChild(div);
    modal = div;
  }

  // Nạp dropdown Nhiệm kỳ & Thành viên HĐQT đương nhiệm từ Smart Contract
  const termSel = document.getElementById("dismissalTermSelect");
  const targetSel = document.getElementById("dismissalTargetSelect");
  if (termSel && electionContract) {
    try {
      const termCount = Number(await electionContract.termCount());
      const curTermId = Number(await electionContract.currentTermId());
      let optionsHtml = "";
      for (let tid = termCount; tid >= 1; tid--) {
        const t = await electionContract.getTerm(tid);
        const eid = Number(t.electionId ?? t[1]);
        const matchedEl = (typeof allElections !== "undefined" ? allElections : []).find(x => Number(x.id) === eid);
        const title = matchedEl ? matchedEl.title : `Kỳ bầu cử #${eid}`;
        const startStr = new Date(Number(t.startTime ?? t[2]) * 1000).toLocaleDateString("vi-VN");
        const endStr = new Date(Number(t.endTime ?? t[3]) * 1000).toLocaleDateString("vi-VN");
        const activeTag = (tid === curTermId && (t.active ?? t[4])) ? " [Đang hiệu lực]" : "";
        optionsHtml += `<option value="${tid}">Nhiệm kỳ #${tid} (${startStr} - ${endStr}) — ${title}${activeTag}</option>`;
      }
      if (!optionsHtml) {
        optionsHtml = `<option value="">-- Chưa có nhiệm kỳ nào đang hoạt động --</option>`;
      }
      termSel.innerHTML = optionsHtml;
    } catch (e) {
      termSel.innerHTML = `<option value="">-- Lỗi tải nhiệm kỳ --</option>`;
    }
  }
  if (targetSel) {
    await window.onDismissalTermChanged();
  }
  modal.style.display = "flex";
};

window.onDismissalTermChanged = async function() {
  const termSel = document.getElementById("dismissalTermSelect");
  const targetSel = document.getElementById("dismissalTargetSelect");
  if (!targetSel || !electionContract) return;

  const selectedTermId = Number(termSel?.value || 0);
  try {
    const board = await electionContract.getCurrentBoard();
    const matchedMembers = [];
    for (const member of board) {
      try {
        const info = await electionContract.getMemberCurrentTerm(member);
        const mTermId = Number(info.termId ?? info[0]);
        if (!selectedTermId || mTermId === selectedTermId) {
          matchedMembers.push({ address: member, termId: mTermId, isSupp: Boolean(info.isSupplementary ?? info[4]) });
        }
      } catch {
        matchedMembers.push({ address: member, termId: selectedTermId, isSupp: false });
      }
    }

    if (matchedMembers.length === 0) {
      targetSel.innerHTML = `<option value="">-- Không có thành viên HĐQT đương nhiệm nào trong nhiệm kỳ này --</option>`;
    } else {
      targetSel.innerHTML = matchedMembers.map(m =>
        `<option value="${m.address}">${_resolveWalletDisplay(m.address)} — Nhiệm kỳ #${m.termId}${m.isSupp ? " (Bổ sung)" : ""}</option>`
      ).join("");
    }
  } catch (e) {
    targetSel.innerHTML = `<option value="">-- Lỗi tải danh sách HĐQT --</option>`;
  }
};

window.submitCreateDismissalProposal = function() {
  const title = document.getElementById("dismissalTitleInput").value.trim();
  const targetAddr = document.getElementById("dismissalTargetSelect")?.value || "";
  const reason = document.getElementById("dismissalReasonInput").value.trim();
  const hours = Number(document.getElementById("dismissalDurationInput").value || 24);

  if (!title || !targetAddr || !reason) {
    showToast("Vui lòng chọn thành viên HĐQT, nhập tiêu đề và lý do bãi nhiệm!", "warning");
    return;
  }

  const durationSec = Math.max(24, hours) * 3600;
  showToast("Đang gửi giao dịch tạo đề xuất bãi nhiệm...", "primary");
  electionContract.createDismissalProposal(title, [targetAddr], [reason], durationSec)
    .then(tx => tx.wait(1))
    .then(() => {
      showToast("✅ Tạo đề xuất bãi nhiệm thành công trên Blockchain!", "success");
      document.getElementById("modalCreateDismissal").style.display = "none";
      if (typeof loadActiveBoardMembersUI === "function") loadActiveBoardMembersUI();
    })
    .catch(err => {
      console.error(err);
      showToast("Lỗi khi tạo đề xuất: " + (err.reason || err.message), "danger");
    });
};

window.voteDismissalProposalUI = async function(proposalId, targetIndex, support) {
  if (!electionContract) return;
  try {
    showToast(`Đang gửi phiếu ${support ? "ĐỒNG Ý" : "PHẢN ĐỐI"} bãi nhiệm...`, "primary");
    const tx = await electionContract.voteDismissal(proposalId, targetIndex, support);
    await tx.wait(1);
    showToast("✅ Đã ghi nhận phiếu biểu quyết bãi nhiệm!", "success");
    await loadActiveBoardMembersUI();
  } catch (err) {
    showToast("Lỗi bỏ phiếu bãi nhiệm: " + (err.reason || err.message), "danger");
  }
};

window.finalizeDismissalProposalUI = async function(proposalId) {
  if (!electionContract) return;
  try {
    showToast("Đang chốt kết quả bãi nhiệm trên Smart Contract...", "primary");
    const tx = await electionContract.finalizeDismissal(proposalId);
    await tx.wait(1);
    showToast("✅ Đã chốt kết quả bãi nhiệm!", "success");
    await loadActiveBoardMembersUI();
  } catch (err) {
    showToast("Chưa thể chốt bãi nhiệm: " + (err.reason || err.message), "danger");
  }
};

window.loadActiveBoardMembersUI = async function() {
  const container = document.getElementById("activeBoardContainer");
  if (!container || !electionContract) return;

  try {
    const board = await electionContract.getCurrentBoard();
    let html = "";
    if (!board || board.length === 0) {
      html += `<div style="text-align:center; padding:15px; color:var(--text-muted);">Hiện tại chưa có thành viên HĐQT nào đang trong nhiệm kỳ active.</div>`;
    } else {
      html += `<div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(260px, 1fr)); gap:12px;">`;
      for (const member of board) {
        let termInfoStr = "Nhiệm kỳ hiện hành";
        try {
          const info = await electionContract.getMemberCurrentTerm(member);
          termInfoStr = `Nhiệm kỳ #${info[0]} • Bổ sung: ${info[4] ? "Có" : "Không"}`;
        } catch (e) {}

        html += `
          <div style="border:1px solid #cbd5e1; border-radius:8px; padding:12px; background:#fff; box-shadow:0 1px 3px rgba(0,0,0,0.05);">
            <div style="font-weight:700; color:#1e293b; font-size:13px; display:flex; align-items:center; gap:6px;">
              <span>👔 ${_resolveWalletDisplay(member)}</span>
              <span class="badge badge-success" style="font-size:10px; margin-left:auto;">Đương Nhiệm</span>
            </div>
            <div style="font-family:monospace; font-size:11px; color:#3b82f6; margin:6px 0; word-break:break-all;">${member}</div>
            <div style="font-size:11px; color:#64748b;">${termInfoStr}</div>
          </div>
        `;
      }
      html += `</div>`;
    }

    // Hiển thị các Đề xuất Bãi nhiệm HĐQT để Cổ đông vote & thực thi
    const dismissalCount = Number(await electionContract.dismissalProposalCount().catch(() => 0));
    if (dismissalCount > 0) {
      html += `<div style="margin-top:16px; border-top:1px solid #e2e8f0; padding-top:12px;">`;
      html += `<div style="font-weight:700; font-size:13px; color:#9f1239; margin-bottom:8px;">⚖️ Danh Sách Đề Xuất Bãi Nhiệm HĐQT (${dismissalCount})</div>`;
      const nowSec = Math.floor(Date.now() / 1000);
      for (let pid = dismissalCount; pid >= 1; pid--) {
        const p = await electionContract.getDismissalProposal(pid);
        const deadline = Number(p.deadline ?? p[2]);
        const finalized = Boolean(p.finalized ?? p[3]);
        const targetCount = Number(p.targetCount ?? p[4]);
        for (let ti = 0; ti < targetCount; ti++) {
          const t = await electionContract.getDismissalTarget(pid, ti);
          const yesV = Number(t.yesVotes ?? t[2]);
          const noV = Number(t.noVotes ?? t[3]);
          const dismissed = Boolean(t.dismissed ?? t[5]);
          const ended = nowSec > deadline;
          html += `
            <div style="border:1px solid #fecdd3; background:#fff1f2; border-radius:8px; padding:10px 12px; margin-bottom:8px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
              <div>
                <div style="font-weight:700; font-size:13px; color:#881337;">#${pid} — ${p.title ?? p[1]}</div>
                <div style="font-size:12px; color:#475569;">Đối tượng: <strong>${_resolveWalletDisplay(t.member ?? t[0])}</strong> • Lý do: ${t.reason ?? t[1]}</div>
                <div style="font-size:11.5px; color:#64748b; margin-top:2px;">Đồng ý: <strong>${yesV.toLocaleString()}</strong> | Phản đối: <strong>${noV.toLocaleString()}</strong> • Hạn: ${new Date(deadline * 1000).toLocaleString("vi-VN")}</div>
              </div>
              <div style="display:flex; gap:6px; align-items:center;">
                ${finalized
                  ? `<span class="badge ${dismissed ? "badge-danger" : "badge-secondary"}">${dismissed ? "Đã Tước Quyền HĐQT" : "Không Đủ >50%"}</span>`
                  : (ended
                    ? `<button type="button" class="btn btn-danger btn-sm" onclick="finalizeDismissalProposalUI(${pid})">Chốt Bãi Nhiệm</button>`
                    : `<button type="button" class="btn btn-danger btn-sm" onclick="voteDismissalProposalUI(${pid}, ${ti}, true)">Đồng ý bãi nhiệm</button>
                       <button type="button" class="btn btn-outline btn-sm" onclick="voteDismissalProposalUI(${pid}, ${ti}, false)">Phản đối</button>`)
                }
              </div>
            </div>
          `;
        }
      }
      html += `</div>`;
    }

    container.innerHTML = html;
  } catch (err) {
    console.warn("Lỗi đọc HĐQT:", err);
  }
};

// ============================================================
// QUẢN LÝ VÍ QUỸ TREASURY & GOVERNANCE MINT (HĐQT BIỂU QUYẾT)
// ============================================================

window.voteMintProposalUI = async function(proposalId) {
  if (!tokenContract) return;
  try {
    showToast("Đang gửi phiếu đồng ý tăng vốn...", "primary");
    const tx = await tokenContract.voteMint(proposalId);
    await tx.wait(1);
    showToast("✅ Đã bỏ phiếu đồng ý tăng vốn thành công!", "success");
    await loadTreasuryStats();
  } catch (err) {
    showToast("Không thể bỏ phiếu tăng vốn: " + (err.reason || err.message), "danger");
  }
};

window.executeMintProposalUI = async function(proposalId) {
  if (!tokenContract) return;
  try {
    showToast("Đang thực thi đúc cổ phần tăng vốn vào Treasury...", "primary");
    const tx = await tokenContract.executeMint(proposalId);
    await tx.wait(1);
    showToast("✅ Đã đúc cổ phần tăng vốn vào Ví Quỹ (Treasury)!", "success");
    await loadTreasuryStats();
  } catch (err) {
    showToast("Chưa đủ điều kiện thực thi (>50% ghế HĐQT): " + (err.reason || err.message), "danger");
  }
};

window.loadTreasuryStats = async function() {
  if (!tokenContract) return;
  try {
    const treasuryAddr = await tokenContract.treasury();
    const [treasuryBal, totalSup] = await Promise.all([
      tokenContract.balanceOf(treasuryAddr),
      tokenContract.totalSupply()
    ]);

    const circ = totalSup > treasuryBal ? totalSup - treasuryBal : 0n;

    const elTreasury = document.getElementById("treasuryShareBalance");
    const elCirc = document.getElementById("circulatingShareBalance");
    const elTotal = document.getElementById("totalShareSupply");

    if (elTreasury) elTreasury.innerText = Number(treasuryBal).toLocaleString() + " CP";
    if (elCirc) elCirc.innerText = Number(circ).toLocaleString() + " CP";
    if (elTotal) elTotal.innerText = Number(totalSup).toLocaleString() + " CP";

    // Render danh sách Đề xuất Tăng vốn Điều lệ & quyền biểu quyết cho HĐQT đương nhiệm
    const currentAddr = typeof currentAccountInfo !== "undefined" ? currentAccountInfo?.address : null;
    let isBoardMember = false;
    if (currentAddr && typeof electionContract !== "undefined" && electionContract) {
      isBoardMember = await electionContract.isCurrentlyBoardMember(currentAddr).catch(() => false);
    }

    const proposalCount = Number(await tokenContract.proposalCount().catch(() => 0));
    let listBox = document.getElementById("mintProposalsListContainer");
    if (!listBox && elTotal) {
      const parentCard = elTotal.closest(".card") || elTotal.parentElement?.parentElement?.parentElement;
      if (parentCard) {
        listBox = document.createElement("div");
        listBox.id = "mintProposalsListContainer";
        listBox.style.marginTop = "14px";
        parentCard.appendChild(listBox);
      }
    }

    if (listBox) {
      if (proposalCount === 0) {
        listBox.innerHTML = isBoardMember
          ? `<div style="font-size:12px; color:#166534; background:#f0fdf4; border:1px dashed #bbf7d0; border-radius:8px; padding:10px;">👔 Bạn đang là <strong>Thành viên HĐQT</strong>: có thể đề xuất &amp; biểu quyết tăng vốn điều lệ (mỗi ghế 1 phiếu, >50% đồng thuận sẽ đúc vào Treasury).</div>`
          : "";
      } else {
        const board = (typeof electionContract !== "undefined" && electionContract) ? await electionContract.getCurrentBoard().catch(() => []) : [];
        let html = `<div style="font-weight:700; font-size:13px; color:#14532d; margin-bottom:8px;">📈 Đề Xuất Tăng Vốn Điều Lệ (HĐQT Biểu Quyết - Mỗi ghế 1 phiếu)</div>`;
        for (let pid = proposalCount; pid >= 1; pid--) {
          const p = await tokenContract.getProposal(pid);
          const amt = Number(p.amount ?? p[1]);
          const reason = p.reason ?? p[2];
          const yesV = Number(p.yesVotes ?? p[5]);
          const executed = Boolean(p.executed ?? p[6]);
          const cancelled = Boolean(p.cancelled ?? p[7]);
          const hasVoted = currentAddr ? await tokenContract.hasVotedProposal(pid, currentAddr).catch(() => false) : false;
          const canExecute = !executed && !cancelled && board.length > 0 && yesV * 2 > board.length;

          html += `
            <div style="border:1px solid #bbf7d0; background:#f0fdf4; border-radius:8px; padding:10px 12px; margin-bottom:8px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
              <div>
                <div style="font-weight:700; font-size:13px; color:#14532d;">Đề xuất #${pid}: +${amt.toLocaleString()} CP vào Treasury</div>
                <div style="font-size:12px; color:#166534;">Lý do: ${reason} • Đồng thuận: <strong>${yesV}/${board.length || "?"} ghế HĐQT</strong></div>
              </div>
              <div style="display:flex; gap:6px; align-items:center;">
                ${executed
                  ? `<span class="badge badge-success">Đã Đúc Vào Treasury</span>`
                  : (cancelled
                    ? `<span class="badge badge-danger">Đã Hủy</span>`
                    : `${isBoardMember && !hasVoted ? `<button type="button" class="btn btn-primary btn-sm" onclick="voteMintProposalUI(${pid})">👍 HĐQT Đồng Ý</button>` : (hasVoted ? `<span class="badge badge-info">Đã bỏ phiếu</span>` : "")}
                       ${canExecute ? `<button type="button" class="btn btn-success btn-sm" onclick="executeMintProposalUI(${pid})">⚡ Thực Thi Đúc CP</button>` : ""}`)
                }
              </div>
            </div>
          `;
        }
        listBox.innerHTML = html;
      }
    }
  } catch (e) {
    console.warn("Lỗi load Treasury stats:", e);
  }
};

window.openProposeMintModal = function() {
  let modal = document.getElementById("modalProposeMint");
  if (!modal) {
    const div = document.createElement("div");
    div.id = "modalProposeMint";
    div.className = "modal-backdrop";
    div.innerHTML = `
      <div class="modal-dialog">
        <div class="modal-header" style="background:#f0fdf4; border-bottom:1px solid #bbf7d0;">
          <h3 style="margin:0; font-size:17px; font-weight:800; color:#14532d;">HĐQT Đề Xuất Tăng Vốn Điều Lệ</h3>
          <button type="button" class="modal-close-btn" onclick="document.getElementById('modalProposeMint').style.display='none'">&times;</button>
        </div>
        <div class="modal-body">
          <p style="font-size:12.5px; color:#166534; margin-bottom:12px;">
            Số cổ phần phát hành thêm sẽ được đúc trực tiếp vào Ví Quỹ (Treasury). Đề xuất cần >50% số ghế HĐQT biểu quyết tán thành để thực thi.
          </p>
          <div class="form-group">
            <label class="form-label" style="font-weight:700;">Số cổ phần đúc thêm (CP):</label>
            <input type="number" id="mintAmountInput" class="form-input" placeholder="VD: 500000" min="1">
          </div>
          <div class="form-group">
            <label class="form-label" style="font-weight:700;">Lý do phát hành thêm:</label>
            <input type="text" id="mintReasonInput" class="form-input" placeholder="VD: Tăng vốn mở rộng quy mô kinh doanh">
          </div>
          <div class="form-group">
            <label class="form-label" style="font-weight:700;">Thời hạn HĐQT bỏ phiếu (ngày):</label>
            <input type="number" id="mintDurationInput" class="form-input" value="3" min="1">
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-outline" onclick="document.getElementById('modalProposeMint').style.display='none'">Hủy</button>
          <button type="button" class="btn btn-success" onclick="submitProposeMint()" style="font-weight:700;">Gửi Đề Xuất Lên HĐQT</button>
        </div>
      </div>
    `;
    document.body.appendChild(div);
    modal = div;
  }
  modal.style.display = "flex";
};

window.submitProposeMint = function() {
  const amount = Number(document.getElementById("mintAmountInput").value || 0);
  const reason = document.getElementById("mintReasonInput").value.trim();
  const days = Number(document.getElementById("mintDurationInput").value || 1);

  if (!amount || amount <= 0 || !reason) {
    showToast("Vui lòng nhập số cổ phần hợp lệ và lý do tăng vốn!", "warning");
    return;
  }

  const durationSec = days * 86400;

  showToast("Đang gửi đề xuất tăng vốn lên Smart Contract...", "primary");
  tokenContract.proposeMint(BigInt(amount), reason, durationSec)
    .then(tx => tx.wait(1))
    .then(() => {
      showToast("✅ Gửi đề xuất tăng vốn thành công!", "success");
      document.getElementById("modalProposeMint").style.display = "none";
      if (typeof loadTreasuryStats === "function") loadTreasuryStats();
    })
    .catch(err => {
      console.error(err);
      showToast("Lỗi đề xuất tăng vốn: " + (err.reason || err.message), "danger");
    });
};

// Tự động kích hoạt nạp dữ liệu mở rộng khi chuyển tab
document.addEventListener("DOMContentLoaded", () => {
  setTimeout(() => {
    if (typeof loadActiveBoardMembersUI === "function") loadActiveBoardMembersUI();
    if (typeof loadTreasuryStats === "function") loadTreasuryStats();
  }, 1500);
});
