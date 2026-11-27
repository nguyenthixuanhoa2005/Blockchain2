// ============================================================
// Hệ Thống Bỏ Phiếu Bầu HĐQT — Frontend Logic (v4.0 Sepolia)
// Phân quyền chuẩn xác theo màn hình đăng nhập ví
// Role-aware Screen UI: Login -> Admin / Cổ Đông / Khách
// Tích hợp MetaMask Web3 & Quản lý Danh bạ Ví Nội Bộ Công Ty
// ============================================================

const SEPOLIA_CHAIN_ID_HEX = "0xaa36a7";
const SEPOLIA_CHAIN_ID_DEC = 11155111;
const SUPER_ADMIN_ADDRESS = (window.APP_CONFIG && (window.APP_CONFIG.superAdmin || window.APP_CONFIG.adminAddress)) || "0xeD9D3BE4A094B9cb82f864f793F4F96098323F66";
const SEPOLIA_EXPLORER_URL = (window.APP_CONFIG && window.APP_CONFIG.sepolia && window.APP_CONFIG.sepolia.explorerUrl) || "https://sepolia.etherscan.io";

let provider, currentSigner, currentAccountInfo;
let tokenContract, electionContract;
let companyWallets = [];
let companyWalletsFiltered = [];

// State
let currentElectionId = null;      // election admin đang quản lý
let voterCurrentElectionId = null; // election voter đang chọn để bầu
let allElections = [];             // cache tất cả elections [{id, title, seats, status, ...}]
let candidates = [];               // ứng viên của election đang xem
let isPaused = false;              // trạng thái pause toàn hệ thống
let currentAdminFilter = "all";    // bộ lọc danh sách bầu cử của admin: all | upcoming | active | closed

let toastTimeout = null;
let countdownTimers = {};          // { [countdownId]: intervalId }

function clearAllCountdowns() {
  Object.values(countdownTimers).forEach(timer => clearInterval(timer));
  countdownTimers = {};
}

const STATUS_CONTRACT = { NONE: 0, REGISTRATION: 1, VOTING: 2, CLOSED: 3, CANCELLED: 4 };

// ============================================================
// MẠNG BLOCKCHAIN & CHUYỂN MẠNG SEPOLIA (1-CLICK SWITCH CHAIN)
// ============================================================

async function switchToSepolia() {
  if (!window.ethereum) {
    showToast("Trình duyệt của bạn chưa cài đặt tiện ích ví MetaMask!", "danger");
    return false;
  }
  showLoadingOverlay("Đang yêu cầu ví chuyển sang mạng Ethereum Sepolia Testnet...");
  try {
    await window.ethereum.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: SEPOLIA_CHAIN_ID_HEX }]
    });
    hideLoadingOverlay();
    showToast("Đã chuyển sang mạng Sepolia thành công!", "success");
    await checkCurrentNetwork();
    return true;
  } catch (switchError) {
    // Mã lỗi 4902: Chain chưa được nạp vào MetaMask
    if (
      switchError.code === 4902 ||
      switchError.data?.originalError?.code === 4902 ||
      (switchError.message && switchError.message.includes("wallet_addEthereumChain"))
    ) {
      try {
        await window.ethereum.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId: SEPOLIA_CHAIN_ID_HEX,
              chainName: "Sepolia Test Network",
              nativeCurrency: {
                name: "Sepolia ETH",
                symbol: "ETH",
                decimals: 18
              },
              rpcUrls: [
                "https://ethereum-sepolia-rpc.publicnode.com",
                "https://rpc.sepolia.org",
                "https://sepolia.gateway.tenderly.co"
              ],
              blockExplorerUrls: ["https://sepolia.etherscan.io/"]
            }
          ]
        });
        hideLoadingOverlay();
        showToast("Đã thêm và chuyển sang mạng Sepolia thành công!", "success");
        await checkCurrentNetwork();
        return true;
      } catch (addError) {
        hideLoadingOverlay();
        console.error("Lỗi thêm mạng Sepolia:", addError);
        showToast("Thêm mạng Sepolia thất bại: " + parseErrorMessage(addError), "danger");
        return false;
      }
    } else {
      hideLoadingOverlay();
      console.error("Lỗi chuyển mạng Sepolia:", switchError);
      showToast("Chuyển mạng thất bại: " + parseErrorMessage(switchError), "danger");
      return false;
    }
  }
}

async function checkCurrentNetwork() {
  if (!window.ethereum) return null;
  try {
    const chainId = await window.ethereum.request({ method: "eth_chainId" });
    const isSepolia = (chainId.toLowerCase() === SEPOLIA_CHAIN_ID_HEX.toLowerCase() || parseInt(chainId, 16) === SEPOLIA_CHAIN_ID_DEC);

    // Cập nhật các phần tử hiển thị trạng thái mạng trên UI
    const loginAlert = document.getElementById("loginNetworkAlert");
    const loginBadge = document.getElementById("loginSepoliaBadge");
    const headerBadge = document.getElementById("headerNetworkBadge");
    const headerDot = document.getElementById("headerNetworkDot");
    const headerText = document.getElementById("headerNetworkText");
    const appAlert = document.getElementById("networkAlertBanner");
    const alertMsg = document.getElementById("networkAlertMessage");

    if (isSepolia) {
      if (loginAlert) loginAlert.style.display = "none";
      if (loginBadge) {
        loginBadge.className = "network-status-badge sepolia";
        loginBadge.innerHTML = `<span style="width:8px; height:8px; border-radius:50%; background:#10b981; display:inline-block;"></span> Sepolia 11155111`;
      }
      if (headerBadge) headerBadge.className = "network-status-badge sepolia";
      if (headerDot) headerDot.style.background = "#10b981";
      if (headerText) headerText.textContent = "Sepolia Testnet";
      if (appAlert) appAlert.style.display = "none";
    } else {
      const decId = parseInt(chainId, 16) || 0;
      if (loginAlert) {
        loginAlert.style.display = "flex";
        const desc = document.getElementById("loginNetworkAlertDesc");
        if (desc) desc.textContent = `Hiện tại ví đang ở Chain ID: ${decId} (${chainId}). Vui lòng chuyển sang Sepolia (11155111).`;
      }
      if (loginBadge) {
        loginBadge.className = "network-status-badge wrong-network";
        loginBadge.innerHTML = `<span style="width:8px; height:8px; border-radius:50%; background:#ef4444; display:inline-block;"></span> Sai mạng (${decId})`;
      }
      if (headerBadge) headerBadge.className = "network-status-badge wrong-network";
      if (headerDot) headerDot.style.background = "#ef4444";
      if (headerText) headerText.textContent = `Sai mạng (${decId}) - Bấm chuyển`;
      if (appAlert) {
        appAlert.style.display = "flex";
        if (alertMsg) alertMsg.innerHTML = `Hiện tại bạn đang ở Chain ID: <strong>${decId} (${chainId})</strong>. Vui lòng chuyển sang <strong>Ethereum Sepolia (Chain ID: 11155111 / 0xaa36a7)</strong> để giao dịch Smart Contract chính xác.`;
      }
    }
    return { isSepolia, chainId };
  } catch (err) {
    console.warn("Lỗi kiểm tra mạng Ethereum:", err);
    return null;
  }
}

// ============================================================
// INIT - Khởi tạo ban đầu hiển thị màn hình Đăng Nhập
// ============================================================
window.addEventListener("DOMContentLoaded", async () => {
  if (!window.APP_CONFIG) {
    showToast("Không tìm thấy cấu hình contract trong config.js!", "danger");
    return;
  }

  // Khởi tạo ngày mặc định cho form tạo bầu cử (bắt đầu sau 30 phút, kết thúc sau 24h30)
  const now = new Date();
  const startDefault = new Date(now.getTime() + 1800000); // +30 phút
  const endDefault   = new Date(now.getTime() + 1800000 + 24 * 3600000); // +24 tiếng bỏ phiếu
  const toLocal = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const startEl = document.getElementById("newElectionStart");
  const endEl   = document.getElementById("newElectionEnd");
  if (startEl) {
    startEl.value = toLocal(startDefault);
    startEl.min = toLocal(now); // Chặn chọn ngày quá khứ trên lịch trình duyệt
  }
  if (endEl)   endEl.value   = toLocal(endDefault);

  // Khởi tạo các bộ lắng nghe sự kiện toàn cục từ MetaMask (đổi tài khoản, đổi mạng)
  if (window.ethereum) {
    setupGlobalMetaMaskListeners();
    checkCurrentNetwork();
  }

  // Nạp danh bạ ví công ty sẵn sàng
  fetchCompanyWallets();

  // Khởi tạo Sidebars bảng điều khiển (Admin & Voter)
  initAdminSidebar();
  initVoterSidebar();
  initTableViewModes();

  // Khởi tạo lắng nghe xác thực ứng viên hợp lệ theo thời gian thực
  const cNameInp = document.getElementById("candidateNameInput");
  const cWalletInp = document.getElementById("candidateWalletInput");
  if (cNameInp) {
    cNameInp.addEventListener("input", () => {
      checkCandidateValidity(cNameInp.value, cWalletInp ? cWalletInp.value : "");
    });
  }
  if (cWalletInp) {
    cWalletInp.addEventListener("input", () => {
      checkCandidateValidity(cNameInp ? cNameInp.value : "", cWalletInp.value);
    });
  }

  // Mặc định hiển thị Màn hình Đăng Nhập
  showLoginScreen();
});

function showLoginScreen() {
  clearAllCountdowns();
  document.getElementById("screenLogin").style.display = "flex";
  document.getElementById("screenApp").style.display = "none";
}

function showAppScreen() {
  document.getElementById("screenLogin").style.display = "none";
  document.getElementById("screenApp").style.display = "block";
}

// ============================================================
// CÁC HÀM XÁC THỰC & ĐĂNG NHẬP (METAMASK / WEB3 LOGIN)
// ============================================================

// Thiết lập bộ lắng nghe sự kiện toàn cục từ MetaMask (đổi tài khoản, đổi mạng)
function setupGlobalMetaMaskListeners() {
  if (!window.ethereum || window._metaMaskListenersRegistered) return;
  window._metaMaskListenersRegistered = true;

  // Khi người dùng bấm đổi tài khoản trong tiện ích MetaMask
  window.ethereum.on("accountsChanged", async (newAccounts) => {
    console.log("[MetaMask] Phát hiện thay đổi tài khoản:", newAccounts);
    if (newAccounts && newAccounts.length > 0) {
      const newAddr = newAccounts[0];
      const isSuper = (newAddr.toLowerCase() === SUPER_ADMIN_ADDRESS.toLowerCase());

      // Đóng modal từ chối truy cập nếu trước đó đang hiển thị
      const deniedModal = document.getElementById("modalAccessDenied");
      if (deniedModal) deniedModal.style.display = "none";

      showToast(`MetaMask đã chuyển sang ví: ${newAddr.substring(0, 6)}...${newAddr.substring(38)}`, "primary");
      provider = new ethers.BrowserProvider(window.ethereum);
      try {
        currentSigner = await provider.getSigner(newAddr);
      } catch (e) {
        currentSigner = await provider.getSigner();
      }
      currentAccountInfo = {
        name: isSuper ? "Chủ tịch HĐQT / Quản trị viên tối cao" : `MetaMask (${newAddr.substring(0, 6)}...${newAddr.substring(38)})`,
        address: newAddr,
        isGuest: false,
        isSuperAdmin: isSuper,
        isMetaMask: true
      };
      await initContractsAndRole();
    } else {
      // Người dùng ngắt toàn bộ kết nối trên MetaMask
      logout();
    }
  });

  // Khi người dùng chuyển đổi mạng (Network/Chain)
  window.ethereum.on("chainChanged", async () => {
    await checkCurrentNetwork();
    if (currentAccountInfo && !currentAccountInfo.isGuest) {
      provider = new ethers.BrowserProvider(window.ethereum);
      try {
        currentSigner = await provider.getSigner(currentAccountInfo.address);
      } catch (e) {
        currentSigner = await provider.getSigner();
      }
      await initContractsAndRole();
    }
  });
}

// 1. Đăng nhập bằng nút MetaMask
// forceSelect = true: Mở bảng chọn tài khoản của MetaMask (EIP-2255) để đổi ví khác
async function loginWithMetaMask(forceSelect = false) {
  if (!window.ethereum) {
    showToast("Trình duyệt của bạn chưa cài đặt tiện ích ví MetaMask! Vui lòng cài đặt tại https://metamask.io", "danger");
    return;
  }
  showLoadingOverlay(forceSelect ? "Đang mở bảng chọn tài khoản trên tiện ích MetaMask..." : "Đang kết nối tới ví MetaMask của bạn...");
  try {
    let accounts = [];

    // Nếu người dùng chọn đổi ví HOẶC vừa đăng xuất, gọi wallet_requestPermissions để MetaMask popup danh sách ví
    const shouldForceSelect = forceSelect || window._forceSelectAccount;
    window._forceSelectAccount = false;
    if (shouldForceSelect) {
      try {
        const permissions = await window.ethereum.request({
          method: "wallet_requestPermissions",
          params: [{ eth_accounts: {} }]
        });
        const accountsPerm = permissions.find((p) => p.parentCapability === "eth_accounts");
        if (accountsPerm && accountsPerm.caveats) {
          const caveat = accountsPerm.caveats.find((c) => c.type === "filterResponse" || c.type === "exposedAccounts");
          if (caveat && caveat.value) {
            accounts = Array.isArray(caveat.value) ? caveat.value : [caveat.value];
          }
        }
      } catch (permErr) {
        if (permErr.code === 4001) {
          hideLoadingOverlay();
          showToast("Bạn đã đóng cửa sổ chọn tài khoản ví.", "warning");
          return;
        }
        console.warn("Lưu ý khi yêu cầu chọn quyền ví:", permErr.message);
      }
    }

    // Nếu chưa có accounts từ popup permissions, lấy từ eth_requestAccounts
    if (!accounts || accounts.length === 0) {
      accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
    }

    if (!accounts || accounts.length === 0) {
      throw new Error("Không có tài khoản ví nào được chọn kết nối!");
    }

    // Tự động kiểm tra mạng Sepolia
    const netInfo = await checkCurrentNetwork();
    if (netInfo && !netInfo.isSepolia) {
      showToast("Đang ở mạng khác. Hệ thống đang yêu cầu chuyển sang Ethereum Sepolia...", "warning");
      const switched = await switchToSepolia();
      if (!switched) {
        showToast("Lưu ý: Bạn chưa chuyển sang Sepolia! Dữ liệu contract có thể không tải được.", "warning");
      }
    }

    provider = new ethers.BrowserProvider(window.ethereum);
    const chosenAccount = (accounts && accounts.length > 0) ? accounts[0] : undefined;
    try {
      currentSigner = await provider.getSigner(chosenAccount);
    } catch (e) {
      currentSigner = await provider.getSigner();
    }
    const addr = await currentSigner.getAddress();

    const isSuperAdmin = (addr.toLowerCase() === SUPER_ADMIN_ADDRESS.toLowerCase());
    currentAccountInfo = {
      name: isSuperAdmin ? "Chủ tịch HĐQT / Quản trị viên tối cao" : `MetaMask (${addr.substring(0, 6)}...${addr.substring(38)})`,
      address: addr,
      isGuest: false,
      isSuperAdmin: isSuperAdmin,
      isMetaMask: true
    };

    // Đảm bảo các listener đã được đăng ký
    setupGlobalMetaMaskListeners();

    await initContractsAndRole();
  } catch (err) {
    console.error("Lỗi đăng nhập MetaMask:", err);
    showToast("Đăng nhập MetaMask thất bại: " + parseErrorMessage(err), "danger");
    hideLoadingOverlay();
  }
}

// 2. Đăng nhập qua các nút ví Demo (Admin, Alice, Bob, Carol)
async function loginWithAccount(accIdx) {
  showLoadingOverlay("Đang đăng nhập ví và xác thực phân quyền...");
  try {
    const acc = window.APP_CONFIG.accounts[accIdx];
    if (!acc) throw new Error("Tài khoản demo không tồn tại trong cấu hình!");

    provider = new ethers.JsonRpcProvider(window.APP_CONFIG.rpcUrl);
    if (acc.privateKey) {
      currentSigner = new ethers.Wallet(acc.privateKey, provider);
    } else {
      // Nếu là ví Genesis Sepolia mà không có privateKey local, dùng provider ngẫu nhiên để mô phỏng
      const dummy = ethers.Wallet.createRandom().connect(provider);
      currentSigner = dummy;
    }
    const isSuper = (acc.address && acc.address.toLowerCase() === SUPER_ADMIN_ADDRESS.toLowerCase());
    currentAccountInfo = { ...acc, isGuest: false, isSuperAdmin: isSuper };

    await initContractsAndRole();
  } catch (err) {
    console.error("Lỗi đăng nhập ví demo:", err);
    showToast("Đăng nhập thất bại: " + parseErrorMessage(err), "danger");
    hideLoadingOverlay();
  }
}

// 3. Xử lý modal Từ Chối Truy Cập (Ví Ngoài Công Ty)
function showAccessDeniedModal(walletAddress) {
  const modal = document.getElementById("modalAccessDenied");
  const addrEl = document.getElementById("deniedWalletAddress");
  if (addrEl) addrEl.textContent = walletAddress || "0x...";
  if (modal) modal.style.display = "flex";
}

function closeAccessDeniedModal() {
  const modal = document.getElementById("modalAccessDenied");
  if (modal) modal.style.display = "none";
  logout();
}

// Chế độ khách đã bị vô hiệu hóa trong hệ thống nội bộ công ty
async function loginAsGuest() {
  showToast("Hệ thống chỉ dành cho thành viên nội bộ công ty có trong danh bạ ví!", "warning");
}

// 4. Đăng xuất (Logout)
function logout(showNotice = true) {
  clearAllCountdowns();
  if (electionContract) {
    try { electionContract.removeAllListeners(); } catch (e) {}
  }
  if (tokenContract) {
    try { tokenContract.removeAllListeners(); } catch (e) {}
  }
  currentSigner = null;
  currentAccountInfo = null;
  currentElectionId = null;
  voterCurrentElectionId = null;
  provider = null;
  tokenContract = null;
  electionContract = null;
  window._forceSelectAccount = true;
  const deniedModal = document.getElementById("modalAccessDenied");
  if (deniedModal) deniedModal.style.display = "none";
  showLoginScreen();
  if (showNotice) {
    showToast("Đã đăng xuất khỏi tài khoản.", "primary");
  }
}

// ============================================================
// KHỞI TẠO HỢP ĐỒNG & PHÂN QUYỀN MÀN HÌNH (ROLE DETECTION)
// ============================================================
async function initContractsAndRole() {
  try {
    // Dọn dẹp triệt để các bộ lắng nghe sự kiện của hợp đồng cũ trước khi tạo instance mới
    if (electionContract) {
      try { electionContract.removeAllListeners(); } catch (e) {}
    }
    if (tokenContract) {
      try { tokenContract.removeAllListeners(); } catch (e) {}
    }

    tokenContract = new ethers.Contract(
      window.APP_CONFIG.tokenAddress,
      window.APP_CONFIG.tokenAbi,
      currentSigner
    );
    electionContract = new ethers.Contract(
      window.APP_CONFIG.electionAddress,
      window.APP_CONFIG.electionAbi,
      currentSigner
    );

    setupEventListeners();

    // 1. Luôn đồng bộ danh bạ ví công ty mới nhất từ Backend/LocalStorage
    await fetchCompanyWallets();

    // 2. Xác thực tài khoản với danh bạ ví nội bộ công ty
    const address = currentAccountInfo.address;
    const isSuperAdmin = (address && address.toLowerCase() === SUPER_ADMIN_ADDRESS.toLowerCase());
    const companyEntry = companyWallets.find(
      (w) => w.address && w.address.toLowerCase() === address.toLowerCase()
    );

    // Đóng modal Từ Chối Truy Cập nếu trước đó mở
    const deniedModal = document.getElementById("modalAccessDenied");
    if (deniedModal) deniedModal.style.display = "none";

    let balance = 0n;

    if (!currentAccountInfo.isGuest) {
      const [balCheck, pausedCheck] = await Promise.all([
        tokenContract.balanceOf(address).catch(() => 0n),
        electionContract.paused().catch(() => false)
      ]);
      balance = balCheck;
      isPaused = pausedCheck;
    } else {
      isPaused = await electionContract.paused().catch(() => false);
    }

    const balNum = Number(balance);

    // 4. XÁC ĐỊNH VAI TRÒ NỘI BỘ (HỆ THỐNG CHỈ CÓ 1 ADMIN DUY NHẤT):
    // - Chỉ có 1 Admin duy nhất: SUPER_ADMIN_ADDRESS
    // - Các ví còn lại: Cổ đông hoặc Ứng viên HĐQT
    const isCandidateFlag = Boolean(companyEntry?.isCandidate || companyEntry?.role === "candidate" || companyEntry?.role === "voter_candidate");

    let resolvedRole = "voter";
    if (isSuperAdmin) {
      resolvedRole = "admin";
    } else if (isCandidateFlag) {
      if (balNum > 0 || companyEntry?.role === "voter_candidate" || companyEntry?.role === "voter") {
        resolvedRole = "voter_candidate"; // 2 VAI TRÒ: VỪA LÀ CỔ ĐÔNG, VỪA LÀ ỨNG VIÊN
      } else {
        resolvedRole = "candidate"; // ỨNG VIÊN HĐQT
      }
    } else {
      resolvedRole = "voter";
    }

    if (isSuperAdmin) {
      currentAccountInfo.name = companyEntry?.name || "Quản trị viên (Admin)";
    } else if (companyEntry && companyEntry.name) {
      currentAccountInfo.name = companyEntry.name;
    } else {
      currentAccountInfo.name = `Cổ đông (${address.substring(0, 6)}...${address.substring(38)})`;
    }

    currentAccountInfo.resolvedRole = resolvedRole;
    currentAccountInfo.isSuperAdmin = isSuperAdmin;
    currentAccountInfo.balance = balNum;

    // Chuyển sang màn hình ứng dụng và hiển thị view tương ứng
    showAppScreen();
    renderRoleScreen(resolvedRole, balNum);

    // Tải dữ liệu toàn bộ cuộc bầu cử & danh bạ ví nội bộ
    await fetchAnnouncements();
    await loadAllElections();
    await updateAccountCard();
    fetchCompanyWallets();

    if (resolvedRole === "voter" || resolvedRole === "voter_candidate" || resolvedRole === "candidate") {
      loadVoteHistory();
    }

    addLog(`Đăng nhập thành công: ${currentAccountInfo.name} (${currentAccountInfo.address})`);
    showToast(`Chào mừng ${currentAccountInfo.name}! Bạn đang ở màn hình: ${getRoleNameVi(resolvedRole)}`, "success");
  } catch (err) {
    console.error("Lỗi khởi tạo hợp đồng/quyền:", err);
    showToast("Lỗi kiểm tra quyền: " + parseErrorMessage(err), "danger");
  } finally {
    hideLoadingOverlay();
  }
}

function getRoleNameVi(role) {
  if (role === "admin") return "Quản Trị Viên (Admin)";
  if (role === "voter_candidate") return "Cổ Đông & Ứng Viên HĐQT (2 vai trò)";
  if (role === "candidate") return "Ứng Viên HĐQT (Candidate)";
  return "Cổ Đông Biểu Quyết (Voter)";
}

// ============================================================
// HIỂN THỊ MÀN HÌNH THEO VAI TRÒ (RENDER ROLE SCREEN)
// ============================================================
function renderRoleScreen(role, balance) {
  clearAllCountdowns();
  // Ẩn tất cả các màn hình vai trò
  document.querySelectorAll(".role-screen").forEach((el) => el.classList.remove("active"));

  const pill = document.getElementById("rolePill");
  const headerAddr = document.getElementById("headerWalletAddress");
  if (headerAddr) {
    headerAddr.textContent = `${currentAccountInfo.address.substring(0, 8)}...${currentAccountInfo.address.substring(36)}`;
  }

  const maxVotesBox = document.getElementById("maxVotesStatBox");
  const shareTokenBox = document.getElementById("shareTokenStatBox");
  const statsCard = document.getElementById("globalStatsCard");

  // Di chuyển thẻ thông tin ví & cổ phần (globalStatsCard) vào trong Main Content của từng màn hình tương ứng
  // Đảm bảo Sidebar luôn đứng sát mép trái từ trên đỉnh xuống, không bị card đẩy xuống dưới
  const attachStatsCardToMain = (mainId) => {
    if (!statsCard) return;
    if (mainId === "voterMainContent") {
      const anchor = document.getElementById("voterOverviewStatsAnchor");
      if (anchor) {
        anchor.appendChild(statsCard);
        return;
      }
    }
    const targetMain = document.getElementById(mainId);
    if (!targetMain) return;
    const topbar = targetMain.querySelector(".admin-main-topbar");
    if (topbar) {
      topbar.insertAdjacentElement("afterend", statsCard);
    } else {
      targetMain.prepend(statsCard);
    }
  };

  if (role === "admin") {
    document.getElementById("screenAdmin").classList.add("active");
    attachStatsCardToMain("adminMainContent");
    if (maxVotesBox) maxVotesBox.style.display = "none";
    if (shareTokenBox) shareTokenBox.style.display = "none";
    pill.className = "role-pill admin";
    pill.textContent = "Quản trị viên";
    setText("currentRole", "Vai trò: Quản Trị Viên (Admin)");
    const rEl = document.getElementById("currentRole");
    if (rEl) rEl.title = "Toàn quyền kiểm soát và điều hành hệ thống bầu cử công ty (1 Admin duy nhất)";
    renderCandidateDashboardSection();
  } else if (role === "voter_candidate") {
    // 2 VAI TRÒ: VỪA LÀ CỔ ĐÔNG, VỪA LÀ ỨNG VIÊN
    document.getElementById("screenVoter").classList.add("active");
    attachStatsCardToMain("voterMainContent");
    if (maxVotesBox) maxVotesBox.style.display = "";
    if (shareTokenBox) shareTokenBox.style.display = "";
    pill.className = "role-pill voter-candidate";
    pill.textContent = `🎯 Cổ đông & Ứng viên — ${balance} CP`;
    setText("currentRole", `Vai trò: Cổ Đông & Ứng Viên (${balance} CP)`);
    const rEl = document.getElementById("currentRole");
    if (rEl) rEl.title = `Cổ Đông & Ứng Viên HĐQT (${balance} cổ phần): vừa bỏ phiếu biểu quyết, vừa được Admin duyệt tham gia ứng cử`;
    renderCandidateDashboardSection();
    const firstTabBtn = document.querySelector("#voterSidebarTabs button[onclick*='voterOverviewTab']");
    if (firstTabBtn) switchTab('voterOverviewTab', firstTabBtn);
  } else if (role === "candidate") {
    // ỨNG VIÊN HĐQT (CHƯA CÓ CỔ PHẦN BIỂU QUYẾT)
    document.getElementById("screenVoter").classList.add("active");
    attachStatsCardToMain("voterMainContent");
    if (maxVotesBox) maxVotesBox.style.display = "none";
    if (shareTokenBox) shareTokenBox.style.display = "";
    pill.className = "role-pill candidate";
    pill.textContent = `🎯 Ứng viên HĐQT`;
    setText("currentRole", `Vai trò: Ứng Viên HĐQT`);
    const rEl = document.getElementById("currentRole");
    if (rEl) rEl.title = `Ứng Viên HĐQT — Được Ban Quản Trị phê duyệt tham gia ứng cử (Chưa nắm giữ cổ phần có quyền biểu quyết)`;
    renderCandidateDashboardSection();
    const firstTabBtn = document.querySelector("#voterSidebarTabs button[onclick*='voterOverviewTab']");
    if (firstTabBtn) switchTab('voterOverviewTab', firstTabBtn);
  } else if (role === "voter") {
    document.getElementById("screenVoter").classList.add("active");
    attachStatsCardToMain("voterMainContent");
    if (maxVotesBox) maxVotesBox.style.display = "";
    if (shareTokenBox) shareTokenBox.style.display = "";
    pill.className = "role-pill voter";
    pill.textContent = `Cổ đông — ${balance} CP`;
    setText("currentRole", `Vai trò: Cổ Đông Biểu Quyết (${balance} CP)`);
    const rEl = document.getElementById("currentRole");
    if (rEl) rEl.title = `Cổ Đông (${balance} cổ phần) — Được cấp phiếu bầu và có quyền bỏ phiếu biểu quyết`;
    renderCandidateDashboardSection();
    const firstTabBtn = document.querySelector("#voterSidebarTabs button[onclick*='voterOverviewTab']");
    if (firstTabBtn) switchTab('voterOverviewTab', firstTabBtn);
  } else {
    // Ban kiểm soát / Kiểm toán viên (Auditor)
    document.getElementById("screenGuest").classList.add("active");
    if (statsCard) statsCard.style.display = "none";
    if (maxVotesBox) maxVotesBox.style.display = "none";
    if (shareTokenBox) shareTokenBox.style.display = "";
    pill.className = "role-pill auditor";
    pill.textContent = "Ban kiểm soát";
    setText("currentRole", "Vai trò: Ban Kiểm Soát");
    const rEl = document.getElementById("currentRole");
    if (rEl) rEl.title = "Ban Kiểm Soát — Giám sát độc lập tính minh bạch của các cuộc bầu cử và danh bạ ví công ty";
    renderCandidateDashboardSection();
  }
}

// ============================================================
// HELPER 4 TRẠNG THÁI VÒNG ĐỜI BẦU CỬ (LIFECYCLE PHASES)
// 1. Sắp diễn ra | 2. Đang diễn ra | 3. Tạm dừng | 4. Đã kết thúc
// ============================================================
function getElectionPhase(election, paused) {
  const status = typeof election === "object" ? election.status : election;
  const now = Math.floor(Date.now() / 1000);
  const eid = typeof election === "object" ? election.id : null;
  const isPostponed = eid ? localStorage.getItem(`postponed_election_${eid}`) === "true" : false;
  const isElectionPaused = eid ? localStorage.getItem(`paused_election_${eid}`) === "true" : false;

  // 0. Nếu kỳ bị Hủy bỏ trên Smart Contract (Cancelled hoặc quá giờ mở mà thiếu ứng viên) hoặc hủy qua thông báo
  const cancelAnnouncements = getCachedAnnouncements();
  const cancelItem = eid ? cancelAnnouncements.find(a => Number(a.electionId) === Number(eid)) : null;
  const isCancelledByStorage = eid ? localStorage.getItem(`cancelled_election_${eid}`) === "true" : false;
  const isAutoCancelled = typeof election === "object"
    && status === STATUS_CONTRACT.REGISTRATION
    && Number(election.startTime) > 0
    && now >= Number(election.startTime)
    && Number(election.candidateCount) < Number(election.seats);

  if (status === STATUS_CONTRACT.CANCELLED || isAutoCancelled || cancelItem || isCancelledByStorage) {
    const reasonText = isAutoCancelled
      ? `Tự động hủy do đến giờ mở phiên nhưng thiếu ứng viên (${election.candidateCount}/${election.seats})`
      : (cancelItem?.reason || localStorage.getItem(`cancelled_reason_${eid}`) || "Kỳ bầu cử đã bị hủy trên Smart Contract");
    const authorText = cancelItem?.author || "Hệ thống / Ban Quản Trị";
    const timeText = cancelItem?.createdAt ? new Date(cancelItem.createdAt).toLocaleString('vi-VN') : "";
    return {
      label: status === STATUS_CONTRACT.CANCELLED || isAutoCancelled ? 'Đã hủy' : 'Đã hủy vĩnh viễn',
      isCancelled: true,
      badgeClass: 'badge-danger',
      cssClass: 'phase-paused',
      infoClass: 'paused',
      icon: '',
      desc: `${escapeHtml(reasonText)}${timeText ? ` (${escapeHtml(authorText)} lúc ${timeText})` : ''}`
    };
  }

  // 1. Nếu kỳ chưa diễn ra bị Admin tạm hoãn
  if (isPostponed && status === STATUS_CONTRACT.REGISTRATION) {
    return {
      label: 'Tạm hoãn (Chưa mở)',
      badgeClass: 'badge-paused',
      cssClass: 'phase-paused',
      infoClass: 'paused',
      icon: '',
      desc: 'Cuộc bầu cử này đang được tạm hoãn mở phiên. Hệ thống không tự động mở phiên cho đến khi Ban tổ chức kích hoạt lại.'
    };
  }

  // 2. Nếu đã đóng trên Smart Contract HOẶC đã quá thời gian kết thúc (endTime > 0)
  if (status === STATUS_CONTRACT.CLOSED || (typeof election === "object" && election.endTime > 0 && now >= election.endTime)) {
    return {
      label: 'Đã kết thúc',
      badgeClass: 'badge-secondary',
      cssClass: 'phase-closed',
      infoClass: 'closed',
      icon: '',
      desc: 'Khóa bầu chọn; Mở công khai kết quả chi tiết cho tất cả mọi người.'
    };
  }

  // 3. Nếu toàn hệ thống bị tạm dừng khẩn cấp trên Smart Contract (paused = true)
  if (paused) {
    return {
      label: 'Tạm dừng toàn hệ thống',
      badgeClass: 'badge-paused',
      cssClass: 'phase-paused',
      infoClass: 'paused',
      icon: '',
      desc: 'Toàn bộ hệ thống đang dừng & hoãn khẩn cấp trên Smart Contract.'
    };
  }

  // 4. Nếu kỳ đang diễn ra bị tạm dừng bỏ phiếu riêng biệt
  if (status === STATUS_CONTRACT.VOTING && isElectionPaused) {
    return {
      label: 'Tạm dừng bỏ phiếu',
      badgeClass: 'badge-paused',
      cssClass: 'phase-paused',
      infoClass: 'paused',
      icon: '',
      desc: 'Ban tổ chức tạm dừng nhận phiếu bầu cho kỳ này. Giữ nguyên số phiếu đã bầu.'
    };
  }

  // 5. Nếu đang Voting trên Smart Contract VÀ chưa hết hạn
  if (status === STATUS_CONTRACT.VOTING && !paused && !isElectionPaused) {
    return {
      label: 'Đang diễn ra',
      badgeClass: 'badge-success',
      cssClass: 'phase-active',
      infoClass: 'active',
      icon: '',
      desc: 'Khóa quyền sửa của Admin; Cổ đông được phép Bầu chọn.'
    };
  }

  // 5. Nếu ở giai đoạn Registration trên Smart Contract: Luôn là Sắp diễn ra / Chuẩn bị
  // Chỉ khi Admin mở phiên (startVoting thành công on-chain) thì mới thành Đang diễn ra
  if (status === STATUS_CONTRACT.REGISTRATION) {
    if (typeof election === "object" && election.startTime > 0 && now < election.startTime) {
      return {
        label: 'Sắp diễn ra',
        badgeClass: 'badge-warning',
        cssClass: 'phase-upcoming',
        infoClass: 'upcoming',
        icon: '',
        desc: 'Chưa đến giờ mở bầu cử. Admin đang tạo ứng viên & cấp phiếu; Cổ đông & Khách chỉ xem.'
      };
    }
    return {
      label: 'Chờ mở phiên',
      badgeClass: 'badge-warning',
      cssClass: 'phase-upcoming',
      infoClass: 'upcoming',
      icon: '',
      desc: 'Đang trong giai đoạn đăng ký ứng viên & cấp phiếu. Chờ Admin kích hoạt mở phiên on-chain.'
    };
  }

  // Mặc định
  return {
    label: 'Sắp diễn ra',
    badgeClass: 'badge-warning',
    cssClass: 'phase-upcoming',
    infoClass: 'upcoming',
    icon: '',
    desc: 'Admin đang chuẩn bị ứng viên & cấp phiếu; Cổ đông & Khách chỉ xem.'
  };
}

// ============================================================
// TẢI TẤT CẢ CUỘC BẦU CỬ (MULTI-ELECTION LOADER)
// ============================================================
async function loadAllElections() {
  try {
    const count = Number(await electionContract.electionCount());
    isPaused = await electionContract.paused().catch(() => false);

    setText("totalElections", count);
    const sidebarTotal = document.getElementById("sidebarTotalElections");
    if (sidebarTotal) sidebarTotal.textContent = count;
    const sidebarSys = document.getElementById("sidebarSystemStatus");
    if (sidebarSys) {
      sidebarSys.textContent = isPaused ? "Tạm dừng" : "● Hoạt động";
      sidebarSys.style.color = isPaused ? "#ef4444" : "#10b981";
    }

    allElections = [];
    if (count === 0) {
      updateActiveElectionCount();
      populateAdminSelector();
      populateVoterSelector();
      renderAllElectionsResults('voterAllElections');
      renderAllElectionsResults('guestAllElections');
      renderAllElectionsResults('allElectionsListAdmin');
      renderAdminUnifiedElectionList();
      renderUpcomingChecklist();
      renderActiveChecklist();
      renderCancelChecklist();
      return;
    }

    const promises = [];
    for (let i = 1; i <= count; i++) {
      promises.push(loadSingleElection(i));
    }
    await Promise.all(promises);

    updateActiveElectionCount();
    populateAdminSelector();
    populateVoterSelector();
    renderAllElectionsResults('voterAllElections');
    renderAllElectionsResults('guestAllElections');
    renderAllElectionsResults('allElectionsListAdmin');
    renderAdminUnifiedElectionList();
    renderUpcomingChecklist();
    renderActiveChecklist();
    renderCancelChecklist();
    renderVoterAlertBanner();
    renderAdminAlertBanner();
    await checkAndRenderElectedShareholderNotice();
    renderCandidateDashboardSection();
    if (typeof loadTreasuryStats === "function") loadTreasuryStats();
    if (typeof loadActiveBoardMembersUI === "function") loadActiveBoardMembersUI();

    // Auto-select cho Admin
    if (currentAccountInfo?.resolvedRole === "admin") {
      if (currentElectionId === null && allElections.length > 0) {
        await adminSelectElection(allElections[allElections.length - 1].id);
        const sel = document.getElementById("adminElectionSelect");
        if (sel) sel.value = allElections[allElections.length - 1].id;
      } else if (currentElectionId !== null) {
        await adminSelectElection(currentElectionId);
      }
    }

  // Tự động chọn cuộc bầu cử cho Cổ đông: ưu tiên cuộc đang diễn ra, nếu không thì lấy cuộc mới nhất
  const isVoterLike = currentAccountInfo?.resolvedRole === "voter" || currentAccountInfo?.resolvedRole === "voter_candidate" || currentAccountInfo?.resolvedRole === "candidate";
  if (isVoterLike) {
    const activeEl = allElections.find(e => {
      const ph = getElectionPhase(e, isPaused);
      return ph.label === "Đang diễn ra" && !isPaused;
    }) || allElections[allElections.length - 1];

    if (activeEl) {
      const targetId = (voterCurrentElectionId && allElections.some(e => e.id === voterCurrentElectionId))
        ? voterCurrentElectionId
        : activeEl.id;
      await voterSelectElection(targetId);
      const sel = document.getElementById("voterElectionSelect");
      if (sel) sel.value = targetId;
    }
  }
  } catch (err) {
    console.error("Lỗi tải danh sách elections:", err);
  }
}

async function loadSingleElection(id) {
  try {
    const e = await electionContract.getElection(id);

    // Lấy startTime và endTime (ưu tiên on-chain, fallback localStorage)
    const savedStart = Number(localStorage.getItem(`electionStartTime_${id}`)) || 0;
    const savedEnd   = Number(localStorage.getItem(`electionEndTime_${id}`)) || 0;
    const onChainStart = Number(e.startTime ?? 0);
    const onChainEnd   = Number(e.endTime ?? e[6] ?? 0);
    const onChainStatus = Number(e.status ?? e[3] ?? 0);

    // Tự động dọn dẹp cờ tạm hoãn/tạm dừng không còn phù hợp với trạng thái on-chain
    if (onChainStatus >= STATUS_CONTRACT.VOTING) {
      localStorage.removeItem(`postponed_election_${id}`);
    }
    if (onChainStatus === STATUS_CONTRACT.CLOSED || onChainStatus === STATUS_CONTRACT.CANCELLED) {
      localStorage.removeItem(`paused_election_${id}`);
    }

    const election = {
      id,
      title: e.title || e[0] || `Cuộc bầu cử #${id}`,
      seats: Number(e.seats ?? e[1] ?? 1),
      electionType: Number(e.electionType ?? e[2] ?? 0),
      status: onChainStatus,
      snapshotBlock: (e.snapshotBlock ?? e[4] ?? 0n).toString(),
      startTime: onChainStart > 0 ? onChainStart : savedStart,
      endTime: onChainEnd > 0 ? onChainEnd : savedEnd,
      candidateCount: Number(e.candidateCount ?? e[7] ?? 0),
      termStartTime: Number(e.termStartTime ?? e[8] ?? 0),
      termEndTime: Number(e.termEndTime ?? e[9] ?? 0),
    };
    const idx = allElections.findIndex(x => x.id === id);
    if (idx >= 0) allElections[idx] = election;
    else allElections.push(election);
    return election;
  } catch (err) {
    console.warn(`Lỗi load election #${id}:`, err);
    return null;
  }
}

function updateActiveElectionCount() {
  const activeCount = allElections.filter(e => {
    const ph = getElectionPhase(e, isPaused);
    return ph.label === "Đang diễn ra" && !isPaused;
  }).length;
  setText("activeElectionCount", activeCount > 0 ? `${activeCount} đang diễn ra` : "0 phiên đang diễn ra");
}

// ============================================================
// POPULATE DROPDOWNS
// ============================================================
let currentResultsElectionId = null;

function populateAdminSelector() {
  const sel = document.getElementById("adminElectionSelect");
  const candSel = document.getElementById("candidateElectionSelect");
  const resultsSel = document.getElementById("adminResultsElectionSelect");
  if (!sel && !candSel && !resultsSel) return;
  const prev = sel ? sel.value : "";
  const prevResults = resultsSel ? resultsSel.value : "";
  if (sel) sel.innerHTML = "";
  if (candSel) candSel.innerHTML = "";
  if (resultsSel) resultsSel.innerHTML = "";

  if (allElections.length === 0) {
    if (sel) sel.innerHTML = '<option value="">-- Chưa có cuộc bầu cử nào --</option>';
    if (candSel) candSel.innerHTML = '<option value="">-- Chưa có cuộc bầu cử nào --</option>';
    if (resultsSel) resultsSel.innerHTML = '<option value="">-- Chưa có cuộc bầu cử nào --</option>';
    return;
  }
  allElections.slice().reverse().forEach(e => {
    const phase = getElectionPhase(e, isPaused);
    const text = `#${e.id} — ${e.title} [${phase.label}]`;
    if (sel) {
      const opt = document.createElement("option");
      opt.value = e.id;
      opt.textContent = text;
      sel.appendChild(opt);
    }
    if (candSel) {
      const opt2 = document.createElement("option");
      opt2.value = e.id;
      opt2.textContent = text;
      candSel.appendChild(opt2);
    }
    if (resultsSel) {
      const opt3 = document.createElement("option");
      opt3.value = e.id;
      opt3.textContent = text;
      resultsSel.appendChild(opt3);
    }
  });

  const selectedVal = prev && allElections.find(x => x.id === Number(prev))
    ? prev
    : (allElections.length > 0 ? String(allElections[allElections.length - 1].id) : "");

  if (sel && selectedVal) sel.value = selectedVal;
  if (candSel && selectedVal) candSel.value = selectedVal;

  // Với bảng xếp hạng kết quả: Ưu tiên giữ kỳ đang chọn, hoặc kỳ đang diễn ra, hoặc kỳ có nhiều ứng viên/phiếu nhất
  const defaultResultsId = prevResults && allElections.find(x => x.id === Number(prevResults))
    ? prevResults
    : (currentResultsElectionId && allElections.find(x => x.id === currentResultsElectionId)
        ? String(currentResultsElectionId)
        : (currentElectionId ? String(currentElectionId) : String(allElections[allElections.length - 1].id)));

  if (resultsSel && defaultResultsId) {
    resultsSel.value = defaultResultsId;
    currentResultsElectionId = Number(defaultResultsId);
  }
}

function onAdminResultsElectionChange(val) {
  if (!val) return;
  currentResultsElectionId = Number(val);
  loadResults(currentResultsElectionId);
}

// Đồng bộ cuộc bầu cử từ Form 4 (Thêm ứng viên)
function syncElectionFromCandidateForm(val) {
  if (!val) return;
  const adminSel = document.getElementById("adminElectionSelect");
  if (adminSel) adminSel.value = val;
  adminSelectElection(val);
}

let currentVoterElectionFilter = "all";

function filterVoterElections(filterType, btn) {
  currentVoterElectionFilter = filterType || "all";
  
  // Highlight active filter chip
  const bar = document.getElementById("voterElectionFilterBar");
  if (bar) {
    bar.querySelectorAll(".filter-chip").forEach(el => el.classList.remove("active"));
  }
  if (btn) {
    btn.classList.add("active");
  } else if (bar) {
    const matchingBtn = bar.querySelector(`[data-voter-filter="${currentVoterElectionFilter}"]`);
    if (matchingBtn) matchingBtn.classList.add("active");
  }

  populateVoterSelector();

  // Kiểm tra nếu kỳ hiện tại không thuộc danh sách lọc thì tự động chọn kỳ đầu tiên
  const filtered = getFilteredVoterElections();
  if (filtered.length > 0) {
    const isCurrentInList = filtered.some(e => Number(e.id) === Number(voterCurrentElectionId));
    if (!isCurrentInList) {
      voterSelectElection(filtered[0].id);
    }
  }
}

function getFilteredVoterElections() {
  if (!allElections || allElections.length === 0) return [];
  return allElections.slice().reverse().filter(e => {
    const phase = getElectionPhase(e, isPaused);
    const isCancelled = phase.isCancelled || phase.label === 'Đã hủy vĩnh viễn';
    const isActive = !isCancelled && !isPaused && e.status === STATUS_CONTRACT.VOTING && !localStorage.getItem(`paused_election_${e.id}`);
    const isUpcoming = !isCancelled && e.status === STATUS_CONTRACT.REGISTRATION;
    const isClosed = isCancelled || e.status === STATUS_CONTRACT.CLOSED;

    if (currentVoterElectionFilter === "active") return isActive;
    if (currentVoterElectionFilter === "upcoming") return isUpcoming;
    if (currentVoterElectionFilter === "closed") return isClosed;
    return true; // 'all'
  });
}

function populateVoterSelector() {
  const sel = document.getElementById("voterElectionSelect");
  if (!sel) return;

  // Thống kê số lượng theo trạng thái
  let countAll = allElections.length;
  let countActive = 0;
  let countUpcoming = 0;
  let countClosed = 0;

  allElections.forEach(e => {
    const phase = getElectionPhase(e, isPaused);
    const isCancelled = phase.isCancelled || phase.label === 'Đã hủy vĩnh viễn';
    const isActive = !isCancelled && !isPaused && e.status === STATUS_CONTRACT.VOTING && !localStorage.getItem(`paused_election_${e.id}`);
    const isUpcoming = !isCancelled && e.status === STATUS_CONTRACT.REGISTRATION;
    const isClosed = isCancelled || e.status === STATUS_CONTRACT.CLOSED;

    if (isActive) countActive++;
    else if (isUpcoming) countUpcoming++;
    else if (isClosed) countClosed++;
  });

  setText("voterFilterCountAll", countAll);
  setText("voterFilterCountActive", countActive);
  setText("voterFilterCountUpcoming", countUpcoming);
  setText("voterFilterCountClosed", countClosed);

  const prev = sel.value;
  sel.innerHTML = "";

  const filtered = getFilteredVoterElections();

  if (filtered.length === 0) {
    let emptyMsg = "-- Không có cuộc bầu cử nào --";
    if (currentVoterElectionFilter === "active") emptyMsg = "-- Hiện không có kỳ nào đang mở bỏ phiếu --";
    else if (currentVoterElectionFilter === "upcoming") emptyMsg = "-- Không có kỳ nào đang chờ mở phiên --";
    else if (currentVoterElectionFilter === "closed") emptyMsg = "-- Không có kỳ nào đã kết thúc --";
    sel.innerHTML = `<option value="">${emptyMsg}</option>`;
  } else {
    filtered.forEach(e => {
      const phase = getElectionPhase(e, isPaused);
      const isCancelled = phase.isCancelled || phase.label === 'Đã hủy vĩnh viễn';
      const isVotable = !isCancelled && !isPaused && e.status === STATUS_CONTRACT.VOTING && !localStorage.getItem(`paused_election_${e.id}`);
      const statusText = isVotable ? " [🔥 Đang mở bỏ phiếu]" : ` [${phase.label}]`;
      const opt = document.createElement("option");
      opt.value = e.id;
      opt.textContent = `#${e.id} — ${e.title}${statusText}`;
      sel.appendChild(opt);
    });

    if (prev && filtered.find(x => x.id === Number(prev))) {
      sel.value = prev;
    } else if (voterCurrentElectionId && filtered.find(x => x.id === Number(voterCurrentElectionId))) {
      sel.value = voterCurrentElectionId;
    } else {
      sel.value = filtered[0].id;
    }
  }

  // Render các nút bấm chọn nhanh từng kỳ (Quick Election Badges)
  const chipsContainer = document.getElementById("voterQuickElectionChips");
  if (chipsContainer) {
    if (filtered.length === 0) {
      chipsContainer.innerHTML = `<span style="font-size:12px; color:var(--text-muted); font-style:italic; padding:4px 0;">Không có kỳ bầu cử phù hợp với bộ lọc hiện tại.</span>`;
    } else {
      chipsContainer.innerHTML = filtered.map(e => {
        const phase = getElectionPhase(e, isPaused);
        const isCancelled = phase.isCancelled || phase.label === 'Đã hủy vĩnh viễn';
        const isVotable = !isCancelled && !isPaused && e.status === STATUS_CONTRACT.VOTING && !localStorage.getItem(`paused_election_${e.id}`);
        const isSelected = Number(voterCurrentElectionId) === Number(e.id);
        
        let dotColor = '#64748b';
        let bgTag = '#f1f5f9';
        if (isVotable) {
          dotColor = '#16a34a';
          bgTag = isSelected ? '#dcfce7' : '#f0fdf4';
        } else if (e.status === STATUS_CONTRACT.REGISTRATION) {
          dotColor = '#d97706';
          bgTag = isSelected ? '#fef3c7' : '#fffbeb';
        }

        return `
          <button type="button" 
            class="btn-quick-chip ${isSelected ? 'active' : ''}" 
            data-election-id="${e.id}"
            onclick="voterSelectElection(${e.id})"
            title="Nhấn để chọn kỳ #${e.id} — ${escapeHtml(e.title)}"
            style="display:inline-flex; align-items:center; gap:6px; padding:6px 13px; border-radius:20px; font-size:12px; font-weight:600; cursor:pointer; transition:all 0.15s ease; border:1.5px solid ${isSelected ? 'var(--primary, #2563eb)' : '#cbd5e1'}; background:${isSelected ? 'var(--primary-light, #eff6ff)' : bgTag}; color:${isSelected ? 'var(--primary, #1d4ed8)' : '#1e293b'}; box-shadow:${isSelected ? '0 2px 6px rgba(37,99,235,0.18)' : 'none'};">
            <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:${dotColor};"></span>
            <span>#${e.id} ${escapeHtml(e.title)}</span>
            <span style="font-size:11px; opacity:0.85; font-weight:500;">(${isVotable ? '🔥 Đang mở' : phase.label})</span>
          </button>
        `;
      }).join("");
    }
  }
}

// ============================================================
// ADMIN CHỌN CUỘC BẦU CỬ ĐỂ QUẢN LÝ
// ============================================================
async function adminSelectElection(id) {
  if (!id) return;
  currentElectionId = Number(id);
  const election = allElections.find(e => e.id === currentElectionId) || await loadSingleElection(currentElectionId);
  if (!election) return;

  const phase = getElectionPhase(election, isPaused);
  const infoBox = document.getElementById("adminElectionInfoBox");
  if (infoBox) infoBox.style.display = "block";

  const statusBox = document.getElementById("adminStatusInfoBox");
  if (statusBox) {
    statusBox.className = `status-info-box ${phase.infoClass}`;
    statusBox.querySelector("span").textContent = phase.icon;
  }
  setText("adminStatusLabel", phase.label);
  setText("adminStatusDesc", phase.desc);
  setText("adminElectionTitle", election.title);
  setText("adminElectionSeats", `${election.seats} Ghế`);
  setText("adminElectionSnapshot", election.status >= STATUS_CONTRACT.VOTING ? `Block #${election.snapshotBlock}` : "Chưa chốt snapshot");
  setText("adminCandidateCount", `${election.candidateCount} ứng viên`);

  updateCountdown("adminElectionCountdown", "adminElectionEndTime", election);

  const badge = document.getElementById("adminElectionStatusBadge");
  if (badge) {
    badge.innerHTML = `<span class="badge ${phase.badgeClass}">${phase.icon} ${phase.label}</span>`;
  }

  // Khóa / Mở các nút theo trạng thái
  updateAdminControls(election.status, isPaused, election);

  // Đồng bộ chọn cuộc bầu cử tại Form 4 (Thêm ứng viên)
  const candSel = document.getElementById("candidateElectionSelect");
  if (candSel && candSel.value !== String(id)) {
    candSel.value = String(id);
  }
  const candHint = document.getElementById("candidateElectionStatusHint");
  if (candHint) {
    if (election.status === STATUS_CONTRACT.REGISTRATION && !isPaused) {
      candHint.innerHTML = `Đang chọn: <strong>#${election.id} — ${election.title}</strong>. Có thể thêm ứng viên.`;
      candHint.style.color = "#15803d";
    } else if (isPaused) {
      candHint.innerHTML = `Toàn hệ thống đang tạm dừng trên Smart Contract.`;
      candHint.style.color = "#b91c1c";
    } else {
      candHint.innerHTML = `Đang chọn: <strong>#${election.id} — ${election.title}</strong>. Phiên đã mở hoặc kết thúc; không thể thêm ứng viên.`;
      candHint.style.color = "#b91c1c";
    }
  }

  await loadAdminCandidates(election);
  await loadResults();
}

// ============================================================
// CỔ ĐÔNG CHỌN CUỘC BẦU CỬ ĐỂ BỎ PHIẾU
// ============================================================
async function voterSelectElection(id) {
  if (!id) return;
  voterCurrentElectionId = Number(id);
  const election = allElections.find(e => e.id === voterCurrentElectionId) || await loadSingleElection(voterCurrentElectionId);
  if (!election) return;

  // Đồng bộ giá trị dropdown chọn kỳ
  const sel = document.getElementById("voterElectionSelect");
  if (sel && sel.value !== String(voterCurrentElectionId)) {
    sel.value = String(voterCurrentElectionId);
  }

  // Đồng bộ trạng thái active của các nút chọn nhanh (Quick Chips)
  const chips = document.querySelectorAll("#voterQuickElectionChips .btn-quick-chip");
  chips.forEach(btn => {
    const btnId = Number(btn.getAttribute("data-election-id"));
    if (btnId === voterCurrentElectionId) {
      btn.classList.add("active");
      btn.style.borderColor = "var(--primary, #2563eb)";
      btn.style.background = "var(--primary-light, #eff6ff)";
      btn.style.color = "var(--primary, #1d4ed8)";
      btn.style.boxShadow = "0 2px 6px rgba(37,99,235,0.18)";
    } else {
      btn.classList.remove("active");
      btn.style.borderColor = "#cbd5e1";
      btn.style.background = "#fff";
      btn.style.color = "#1e293b";
      btn.style.boxShadow = "none";
    }
  });

  const phase = getElectionPhase(election, isPaused);
  const infoBox = document.getElementById("voterElectionInfoBox");
  if (infoBox) infoBox.style.display = "block";

  const statusBox = document.getElementById("voterStatusInfoBox");
  if (statusBox) {
    statusBox.className = `status-info-box ${phase.infoClass}`;
    statusBox.querySelector("span").textContent = phase.icon;
  }
  setText("voterStatusLabel", phase.label);
  setText("voterStatusDesc", phase.desc);
  setText("voterElectionTitle", election.title);
  setText("voterElectionSeats", `${election.seats} Ghế`);
  updateCountdown("voterElectionCountdown", "voterElectionEndTime", election);

  await loadCandidatesAndVoting(election);
  await updateAccountCard();
}

// ============================================================
// COUNTDOWN TIMER & AUTO LIFECYCLE
// Hệ thống tự động theo dõi thời gian thực:
// - Trước thời gian bắt đầu: Sắp diễn ra
// - Đến thời gian bắt đầu: Tự động mở phiên (startVoting on-chain nếu chưa mở)
// - Hết thời hạn: Tự động kết thúc phiên
// ============================================================
function updateCountdown(countdownId, endTimeId, election) {
  // Luôn hủy timer cũ đang chạy trên chính countdownId này (tránh xung đột khi đổi dropdown)
  if (countdownTimers[countdownId]) {
    clearInterval(countdownTimers[countdownId]);
    delete countdownTimers[countdownId];
  }
  if (!election) return;

  const updateFn = async () => {
    // Lấy object election mới nhất từ danh sách để tránh stale closure
    const liveElection = allElections.find(e => e.id === election.id) || election;
    const now = Math.floor(Date.now() / 1000);
    const startTs = liveElection.startTime || 0;
    const endTs   = liveElection.endTime || 0;

    const el = document.getElementById(countdownId);
    const endEl = document.getElementById(endTimeId);

    // Nếu element không còn tồn tại trên DOM thì hủy timer
    if (!el && !endEl) {
      if (countdownTimers[countdownId]) {
        clearInterval(countdownTimers[countdownId]);
        delete countdownTimers[countdownId];
      }
      return;
    }

    const isPostponed = localStorage.getItem(`postponed_election_${liveElection.id}`) === "true";
    const isElectionPaused = localStorage.getItem(`paused_election_${liveElection.id}`) === "true";
    const isCancelled = localStorage.getItem(`cancelled_election_${liveElection.id}`) === "true" ||
      getCachedAnnouncements().some(a => Number(a.electionId) === Number(liveElection.id));

    // 00. Trường hợp: Kỳ bị Hủy bỏ Vĩnh viễn
    if (isCancelled) {
      if (el) {
        el.textContent = "Đã hủy vĩnh viễn";
        el.className = "stat-value countdown-urgent";
      }
      if (endEl) {
        endEl.textContent = "Ban tổ chức đã quyết định hủy bỏ vĩnh viễn kỳ bầu cử này (Không thể khôi phục)";
      }
      return;
    }

    // 0a. Trường hợp: Kỳ chưa diễn ra bị Admin tạm hoãn
    if (isPostponed && liveElection.status === STATUS_CONTRACT.REGISTRATION) {
      if (el) {
        el.textContent = "Đang tạm hoãn";
        el.className = "stat-value";
      }
      if (endEl) {
        endEl.textContent = "Chờ Admin hủy hoãn để tiếp tục lịch trình";
      }
      return;
    }

    // 0b. Trường hợp: Kỳ đang diễn ra bị Admin tạm dừng bỏ phiếu
    if (isElectionPaused && liveElection.status === STATUS_CONTRACT.VOTING) {
      if (el) {
        el.textContent = "Tạm dừng bỏ phiếu";
        el.className = "stat-value countdown-urgent";
      }
      if (endEl) {
        endEl.textContent = "Ban tổ chức đang tạm dừng nhận phiếu bầu cho kỳ này";
      }
      return;
    }

    // 0c. Trường hợp: Toàn hệ thống đang tạm dừng khẩn cấp trên Smart Contract
    if (isPaused) {
      if (el) {
        el.textContent = "Hệ thống tạm dừng";
        el.className = "stat-value";
      }
      if (endEl) {
        endEl.textContent = "Smart contract đang tạm dừng khẩn cấp (Khóa toàn bộ)";
      }
      return;
    }

    // 1. Trường hợp: Chưa đến giờ bắt đầu (Sắp diễn ra)
    if (startTs > now) {
      const waitSec = startTs - now;
      const h = Math.floor(waitSec / 3600);
      const m = Math.floor((waitSec % 3600) / 60);
      const s = waitSec % 60;
      if (el) {
        el.textContent = `Bắt đầu sau: ${h > 0 ? h + 'h ' : ''}${m}m ${s}s`;
        el.className = "stat-value";
      }
      if (endEl) {
        const startDt = new Date(startTs * 1000);
        endEl.textContent = `Bắt đầu: ${startDt.toLocaleTimeString("vi-VN")} ${startDt.toLocaleDateString("vi-VN")}`;
      }
      return;
    }

    // 2. Trường hợp: Đang ở trạng thái Registration và có hẹn giờ bắt đầu
    if (liveElection.status === STATUS_CONTRACT.REGISTRATION) {
      if (startTs > 0 && now >= startTs) {
        // Kiểm tra điều kiện tối thiểu số ứng viên trước khi tự động gọi on-chain
        if (Number(liveElection.candidateCount) < Number(liveElection.seats)) {
          if (el) el.textContent = `Đã tự động hủy (Thiếu ứng viên: ${liveElection.candidateCount}/${liveElection.seats})`;
          if (endEl) endEl.textContent = "Quá giờ mở phiên mà chưa đủ ứng viên (>= số ghế)";
          updateAdminPreflightChecklist(liveElection.status, isPaused, liveElection);
          return;
        }

        if (currentAccountInfo?.resolvedRole === "admin") {
          if (!liveElection._autoStarting) {
            liveElection._autoStarting = true;
            try {
              console.log(`Đã đến giờ bắt đầu kỳ #${liveElection.id}, tự động mở phiên...`);
              addLog(`⏰ Đến giờ bắt đầu kỳ #${liveElection.id}: Hệ thống tự động mở phiên bỏ phiếu...`);
              const duration = Math.max(60, endTs - now);
              const tx = await electionContract.startVoting(liveElection.id, BigInt(duration));
              await tx.wait(1);
              addLog(`✅ Kỳ #${liveElection.id} đã tự động kích hoạt bắt đầu bỏ phiếu! (tx: ${tx.hash})`);
              await loadAllElections();
            } catch (e) {
              console.warn("Lỗi auto startVoting:", e);
              liveElection._autoStarting = false;
            }
          }
        }
        if (el) el.textContent = "Đang mở phiên...";
        return;
      }

      // Chưa mở và không có hẹn giờ trong quá khứ -> Sắp diễn ra
      if (el) el.textContent = "Chưa mở phiên (Sắp diễn ra)";
      if (endEl) endEl.textContent = "Đang chuẩn bị ứng viên & cổ phần";
      return;
    }

    // 3. Trường hợp: Đang trong thời gian bỏ phiếu
    if (endTs > now) {
      const remaining = endTs - now;
      const h = Math.floor(remaining / 3600);
      const m = Math.floor((remaining % 3600) / 60);
      const s = remaining % 60;
      if (el) {
        el.textContent = `${h > 0 ? h + 'h ' : ''}${m}m ${s}s`;
        el.className = remaining < 300 ? "stat-value countdown-urgent" : "stat-value";
      }
      if (endEl) {
        const endDt = new Date(endTs * 1000);
        endEl.textContent = `Hạn chót: ${endDt.toLocaleTimeString("vi-VN")} ${endDt.toLocaleDateString("vi-VN")}`;
      }
      return;
    }

    // 4. Trường hợp: Đã hết thời gian bỏ phiếu (now >= endTs)
    if (endTs > 0 && now >= endTs) {
      if (el) {
        el.textContent = "Đã kết thúc bỏ phiếu";
        el.className = "stat-value";
      }
      if (endEl) {
        const endDt = new Date(endTs * 1000);
        endEl.textContent = `Đã hết hạn lúc: ${endDt.toLocaleTimeString("vi-VN")} ${endDt.toLocaleDateString("vi-VN")}`;
      }

      // Tự động đóng phiên nếu đang ở trạng thái Voting
      if (liveElection.status === STATUS_CONTRACT.VOTING && currentAccountInfo?.resolvedRole === "admin") {
        if (!liveElection._autoClosing) {
          liveElection._autoClosing = true;
          try {
            console.log(`Đã hết thời hạn kỳ #${liveElection.id}, tự động đóng phiên và chốt kết quả...`);
            addLog(`⏰ Hết thời hạn kỳ #${liveElection.id}: Tự động đóng phiên và chốt kết quả...`);
            const tx = await (electionContract.finalizeElection ? electionContract.finalizeElection(liveElection.id) : electionContract.closeElection(liveElection.id));
            await tx.wait(1);
            addLog(`✅ Kỳ #${liveElection.id} đã tự động chốt kết quả thành công! (tx: ${tx.hash})`);
            await loadAllElections();
          } catch (e) {
            console.warn("Lỗi auto closeElection:", e);
            liveElection._autoClosing = false;
          }
        }
      }
      return;
    }

    if (el) el.textContent = "--";
    if (endEl) endEl.textContent = "--";
  };

  updateFn();
  countdownTimers[countdownId] = setInterval(updateFn, 1000);
}

// ============================================================
// THẺ TỔNG QUAN TÀI KHOẢN (ACCOUNT STATUS CARD)
// ============================================================
async function openSnapshotModal() {
  const modal = document.getElementById("modalSnapshotExplainer");
  if (!modal) return;

  const card = document.getElementById("modalSnapVoterCard");
  const balNum = Number(currentAccountInfo?.balance || 0);

  // Xác định kỳ bầu cử đang xét: ưu tiên kỳ cử tri đang chọn, hoặc kỳ đang mở
  let targetEid = voterCurrentElectionId;
  if (!targetEid) {
    const activeEl = allElections.find(e => e.status === STATUS_CONTRACT.VOTING && !isPaused);
    if (activeEl) targetEid = activeEl.id;
    else if (allElections.length > 0) targetEid = allElections[0].id;
  }

  const election = targetEid ? allElections.find(e => e.id === Number(targetEid)) : null;
  const seats = election?.seats || 3;
  let snapShares = 0;
  let maxVotes = 0;
  let electionLabel = election ? `Kỳ #${election.id}: ${escapeHtml(election.title || 'Bầu cử HĐQT')}` : "Chưa chọn kỳ bầu cử";

  if (election) {
    if (election.status >= STATUS_CONTRACT.VOTING) {
      try {
        if (electionContract && currentAccountInfo?.address) {
          const onChainVotes = await electionContract.votingPowerOf(election.id, currentAccountInfo.address);
          maxVotes = Number(onChainVotes);
          snapShares = (seats > 0) ? Math.floor(maxVotes / seats) : 0;
        }
      } catch (err) {
        console.warn("Lỗi đọc votingPowerOf cho modal:", err);
        maxVotes = 0;
        snapShares = 0;
      }
    } else {
      // Kỳ chưa mở
      snapShares = balNum;
      maxVotes = balNum * seats;
    }
  } else {
    snapShares = balNum;
    maxVotes = balNum * seats;
  }

  let statusBadge = "";
  let statusCallout = "";

  if (!election || election.status < STATUS_CONTRACT.VOTING) {
    statusBadge = `<span class="badge badge-warning" style="font-size:11px;">Chưa mở phiên (Dự kiến)</span>`;
    statusCallout = `
      <div style="display:flex; align-items:flex-start; gap:8px; color:#1d4ed8; font-size:12.5px; margin-top:8px; background:#eff6ff; padding:8px 10px; border-radius:6px; border:1px solid #bfdbfe;">
        <span>ℹ️</span> <span>Kỳ bầu cử này chưa mở phiên bỏ phiếu. Số phiếu hiển thị là dự tính dựa trên số dư cổ phần ví hiện tại (${balNum} CP). Quyền biểu quyết chính thức sẽ được chốt tại block mở phiên.</span>
      </div>
    `;
  } else if (snapShares === balNum && balNum > 0) {
    statusBadge = `<span class="badge badge-success" style="font-size:11px;">Đã chốt on-chain • Hợp lệ</span>`;
    statusCallout = `
      <div style="display:flex; align-items:flex-start; gap:8px; color:#15803d; font-size:12.5px; margin-top:8px; background:#f0fdf4; padding:8px 10px; border-radius:6px; border:1px solid #bbf7d0;">
        <span>Toàn bộ <strong>${balNum} CP</strong> trong ví của bạn đã được chốt hợp lệ tại block mở phiên. Bạn có đủ <strong>${maxVotes.toLocaleString()} phiếu bầu dồn</strong> để phân bổ cho các ứng viên.</span>
      </div>
    `;
  } else if (snapShares === 0 && balNum > 0) {
    statusBadge = `<span class="badge badge-danger" style="font-size:11px;">0 CP tại Snapshot</span>`;
    statusCallout = `
      <div style="display:flex; align-items:flex-start; gap:8px; color:#b91c1c; font-size:12.5px; margin-top:8px; background:#fef2f2; padding:8px 10px; border-radius:6px; border:1px solid #fecaca;">
        <span><strong>Chưa có quyền biểu quyết kỳ này:</strong> Số dư ví hiện tại là <strong>${balNum} CP</strong>, nhưng số cổ phần này được cấp hoặc chuyển vào ví <em>sau thời điểm kỳ bầu cử mở phiên</em> (Snapshot Block ghi nhận 0 CP). Số cổ phần hiện tại sẽ có hiệu lực đầy đủ ở các kỳ bầu cử tiếp theo.</span>
      </div>
    `;
  } else if (snapShares < balNum) {
    const diff = balNum - snapShares;
    statusBadge = `<span class="badge badge-warning" style="font-size:11px;">Lệch snapshot (${snapShares}/${balNum} CP)</span>`;
    statusCallout = `
      <div style="display:flex; align-items:flex-start; gap:8px; color:#b45309; font-size:12.5px; margin-top:8px; background:#fffbeb; padding:8px 10px; border-radius:6px; border:1px solid #fde68a;">
        <span><strong>Chênh lệch số dư Snapshot:</strong> Tại thời điểm chốt mở phiên ví chỉ có <strong>${snapShares} CP</strong> (= ${maxVotes.toLocaleString()} phiếu). Phần <strong>${diff} CP</strong> được cấp bổ sung sau khi mở phiên sẽ có hiệu lực ở các kỳ tiếp theo.</span>
      </div>
    `;
  } else {
    statusBadge = `<span class="badge badge-danger" style="font-size:11px;">0 Cổ phần</span>`;
    statusCallout = `
      <div style="display:flex; align-items:flex-start; gap:8px; color:#475569; font-size:12.5px; margin-top:8px; background:#f1f5f9; padding:8px 10px; border-radius:6px; border:1px solid #cbd5e1;">
        <span>Ví của bạn hiện chưa sở hữu token cổ phần (0 CP). Cần liên hệ Quản trị viên để được cấp phát cổ phần trước khi phiên bầu cử diễn ra.</span>
      </div>
    `;
  }

  if (card) {
    card.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px; padding-bottom:8px; border-bottom:1px solid #e2e8f0;">
        <span style="font-weight:700; color:#1e293b; font-size:13.5px;">${electionLabel}</span>
        ${statusBadge}
      </div>
      <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap:10px; font-size:13px;">
        <div style="background:#fff; border:1px solid #e2e8f0; border-radius:8px; padding:8px 12px;">
          <div style="font-size:11px; color:var(--text-muted); margin-bottom:2px;">Số dư ví hiện tại</div>
          <div style="font-size:16px; font-weight:700; color:#1e293b;">${balNum} CP</div>
        </div>
        <div style="background:#fff; border:1px solid #e2e8f0; border-radius:8px; padding:8px 12px;">
          <div style="font-size:11px; color:var(--text-muted); margin-bottom:2px;">Cổ phần tại Snapshot</div>
          <div style="font-size:16px; font-weight:700; color:${snapShares > 0 ? '#15803d' : '#dc2626'};">${snapShares} CP</div>
        </div>
        <div style="background:#fff; border:1px solid #e2e8f0; border-radius:8px; padding:8px 12px;">
          <div style="font-size:11px; color:var(--text-muted); margin-bottom:2px;">Phiếu bầu tối đa (Kỳ này)</div>
          <div style="font-size:16px; font-weight:700; color:#2563eb;">${maxVotes.toLocaleString()} Phiếu</div>
        </div>
      </div>
      <div style="font-size:12px; color:#475569; margin-top:10px; font-family:monospace; background:#f1f5f9; padding:6px 10px; border-radius:6px;">
        Công thức: ${snapShares} CP (snapshot) × ${seats} ghế HĐQT = <strong>${maxVotes.toLocaleString()} phiếu</strong>
      </div>
      ${statusCallout}
    `;
  }

  modal.style.display = "flex";
}

function closeSnapshotModal() {
  const modal = document.getElementById("modalSnapshotExplainer");
  if (modal) modal.style.display = "none";
}

function toggleSnapshotTooltip() {
  openSnapshotModal();
}

async function updateAccountCard() {
  if (!currentAccountInfo) return;
  document.getElementById("currentAddress").textContent = currentAccountInfo.address;

  // Cập nhật thông tin profile trên Sidebar Admin
  const sidebarAdminName = document.getElementById("sidebarAdminName");
  if (sidebarAdminName) sidebarAdminName.textContent = currentAccountInfo.name || "Quản Trị Viên";
  const sidebarAdminRole = document.getElementById("sidebarAdminRole");
  if (sidebarAdminRole) sidebarAdminRole.textContent = "Quản Trị Viên (Admin)";

  const diffNoteEl = document.getElementById("snapshotDiffNote");
  if (diffNoteEl) diffNoteEl.style.display = "none";

  const maxVotesBox = document.getElementById("maxVotesStatBox");
  const shareTokenBox = document.getElementById("shareTokenStatBox");

  // Quản trị viên (Admin) chỉ điều hành, không có quyền bỏ phiếu => Ẩn hoàn toàn khối Phiếu bầu tối đa và khối Số cổ phần
  if (currentAccountInfo.resolvedRole === "admin" || currentAccountInfo.isSuperAdmin) {
    if (maxVotesBox) maxVotesBox.style.display = "none";
    if (shareTokenBox) shareTokenBox.style.display = "none";
    setText("currentShares", "0 CP (Admin)");
    return;
  }

  // Cổ đông / Khách: Hiện lại khối cổ phần nếu trước đó bị ẩn bởi admin
  if (shareTokenBox) shareTokenBox.style.display = "";

  // Khách (Guest / Ban kiểm soát)
  if (currentAccountInfo.isGuest) {
    if (maxVotesBox) maxVotesBox.style.display = "none";
    setText("currentShares", "0 CP (Khách)");
    return;
  }

  // Cổ đông (Voter): Luôn hiển thị khối Phiếu bầu tối đa
  if (maxVotesBox) maxVotesBox.style.display = "";

  try {
    const balance = await tokenContract.balanceOf(currentAccountInfo.address);
    const balNum = Number(balance);
    currentAccountInfo.balance = balNum;
    setText("currentShares", `${balNum} CP`);

    // Xác định kỳ bầu cử đang xét: ưu tiên kỳ cử tri đang chọn, nếu chưa chọn thì lấy kỳ đang mở đầu tiên
    let targetEid = voterCurrentElectionId;
    if (!targetEid) {
      const activeEl = allElections.find(e => e.status === STATUS_CONTRACT.VOTING && !isPaused);
      if (activeEl) targetEid = activeEl.id;
    }

    if (targetEid) {
      const election = allElections.find(e => e.id === Number(targetEid));
      if (election && election.status >= STATUS_CONTRACT.VOTING) {
        try {
          const maxVotes = await electionContract.votingPowerOf(targetEid, currentAccountInfo.address);
          const maxVotesNum = Number(maxVotes);
          const snapShares = (election.seats > 0) ? Math.floor(maxVotesNum / election.seats) : 0;

          setText("currentMaxVotes", `${maxVotesNum.toLocaleString()} Phiếu`);
          setText("maxVotesBoxTitle", `Phiếu bầu tối đa (Kỳ #${election.id}: ${election.seats} ghế)`);

          if (snapShares !== balNum) {
            setText("formulaDesc", `= ${snapShares} CP (snapshot) × ${election.seats} ghế (Ví có ${balNum} CP)`);
            if (diffNoteEl) {
              diffNoteEl.style.display = "block";
              diffNoteEl.innerHTML = `<strong>Lưu ý:</strong> Kỳ #${election.id} chốt danh sách khi mở phiên (${snapShares} CP). Phần ${Math.abs(balNum - snapShares)} CP cấp bổ sung sau khi mở phiên sẽ có hiệu lực ở kỳ tiếp theo.`;
            }
          } else {
            setText("formulaDesc", `= ${snapShares} CP × ${election.seats} ghế HĐQT`);
          }
        } catch {
          const est = balNum * (election.seats || 3);
          setText("currentMaxVotes", `${est.toLocaleString()} Phiếu (ước tính)`);
          setText("maxVotesBoxTitle", `Phiếu bầu tối đa (Kỳ #${election.id}: ${election.seats} ghế)`);
          setText("formulaDesc", `= ${balNum} CP × ${election.seats || 3} ghế HĐQT`);
        }
      } else if (election) {
        // Kỳ chưa mở (sắp diễn ra)
        const est = balNum * (election.seats || 3);
        setText("currentMaxVotes", `${est.toLocaleString()} Phiếu (dự kiến)`);
        setText("maxVotesBoxTitle", `Phiếu bầu tối đa (Kỳ #${election.id}: ${election.seats} ghế)`);
        setText("formulaDesc", `= ${balNum} CP × ${election.seats} ghế khi mở phiên`);
      } else {
        setText("currentMaxVotes", "Chưa chọn kỳ bầu cử");
        setText("maxVotesBoxTitle", "Phiếu bầu tối đa (Bầu dồn)");
        setText("formulaDesc", "= Số cổ phần × Số ghế từng kỳ");
      }
    } else {
      // Khi có nhiều hơn 1 kỳ đang mở hoặc chưa có kỳ nào
      const activeElections = allElections.filter(e => e.status === STATUS_CONTRACT.VOTING);
      if (activeElections.length > 1) {
        setText("currentMaxVotes", "Tùy từng kỳ bầu cử");
        setText("maxVotesBoxTitle", "Phiếu bầu tối đa (Nhiều kỳ đang mở)");
        setText("formulaDesc", `${activeElections.length} kỳ đang mở (Số phiếu = ${balNum} CP × Số ghế mỗi kỳ)`);
      } else {
        setText("currentMaxVotes", "Chưa mở phiên");
        setText("maxVotesBoxTitle", "Phiếu bầu tối đa (Bầu dồn)");
        setText("formulaDesc", `= ${balNum} CP × Số ghế khi mở phiên`);
      }
    }
  } catch (e) {
    console.warn("Không đọc được balance/voting power:", e);
  }
}

// ============================================================
// KHÓA NÚT THEO TRẠNG THÁI (ADMIN CONTROLS LOCK)
// ============================================================
function updateAdminControls(status, paused, electionObj) {
  const btnPause = document.getElementById("btnPauseToggle");
  const btnAddCandidate = document.getElementById("btnAddCandidate");
  const addCandidateLock = document.getElementById("adminAddCandidateLock");

  const election = electionObj || allElections.find(e => e.id === currentElectionId);

  // Cập nhật Pre-flight Checklist điều kiện mở phiên
  updateAdminPreflightChecklist(status, paused, election);

  // 1. Nút dừng khẩn cấp toàn hệ thống (Contract Pause - Áp dụng cho TẤT CẢ cuộc bầu cử)
  if (btnPause) {
    btnPause.disabled = false;
    if (paused) {
      btnPause.className = "btn btn-success";
      btnPause.innerHTML = "Kích hoạt lại toàn bộ hệ thống";
    } else {
      btnPause.className = "btn btn-danger";
      btnPause.innerHTML = "Dừng khẩn cấp toàn bộ hệ thống";
    }
  }

  // 2. Khóa/Mở quyền thêm ứng viên
  if (status === STATUS_CONTRACT.REGISTRATION) {
    if (btnAddCandidate) btnAddCandidate.disabled = paused;
    if (addCandidateLock) {
      addCandidateLock.style.display = paused ? "block" : "none";
      if (paused) addCandidateLock.textContent = "Toàn hệ thống đang tạm dừng khẩn cấp!";
    }
  } else {
    if (btnAddCandidate) btnAddCandidate.disabled = true;
    if (addCandidateLock) {
      addCandidateLock.style.display = "block";
      addCandidateLock.textContent = "Đã khóa quyền sửa ứng viên vì phiên đang diễn ra hoặc đã kết thúc!";
    }
  }

  // 3. Cập nhật lại 2 checklist: Tạm hoãn (chưa diễn ra) và Tạm dừng (đang diễn ra)
  renderUpcomingChecklist();
  renderActiveChecklist();
  renderCancelChecklist();
}

// Cập nhật Pre-flight Checklist cho Admin
function updateAdminPreflightChecklist(status, paused, election) {
  const preflightBox = document.getElementById("adminPreflightBox");
  const badge = document.getElementById("adminPreflightBadge");
  const btnStart = document.getElementById("btnAdminManualStartVoting");
  const notice = document.getElementById("adminPreflightNotice");

  const cardCand = document.getElementById("checkCandidatesCard");
  const descCand = document.getElementById("checkCandidatesDesc");

  const cardTime = document.getElementById("checkTimeCard");
  const descTime = document.getElementById("checkTimeDesc");

  const cardSys = document.getElementById("checkSystemCard");
  const descSys = document.getElementById("checkSystemDesc");

  if (!preflightBox || !election) return;

  const phase = getElectionPhase(election, paused);
  const isCancelled = phase.isCancelled || phase.label === 'Đã hủy vĩnh viễn';

  if (isCancelled) {
    preflightBox.style.display = "block";
    if (badge) {
      badge.className = "badge badge-danger";
      badge.textContent = "Đã hủy vĩnh viễn";
    }
    if (btnStart) {
      btnStart.disabled = true;
      btnStart.style.opacity = "0.5";
      btnStart.innerHTML = "Cuộc bầu cử đã bị hủy vĩnh viễn";
    }
    if (notice) {
      notice.innerHTML = `<strong>Kỳ này đã bị hủy bỏ vĩnh viễn:</strong> ${escapeHtml(phase.desc)}`;
    }
    return;
  }

  // Nếu phiên đã mở hoặc đã kết thúc
  if (status >= STATUS_CONTRACT.VOTING) {
    preflightBox.style.display = "block";
    if (badge) {
      badge.className = status === STATUS_CONTRACT.VOTING ? "badge badge-success" : "badge badge-secondary";
      badge.textContent = status === STATUS_CONTRACT.VOTING ? "Phiên đang diễn ra" : "Phiên đã kết thúc";
    }
    if (btnStart) {
      btnStart.disabled = true;
      btnStart.style.opacity = "0.5";
      btnStart.innerHTML = status === STATUS_CONTRACT.VOTING ? "Đang trong thời gian bỏ phiếu" : "Phiên đã kết thúc";
    }
    if (notice) {
      notice.innerHTML = status === STATUS_CONTRACT.VOTING 
        ? "Cuộc bầu cử đã được kích hoạt trên Smart Contract và đã chốt snapshot quyền biểu quyết."
        : "Cuộc bầu cử đã đóng phiên bỏ phiếu.";
    }
    return;
  }

  // Nếu đang ở trạng thái Registration (Chuẩn bị / Sắp diễn ra)
  preflightBox.style.display = "block";

  const candidateCount = Number(election.candidateCount) || 0;
  const seats = Number(election.seats) || 1;
  const now = Math.floor(Date.now() / 1000);
  const startTs = Number(election.startTime) || 0;
  const isPostponed = localStorage.getItem(`postponed_election_${election.id}`) === "true";

  // Điều kiện 1: Số lượng ứng viên >= số ghế HĐQT
  const condCandidate = candidateCount >= seats;
  if (condCandidate) {
    if (cardCand) cardCand.style.borderColor = "#10b981";
    if (descCand) descCand.innerHTML = `<span style="color:#059669; font-weight:600;">Đạt (${candidateCount}/${seats} ứng viên)</span>`;
  } else {
    if (cardCand) cardCand.style.borderColor = "#ef4444";
    if (descCand) descCand.innerHTML = `<span style="color:#dc2626; font-weight:600;">Chưa đạt: ${candidateCount}/${seats} ứng viên (Cần thêm ${seats - candidateCount})</span>`;
  }

  // Điều kiện 2: Thời gian bắt đầu
  let condTime = true;
  if (startTs > 0) {
    if (now >= startTs) {
      if (cardTime) cardTime.style.borderColor = "#10b981";
      if (descTime) descTime.innerHTML = `<span style="color:#059669; font-weight:600;">Đã đến giờ bắt đầu</span>`;
    } else {
      condTime = false;
      const waitMin = Math.ceil((startTs - now) / 60);
      if (cardTime) cardTime.style.borderColor = "#f59e0b";
      if (descTime) descTime.innerHTML = `<span style="color:#d97706; font-weight:600;">Chưa đến giờ hẹn (còn khoảng ${waitMin} phút)</span>`;
    }
  } else {
    if (cardTime) cardTime.style.borderColor = "#10b981";
    if (descTime) descTime.innerHTML = `<span style="color:#059669; font-weight:600;">Không hẹn giờ (có thể mở bất cứ lúc nào)</span>`;
  }

  // Điều kiện 3: Trạng thái hệ thống & hoãn
  let condSystem = true;
  if (paused) {
    condSystem = false;
    if (cardSys) cardSys.style.borderColor = "#ef4444";
    if (descSys) descSys.innerHTML = `<span style="color:#dc2626; font-weight:600;">Toàn hệ thống đang tạm dừng</span>`;
  } else if (isPostponed) {
    condSystem = false;
    if (cardSys) cardSys.style.borderColor = "#f59e0b";
    if (descSys) descSys.innerHTML = `<span style="color:#d97706; font-weight:600;">Đang tạm hoãn</span>`;
  } else {
    if (cardSys) cardSys.style.borderColor = "#10b981";
    if (descSys) descSys.innerHTML = `<span style="color:#059669; font-weight:600;">Hệ thống sẵn sàng</span>`;
  }

  // Đánh giá tổng thể
  // Lưu ý: Về mặt Smart Contract, chỉ bắt buộc: condCandidate = true VÀ !paused
  const readyToStart = condCandidate && condSystem;

  if (readyToStart) {
    if (badge) {
      badge.className = "badge badge-success";
      badge.textContent = "Đủ điều kiện mở phiên";
    }
    if (btnStart) {
      btnStart.disabled = false;
      btnStart.style.opacity = "1";
      btnStart.className = "btn btn-success";
      btnStart.innerHTML = "Mở phiên bỏ phiếu";
    }
    if (notice) {
      if (!condTime) {
        notice.innerHTML = `Chưa đến giờ hẹn nhưng <strong>đã đủ ứng viên</strong>. Quản trị viên có thể mở phiên trước giờ hẹn.`;
      } else {
        notice.innerHTML = `Đã đủ điều kiện. Mở phiên để chốt snapshot cổ phần và bắt đầu bỏ phiếu.`;
      }
    }
  } else {
    if (badge) {
      badge.className = "badge badge-danger";
      badge.textContent = "Chưa đủ điều kiện";
    }
    if (btnStart) {
      btnStart.disabled = true;
      btnStart.style.opacity = "0.5";
      btnStart.className = "btn btn-outline";
      btnStart.innerHTML = "Chưa thể mở phiên";
    }
    if (notice) {
      if (!condCandidate) {
        notice.innerHTML = `<strong style="color:#dc2626;">Chưa thể mở phiên:</strong> Smart Contract quy định số ứng viên (${candidateCount}) phải lớn hơn hoặc bằng số ghế (${seats}). Vui lòng thêm thêm ứng viên ở Form 4 bên dưới.`;
      } else if (paused) {
        notice.innerHTML = `<strong style="color:#dc2626;">Chưa thể mở phiên:</strong> Hệ thống đang dừng khẩn cấp. Vui lòng Unpause trước.`;
      } else if (isPostponed) {
        notice.innerHTML = `<strong style="color:#d97706;">Chưa thể mở phiên:</strong> Cuộc bầu cử đang bị Admin tạm hoãn. Bỏ tạm hoãn để kích hoạt.`;
      }
    }
  }
}

// ============================================================
// TẢI ỨNG VIÊN CHO ADMIN PREVIEW & BẬT/TẮT XEM CHI TIẾT
// ============================================================
function toggleAdminCandidateTable() {
  const section = document.getElementById("adminCandidateDetailsSection");
  const btn = document.getElementById("btnToggleCandidateTable");
  if (!section) return;

  const isHidden = window.getComputedStyle(section).display === "none";
  if (isHidden) {
    section.style.display = "block";
    if (btn) btn.innerHTML = "Thu gọn";
    section.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } else {
    section.style.display = "none";
    if (btn) btn.innerHTML = "Xem chi tiết";
  }
}

function formatIpfsLink(cid) {
  if (!cid || cid === "N/A" || cid === "—") {
    return `<span style="color:var(--text-muted);font-size:11.5px;">Chưa có</span>`;
  }
  const isCid = cid.startsWith("Qm") || cid.startsWith("bafy");
  // Rút gọn CID gọn gàng (6 ký tự đầu + ... + 4 ký tự cuối) tránh tràn ra ngoài thẻ ô
  const shortCid = cid.length > 14 ? cid.substring(0, 6) + "..." + cid.substring(cid.length - 4) : cid;
  if (!isCid) {
    return `<span class="ipfs-cid-badge" style="background:#f1f5f9; color:#475569; border-color:#e2e8f0;" title="${cid}">${shortCid}</span>`;
  }
  const url = `https://purple-fashionable-rooster-653.mypinata.cloud/ipfs/${cid}`;
  return `
    <a href="${url}" target="_blank" rel="noopener noreferrer" 
       class="ipfs-cid-badge"
       title="Mở hồ sơ trên IPFS Gateway (${cid})">
      <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">CID ${shortCid}</span>
      <span style="font-size:9.5px;flex-shrink:0;">↗</span>
    </a>
  `;
}

async function loadAdminCandidates(election) {
  const tbody = document.getElementById("adminCandidateBody");
  if (!tbody) return;
  if (!election || election.candidateCount === 0) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:20px;">Chưa có ứng viên nào được đăng ký cho kỳ này.</td></tr>`;
    return;
  }
  const phase = getElectionPhase(election, isPaused);
  const rows = [];
  for (let i = 0; i < election.candidateCount; i++) {
    const c = await electionContract.getCandidate(election.id, i);
    const cName = c.name !== undefined ? c.name : (c[1] !== undefined ? c[1] : c[0]);
    const cCid = c.profileCid !== undefined ? c.profileCid : (c[2] !== undefined ? c[2] : c[1]);
    const cVotes = c.votes !== undefined ? c.votes : (c[3] !== undefined ? c[3] : c[2]);
    const votesRevealed = c.votesRevealed !== undefined ? c.votesRevealed : (c[4] !== undefined ? c[4] : true);
    const ipfsDisplay = formatIpfsLink(cCid);
    const votesDisplay = votesRevealed ? `<strong>${cVotes}</strong> phiếu` : `<span class="badge badge-warning" title="Bảo mật: Ẩn số phiếu chi tiết khi đang mở bầu cử">🔒 Đang ẩn phiếu</span>`;
    rows.push(`
      <tr>
        <td><strong>#${i}</strong></td>
        <td><div style="font-weight:600;">${cName}</div></td>
        <td>${ipfsDisplay}</td>
        <td>${votesDisplay}</td>
        <td><span class="badge ${phase.badgeClass}">${phase.label}</span></td>
      </tr>
    `);
  }
  tbody.innerHTML = rows.join("");
}

// ============================================================
// MÀN HÌNH BỎ PHIẾU CỦA CỔ ĐÔNG (VOTER SCREEN LOGIC)
// ============================================================
async function loadCandidatesAndVoting(election) {
  if (!election) return;

  const phase = getElectionPhase(election, isPaused);
  const isVotable = phase.label === 'Đang diễn ra' && !isPaused;
  const tbody = document.getElementById("candidateVotingBody");

  let hasVoted = false;
  let allowedVotes = 0;
  try {
    hasVoted = await electionContract.hasVotedCheck(election.id, currentAccountInfo.address);
    if (election.status >= STATUS_CONTRACT.VOTING) {
      try {
        allowedVotes = Number(await electionContract.votingPowerOf(election.id, currentAccountInfo.address));
      } catch (errPower) {
        console.warn("Lỗi đọc votingPowerOf on-chain:", errPower);
      }
    }
    // Nếu votingPowerOf trả về 0 (ví dụ do snapshot chưa kịp ghi nhận checkpoint hoặc phiên mô phỏng)
    if (allowedVotes === 0 && currentAccountInfo.balance > 0 && election.status < STATUS_CONTRACT.VOTING) {
      allowedVotes = currentAccountInfo.balance * election.seats;
    }
  } catch (e) {}

  // Đọc lịch sử bỏ phiếu đã lưu của ví cho kỳ bầu cử này
  const histKey = `voteHistory_${currentAccountInfo?.address?.toLowerCase()}`;
  const history = JSON.parse(localStorage.getItem(histKey) || "[]");
  const myVote = history.find(h => h.electionId === election.id);
  const myAllocatedTotal = myVote ? myVote.totalVotes : 0;

  // Thu thập danh sách ứng viên vào mảng cục bộ (tránh xung đột dữ liệu do nhiều tác vụ gọi đồng thời)
  const fetchedCandidates = [];
  for (let i = 0; i < election.candidateCount; i++) {
    const c = await electionContract.getCandidate(election.id, i);
    fetchedCandidates.push({ id: i, name: c[0], profileCid: c[1], votes: Number(c[2]) });
  }
  candidates = fetchedCandidates;

  const votedBadge = document.getElementById("votedStatusBadge");
  const submitBtn  = document.getElementById("btnSubmitVote");
  const blockedBox = document.getElementById("voterVoteBlockedBox");
  const voteDesc   = document.getElementById("voterVoteDesc");
  const receiptBox = document.getElementById("voterVoteReceiptBox");

  const isCancelled = phase.isCancelled || phase.label === 'Đã hủy vĩnh viễn';

  if (isCancelled) {
    if (votedBadge) { votedBadge.textContent = "Đã hủy vĩnh viễn"; votedBadge.className = "badge badge-danger"; }
    if (submitBtn)  { submitBtn.disabled = true; submitBtn.innerHTML = "Cuộc bầu cử đã bị hủy vĩnh viễn"; }
    if (receiptBox) { receiptBox.style.display = "none"; }
    if (blockedBox) {
      blockedBox.style.display = "flex";
      blockedBox.className = "status-info-box paused";
      const blockedTitle = document.getElementById("voterBlockedTitle");
      const blockedDesc  = document.getElementById("voterBlockedDesc");
      if (blockedTitle) blockedTitle.textContent = "Cuộc bầu cử đã bị hủy bỏ vĩnh viễn";
      if (blockedDesc)  blockedDesc.textContent  = phase.desc;
    }
    if (voteDesc) voteDesc.style.display = "none";
  } else if (hasVoted) {
    if (votedBadge) { votedBadge.textContent = "Đã bỏ phiếu"; votedBadge.className = "badge badge-success"; }
    if (submitBtn)  { submitBtn.disabled = true; submitBtn.innerHTML = "Bạn đã hoàn thành bỏ phiếu"; }
    if (blockedBox) { blockedBox.style.display = "none"; }
    if (voteDesc)   { voteDesc.style.display = "none"; }

    // Hiển thị Biên nhận bỏ phiếu on-chain
    if (receiptBox) {
      receiptBox.style.display = "block";
      const votesDisp = myAllocatedTotal > 0 ? myAllocatedTotal : allowedVotes;
      receiptBox.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
          <div>
            <div style="font-weight:700; color:#15803d; font-size:15px; display:flex; align-items:center; gap:6px;">
              <span>BẠN ĐÃ HOÀN THÀNH BỎ PHIẾU CHO KỲ NÀY</span>
            </div>
            <div style="font-size:13px; color:#166534; margin-top:4px;">
              Tổng số phiếu đã phân bổ: <strong style="font-size:14px; color:#15803d;">${votesDisp} / ${allowedVotes} phiếu</strong>
              ${myVote?.timestamp ? ` • Bỏ phiếu lúc: ${new Date(myVote.timestamp).toLocaleTimeString('vi-VN')} ${new Date(myVote.timestamp).toLocaleDateString('vi-VN')}` : ''}
            </div>
            ${myVote?.txHash ? `
              <div style="font-size:12px; margin-top:4px;">
                Mã xác thực on-chain: <a href="${SEPOLIA_EXPLORER_URL}/tx/${myVote.txHash}" target="_blank" rel="noopener noreferrer" style="color:#1d4ed8; font-weight:600; text-decoration:underline;">${myVote.txHash.substring(0, 12)}...${myVote.txHash.substring(56)} ↗️</a>
              </div>
            ` : ''}
          </div>
          <button type="button" class="btn btn-outline btn-sm" onclick="switchTab('voterHistoryTab', document.querySelector('[onclick*=\\'voterHistoryTab\\']'))" style="border-color:#16a34a; color:#15803d; font-weight:600;">
            Xem lịch sử bỏ phiếu
          </button>
        </div>
      `;
    }
  } else {
    if (receiptBox) receiptBox.style.display = "none";
    if (!isVotable) {
      if (votedBadge) {
        votedBadge.textContent = phase.label;
        votedBadge.className = `badge ${phase.badgeClass}`;
      }
      if (submitBtn)  { submitBtn.disabled = true; submitBtn.innerHTML = "Ký &amp; gửi phiếu bầu"; }
      if (blockedBox) {
        blockedBox.style.display = "flex";
        const blockedTitle = document.getElementById("voterBlockedTitle");
        const blockedDesc  = document.getElementById("voterBlockedDesc");
        blockedBox.className = `status-info-box ${phase.infoClass}`;
        if (blockedTitle) blockedTitle.textContent = `Không thể bỏ phiếu — ${phase.label}`;
        if (blockedDesc)  blockedDesc.textContent  = phase.desc;
      }
      if (voteDesc) voteDesc.style.display = "none";
    } else if (allowedVotes === 0) {
      if (votedBadge) { votedBadge.textContent = "0 phiếu tại snapshot"; votedBadge.className = "badge badge-danger"; }
      if (submitBtn)  { submitBtn.disabled = true; submitBtn.innerHTML = "Không có quyền biểu quyết kỳ này"; }
      if (blockedBox) {
        blockedBox.style.display = "flex";
        blockedBox.className = "status-info-box paused";
        setText("voterBlockedTitle", "Không có quyền biểu quyết tại kỳ này");
        const curBal = Number(currentAccountInfo?.balance || 0);
        if (curBal > 0) {
          setText("voterBlockedDesc", `Tài khoản hiện có ${curBal} CP, nhưng không sở hữu cổ phần tại thời điểm mở phiên (chốt snapshot block của kỳ bầu cử này). Phần ${curBal} CP được cấp sau khi mở phiên sẽ có hiệu lực đầy đủ ở các kỳ bầu cử tiếp theo.`);
        } else {
          setText("voterBlockedDesc", "Tài khoản không sở hữu cổ phần tại thời điểm chốt snapshot.");
        }
      }
      if (voteDesc) voteDesc.style.display = "none";
    } else {
      if (votedBadge) { votedBadge.textContent = "Chưa bỏ phiếu"; votedBadge.className = "badge badge-primary"; }
      if (submitBtn)  { submitBtn.disabled = false; submitBtn.innerHTML = "Ký &amp; gửi phiếu bầu"; }
      if (blockedBox) blockedBox.style.display = "none";
      if (voteDesc)   voteDesc.style.display = "";
    }
  }

  setText("totalAllowedVotes", allowedVotes);

  // Hiển thị thông báo minh bạch Snapshot nếu số cổ phần chốt khác số dư hiện tại của ví
  const snapNotice = document.getElementById("voterSnapshotNotice");
  if (snapNotice) {
    if (allowedVotes > 0 && election.seats > 0) {
      const snapShares = Math.floor(allowedVotes / election.seats);
      const curBal = Number(currentAccountInfo?.balance || 0);
      if (snapShares !== curBal) {
        snapNotice.style.display = "block";
        snapNotice.innerHTML = `
          <strong>Cơ chế Snapshot On-Chain (${escapeHtml(election.title)}):</strong><br>
          Quyền biểu quyết của kỳ này được chốt tại block mở phiên với <strong>${snapShares} CP</strong> 
          (= <strong>${snapShares} CP × ${election.seats} ghế = ${allowedVotes.toLocaleString()} phiếu</strong>).<br>
          Số dư ví hiện tại của bạn là <strong>${curBal} CP</strong>. 
          Phần <strong>${Math.abs(curBal - snapShares)} CP</strong> cấp thêm sau khi mở phiên sẽ có hiệu lực đầy đủ ở các kỳ bầu cử tiếp theo.
        `;
      } else {
        snapNotice.style.display = "none";
      }
    } else {
      snapNotice.style.display = "none";
    }
  }

  if (!tbody) return;
  if (fetchedCandidates.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:20px;">Chưa có ứng viên nào được đăng ký.</td></tr>`;
    calculateAllocatedVotes();
    return;
  }

  const disabled = hasVoted || !isVotable || allowedVotes === 0;
  tbody.innerHTML = fetchedCandidates.map(c => {
    const ipfsDisplay = formatIpfsLink(c.profileCid);

    // Tìm số phiếu mà cử tri này đã bầu cho ứng viên này (nếu đã bỏ phiếu)
    let userVotedAmount = 0;
    if (hasVoted && myVote && Array.isArray(myVote.candidates)) {
      const match = myVote.candidates.find(item => item.id === c.id);
      if (match) userVotedAmount = match.votes;
    }

    let voteColumnHtml = "";
    if (hasVoted) {
      voteColumnHtml = (userVotedAmount > 0)
        ? `<div style="font-size:14px; font-weight:700; color:#15803d; display:flex; align-items:center; gap:6px;">
             <span>Đã dồn: <strong>${userVotedAmount}</strong> phiếu</span>
           </div>`
        : `<span style="font-size:12.5px; color:var(--text-muted); font-style:italic;">-- 0 phiếu --</span>`;
    } else {
      voteColumnHtml = `
        <div style="display:flex;align-items:center;gap:8px;">
          <input type="number" class="form-input vote-input" data-candidate-id="${c.id}"
                 min="0" max="${allowedVotes}" value="0"
                 ${disabled ? "disabled" : ""}
                 oninput="calculateAllocatedVotes()">
          <span style="font-size:13px;color:var(--text-muted);">phiếu</span>
        </div>
      `;
    }

    return `
      <tr>
        <td><strong>#${c.id}</strong></td>
        <td>
          <div style="font-weight:600;color:#1e293b;">${c.name}</div>
          <div style="font-size:12px;color:var(--text-muted);">Ứng cử viên Hội đồng Quản trị</div>
        </td>
        <td>${ipfsDisplay}</td>
        <td><strong>${c.votes}</strong> phiếu</td>
        <td>${voteColumnHtml}</td>
      </tr>
    `;
  }).join("");

  if (hasVoted) {
    // Hiển thị chính xác tiến độ phiếu đã bầu
    const effectiveAllocated = myAllocatedTotal > 0 ? myAllocatedTotal : allowedVotes;
    const effectiveRemaining = Math.max(0, allowedVotes - effectiveAllocated);
    const pct = allowedVotes > 0 ? Math.min(100, Math.round((effectiveAllocated / allowedVotes) * 100)) : 100;

    setText("allocatedVotes", effectiveAllocated);
    setText("remainingVotes", effectiveRemaining);

    const fill = document.getElementById("voteProgressFill");
    if (fill) {
      fill.style.width = pct + "%";
      fill.className = "vote-progress-fill";
    }
    const remTextEl = document.getElementById("remainingVotesText");
    if (remTextEl) {
      remTextEl.innerHTML = `<span style="color:#15803d; font-weight:600;">✓ Bạn đã phân bổ thành công <strong>${effectiveAllocated} / ${allowedVotes}</strong> phiếu.</span>`;
    }
  } else {
    calculateAllocatedVotes();
  }
}

// ============================================================
// TÍNH TOÁN TIẾN ĐỘ DỒN PHIẾU
// ============================================================
function calculateAllocatedVotes() {
  const inputs = document.querySelectorAll(".vote-input");
  let totalAllocated = 0;
  inputs.forEach(inp => { totalAllocated += Number(inp.value) || 0; });

  const allowedVotes = Number(document.getElementById("totalAllowedVotes")?.textContent) || 0;
  const remaining = allowedVotes - totalAllocated;
  const pct = allowedVotes > 0 ? Math.min(100, Math.round((totalAllocated / allowedVotes) * 100)) : 0;

  setText("allocatedVotes", totalAllocated);
  setText("remainingVotes", Math.max(0, remaining));

  const fill = document.getElementById("voteProgressFill");
  if (fill) fill.style.width = pct + "%";

  const box       = document.getElementById("voteCalcBox");
  const remTextEl = document.getElementById("remainingVotesText");
  const submitBtn = document.getElementById("btnSubmitVote");

  if (allowedVotes <= 0) {
    if (box)  box.className = "vote-calc-box";
    if (fill) { fill.className = "vote-progress-fill"; fill.style.width = "0%"; }
    if (remTextEl) remTextEl.innerHTML = `<span style="color:var(--danger);font-weight:600;">Bạn có 0 phiếu biểu quyết tại kỳ này (do snapshot chốt 0 CP).</span>`;
    if (submitBtn) { submitBtn.disabled = true; submitBtn.innerHTML = "Không có quyền biểu quyết kỳ này"; }
    return;
  }

  if (totalAllocated > allowedVotes) {
    if (box)  box.className = "vote-calc-box exceeded";
    if (fill) fill.className = "vote-progress-fill exceeded";
    if (remTextEl) remTextEl.innerHTML = `<span style="color:var(--danger);font-weight:700;">Vượt quá ${Math.abs(remaining)} phiếu sở hữu! Smart contract sẽ từ chối giao dịch.</span>`;
    if (submitBtn) submitBtn.disabled = true;
  } else {
    if (box)  box.className = "vote-calc-box";
    if (fill) fill.className = "vote-progress-fill";
    if (remTextEl) remTextEl.innerHTML = `Còn lại: <strong>${remaining}</strong> phiếu có thể dồn`;
    const election = allElections.find(e => e.id === voterCurrentElectionId);
    const ph = election ? getElectionPhase(election, isPaused) : null;
    if (submitBtn) {
      if (totalAllocated > 0 && ph && ph.label === "Đang diễn ra" && !isPaused) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = "Ký &amp; gửi phiếu bầu";
      } else {
        submitBtn.disabled = true;
      }
    }
  }
}

function resetVotesForm() {
  document.querySelectorAll(".vote-input").forEach(i => (i.value = 0));
  calculateAllocatedVotes();
}

// ============================================================
// GỬI PHIẾU BẦU LÊN BLOCKCHAIN (SUBMIT VOTE)
// ============================================================
async function submitVote() {
  try {
    const inputs = document.querySelectorAll(".vote-input");
    const candidateIds = [], amounts = [];
    inputs.forEach(inp => {
      const amt = Number(inp.value) || 0;
      if (amt > 0) {
        candidateIds.push(Number(inp.dataset.candidateId));
        amounts.push(amt);
      }
    });

    if (candidateIds.length === 0) { showToast("Vui lòng nhập ít nhất 1 phiếu bầu!", "warning"); return; }
    const totalVotes = amounts.reduce((a, b) => a + b, 0);
    const maxVotes   = Number(document.getElementById("totalAllowedVotes")?.textContent || 0);

    if (maxVotes <= 0) {
      showToast("Bạn không có quyền biểu quyết tại kỳ này (0 phiếu tại thời điểm chốt snapshot)!", "danger");
      return;
    }
    if (totalVotes > maxVotes) {
      showToast("Tổng số phiếu dồn vượt quá số phiếu tối đa bạn sở hữu!", "danger");
      return;
    }

    const submitBtn = document.getElementById("btnSubmitVote");
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = "⏳ Đang gửi giao dịch ký lên Blockchain..."; }

    showToast("Đang gửi giao dịch bỏ phiếu lên blockchain...", "primary");
    const eid = voterCurrentElectionId;
    const tx  = await electionContract.vote(eid, candidateIds, amounts);
    addLog(`Đang gửi tx vote (Election #${eid}): ${tx.hash}`);

    await tx.wait(1);
    showToast(`✅ Bỏ phiếu thành công! Đã dồn ${totalVotes} phiếu cho ${candidateIds.length} ứng viên.`, "success");
    addLog(`Giao dịch vote thành công (tx: ${tx.hash})`);

    // Lưu lại Lịch sử bỏ phiếu của chính cổ đông này
    saveVoteHistory({
      electionId: eid,
      electionTitle: allElections.find(e => e.id === eid)?.title || `Cuộc bầu cử #${eid}`,
      timestamp: Date.now(),
      candidates: candidateIds.map((id, i) => ({
        id,
        name: candidates.find(c => c.id === id)?.name || `Ứng viên #${id}`,
        votes: amounts[i]
      })),
      totalVotes,
      txHash: tx.hash
    });

    await loadAllElections();
    loadVoteHistory();
  } catch (err) {
    console.error("Lỗi bỏ phiếu:", err);
    showToast("Bỏ phiếu thất bại: " + parseErrorMessage(err), "danger");
    const submitBtn = document.getElementById("btnSubmitVote");
    if (submitBtn) { submitBtn.disabled = false; submitBtn.innerHTML = "Ký &amp; gửi phiếu bầu"; }
  }
}

// ============================================================
// LỊCH SỬ BỎ PHIẾU CỦA CỔ ĐÔNG (VOTE HISTORY)
// ============================================================
function saveVoteHistory(record) {
  const key = `voteHistory_${currentAccountInfo.address.toLowerCase()}`;
  const history = JSON.parse(localStorage.getItem(key) || "[]");
  history.unshift(record);
  localStorage.setItem(key, JSON.stringify(history.slice(0, 100)));
}

// ============================================================
// HỖ TRỢ XÁC THỰC CỔ ĐÔNG TRÚNG CỬ THÀNH VIÊN HĐQT
// ============================================================

function isCandidateMatchingUser(candName, userAddress, userName) {
  if (!userAddress) return false;
  const userAddrLower = userAddress.toLowerCase();
  const candNameLower = String(candName || "").toLowerCase();

  // 1. Kiểm tra tiền tố và hậu tố địa chỉ ví trong chuỗi tên ứng viên (dạng [0x97dD...31D4])
  const prefix = userAddrLower.substring(2, 6);
  const suffix = userAddrLower.substring(38);
  if (candNameLower.includes(prefix) && candNameLower.includes(suffix)) {
    return true;
  }

  // 2. Kiểm tra nếu trong tên có chứa địa chỉ ví đầy đủ
  if (candNameLower.includes(userAddrLower)) {
    return true;
  }

  // 3. Kiểm tra họ tên theo danh bạ ví công ty
  if (userName && userName.length > 1) {
    const pureName = userName.toLowerCase().split("[")[0].trim();
    if (pureName && candNameLower.includes(pureName)) {
      return true;
    }
  }

  return false;
}

// Lấy danh sách tất cả các kỳ bầu cử mà người dùng hiện tại đã đắc cử HĐQT
async function getElectedBoardVictories() {
  if (!currentAccountInfo || !currentAccountInfo.address || !electionContract) return [];
  const userAddr = currentAccountInfo.address;
  const userName = currentAccountInfo.name;

  const wins = [];
  for (const election of allElections) {
    // Chỉ xét các kỳ đã kết thúc chính thức
    if (Number(election.status) !== STATUS_CONTRACT.CLOSED || !election.candidateCount || election.candidateCount === 0) {
      continue;
    }

    let winners = [];
    try {
      const res = await electionContract.getWinners(election.id);
      winners = res[0].map(Number);
    } catch {}

    let allCands = [];
    for (let i = 0; i < election.candidateCount; i++) {
      const c = await electionContract.getCandidate(election.id, i);
      allCands.push({ id: i, name: c[0], votes: Number(c[2]), profileCid: c[1] });
    }
    allCands.sort((a, b) => b.votes - a.votes);

    if (winners.length === 0) {
      winners = allCands.slice(0, election.seats).filter(c => c.votes > 0).map(c => c.id);
    }

    for (let rank = 0; rank < allCands.length; rank++) {
      const cand = allCands[rank];
      if (winners.includes(cand.id) && isCandidateMatchingUser(cand.name, userAddr, userName)) {
        wins.push({
          election,
          candidate: cand,
          rank: rank + 1,
          totalElected: winners.length
        });
        break;
      }
    }
  }
  return wins;
}

// Hiển thị khung thông tin và thống kê dành cho Ứng Cử Viên HĐQT (hoặc Cổ đông & Ứng viên)
async function renderCandidateDashboardSection() {
  const section = document.getElementById("voterCandidateSection");
  const candidateSidebarBtn = document.getElementById("voterCandidateSidebarBtn");
  const candidateQuickTile  = document.getElementById("voterCandidateHistoryTile");
  const candidateNoticeHist = document.getElementById("voterCandidateNoticeInHistory");

  const role = currentAccountInfo?.resolvedRole;
  const isCandidateRole = (role === "voter_candidate" || role === "candidate");
  
  const companyEntry = companyWallets.find(
    (w) => w.address && w.address.toLowerCase() === currentAccountInfo?.address?.toLowerCase()
  );
  const isCandidate = isCandidateRole || Boolean(companyEntry?.isCandidate || companyEntry?.role === "candidate" || companyEntry?.role === "voter_candidate");

  if (!isCandidate) {
    if (section) section.style.display = "none";
    if (candidateSidebarBtn) candidateSidebarBtn.style.display = "none";
    if (candidateQuickTile)  candidateQuickTile.style.display  = "none";
    if (candidateNoticeHist) candidateNoticeHist.style.display = "none";
    return;
  }

  // Hiển thị các nút truy cập chức năng ứng viên
  if (section) section.style.display = "block";
  if (candidateSidebarBtn) candidateSidebarBtn.style.display = "flex";
  if (candidateQuickTile)  candidateQuickTile.style.display  = "flex";
  if (candidateNoticeHist) candidateNoticeHist.style.display = "flex";

  const userAddr = currentAccountInfo?.address;
  const userName = currentAccountInfo?.name || companyEntry?.name || "";

  let totalVotesReceived = 0;
  let participatingCount = 0;
  let electedCount = 0;
  const participatingElections = [];

  for (const election of allElections) {
    if (!election.candidateCount || election.candidateCount === 0) continue;
    
    // Nạp toàn bộ ứng viên của kỳ để tính toán thứ hạng và số phiếu
    let allCands = [];
    if (electionContract) {
      try {
        for (let i = 0; i < election.candidateCount; i++) {
          const c = await electionContract.getCandidate(election.id, i);
          allCands.push({ id: i, name: c[0], profileCid: c[1], votes: Number(c[2]) });
        }
      } catch (err) {}
    }

    let foundCand = allCands.find(c => isCandidateMatchingUser(c.name, userAddr, userName));
    if (!foundCand && election.candidates && Array.isArray(election.candidates)) {
      foundCand = election.candidates.find(c => isCandidateMatchingUser(c.name, userAddr, userName));
      if (foundCand && allCands.length === 0) {
        allCands = [...election.candidates];
      }
    }

    if (foundCand) {
      participatingCount++;
      totalVotesReceived += Number(foundCand.votes || 0);
      const phase = getElectionPhase(election, isPaused);

      // Sắp xếp giảm dần theo số phiếu để xác định thứ hạng (ranking)
      allCands.sort((a, b) => b.votes - a.votes);
      const candRank = allCands.findIndex(c => c.id === foundCand.id) + 1;

      let isElected = false;
      const isClosed = Number(election.status) === STATUS_CONTRACT.CLOSED;
      const isVoting = Number(election.status) === STATUS_CONTRACT.VOTING;
      const isCancelled = Number(election.status) === STATUS_CONTRACT.CANCELLED;

      if (isClosed) {
        let winners = [];
        try {
          const res = await electionContract.getWinners(election.id);
          winners = res[0].map(Number);
        } catch (e) {}

        if (winners.length === 0) {
          winners = allCands.slice(0, election.seats).filter(c => c.votes > 0).map(c => c.id);
        }

        if (winners.includes(Number(foundCand.id))) {
          isElected = true;
          electedCount++;
        }
      }

      let resultType = 'draft';
      let resultBadgeHtml = '';
      let resultDetailText = '';

      if (isCancelled) {
        resultType = 'cancelled';
        resultBadgeHtml = '<span class="badge badge-cand-cancelled">⛔ ĐÃ HỦY VĨNH VIỄN</span>';
        resultDetailText = 'Kỳ bầu cử đã bị hủy bỏ bởi Quản trị viên';
      } else if (isClosed) {
        if (isElected) {
          resultType = 'elected';
          resultBadgeHtml = `<span class="badge badge-cand-elected">🏆 ĐẮC CỬ HĐQT</span>`;
          resultDetailText = `Trúng cử HĐQT • Hạng #${candRank}/${allCands.length} (Số ghế cần bầu: ${election.seats})`;
        } else {
          resultType = 'not_elected';
          resultBadgeHtml = `<span class="badge badge-cand-not-elected">❌ KHÔNG TRÚNG CỬ</span>`;
          resultDetailText = `Không đủ phiếu đắc cử • Hạng #${candRank}/${allCands.length} (Cần top ${election.seats} ghế)`;
        }
      } else if (isVoting) {
        resultType = 'running';
        resultBadgeHtml = `<span class="badge badge-cand-running">🟢 ĐANG TRANH CỬ</span>`;
        resultDetailText = `Đang mở bỏ phiếu • Hạng tạm thời: #${candRank}/${allCands.length} (${foundCand.votes} phiếu)`;
      } else {
        resultType = 'draft';
        resultBadgeHtml = `<span class="badge badge-secondary">${isPaused ? '⏸️ TẠM DỪNG' : '📝 CHƯA MỞ'}</span>`;
        resultDetailText = isPaused ? 'Kỳ bầu cử đang tạm dừng' : 'Chưa mở phiên bỏ phiếu';
      }

      participatingElections.push({
        election,
        phase,
        candidate: foundCand,
        allCands,
        candRank,
        isElected,
        resultType,
        resultBadgeHtml,
        resultDetailText
      });
    }
  }

  // Lưu trữ dữ liệu lịch sử ứng cử để phục vụ lọc tìm kiếm
  window.candidateHistoryData = participatingElections;

  const closedCount = participatingElections.filter(p => Number(p.election.status) === STATUS_CONTRACT.CLOSED).length;
  const electedRate = closedCount > 0 ? Math.round((electedCount / closedCount) * 100) : 0;

  // 1. Cập nhật Thống kê trên Quản lý chung (voterOverviewTab)
  const statsSummaryEl = document.getElementById("candidateLiveStatsSummary");
  if (statsSummaryEl) {
    statsSummaryEl.innerHTML = `
      <div style="background:#fff; border:1px solid #ddd6fe; border-radius:8px; padding:6px 14px; text-align:center; box-shadow:0 1px 4px rgba(139,92,246,0.06);">
        <div style="font-size:11px; color:#6b21a8; font-weight:700;">TỔNG PHIẾU NHẬN ĐƯỢC</div>
        <div style="font-size:20px; font-weight:800; color:#7c3aed;">${totalVotesReceived.toLocaleString()}</div>
      </div>
      <div style="background:#fff; border:1px solid #ddd6fe; border-radius:8px; padding:6px 14px; text-align:center; box-shadow:0 1px 4px rgba(139,92,246,0.06);">
        <div style="font-size:11px; color:#6b21a8; font-weight:700;">KỲ THAM GIA</div>
        <div style="font-size:20px; font-weight:800; color:#2563eb;">${participatingCount}</div>
      </div>
      <div style="background:#fff; border:1px solid #ddd6fe; border-radius:8px; padding:6px 14px; text-align:center; box-shadow:0 1px 4px rgba(139,92,246,0.06);">
        <div style="font-size:11px; color:#6b21a8; font-weight:700;">SỐ KỲ ĐẮC CỬ HĐQT</div>
        <div style="font-size:20px; font-weight:800; color:#16a34a;">${electedCount}</div>
      </div>
    `;
  }

  // 2. Cập nhật Danh sách tóm tắt trên Quản lý chung (voterOverviewTab)
  const listEl = document.getElementById("candidateParticipatingElections");
  if (listEl) {
    const openRegElections = (allElections || []).filter(e => {
      if (Number(e.status) !== STATUS_CONTRACT.REGISTRATION) return false;
      const nowSec = Math.floor(Date.now() / 1000);
      if (Number(e.startTime) > 0 && nowSec >= Number(e.startTime) && Number(e.candidateCount) < Number(e.seats)) return false;
      return !participatingElections.some(p => Number(p.election.id) === Number(e.id));
    });
    const selfRegHtml = openRegElections.length > 0 ? `
      <div style="margin-bottom:12px; padding:10px 14px; background:#f0fdf4; border:1px solid #bbf7d0; border-radius:8px;">
        <div style="font-size:12.5px; font-weight:700; color:#166534; margin-bottom:6px;">🙋 Các kỳ bầu cử đang mở đăng ký tự ứng cử:</div>
        <div style="display:flex; flex-direction:column; gap:6px;">
          ${openRegElections.map(e => `
            <div style="display:flex; justify-content:space-between; align-items:center; background:#fff; border:1px solid #dcfce7; border-radius:6px; padding:6px 10px; gap:8px; flex-wrap:wrap;">
              <span style="font-size:12.5px; font-weight:600;">Kỳ #${e.id}: ${escapeHtml(e.title)} (${Number(e.electionType) === 0 ? "Nhiệm kỳ chính" : "Bổ sung"})</span>
              <button type="button" class="btn btn-success btn-sm" onclick="selfRegisterForElection(${e.id})" style="font-size:11.5px; padding:3px 10px;">
                ✍️ Tự Ứng Cử Ngay
              </button>
            </div>
          `).join("")}
        </div>
      </div>
    ` : "";

    if (participatingElections.length === 0) {
      listEl.innerHTML = selfRegHtml + `
        <div style="font-size:13px; color:#6b21a8; background:#fff; border:1px dashed #d8b4fe; border-radius:8px; padding:12px 16px;">
          💡 <strong>Thông báo quyền ứng cử:</strong> Bạn đã được Ban Quản Trị cấp quyền Ứng viên HĐQT hợp lệ. Bạn có thể tự bấm ứng cử ở trên hoặc đợi Admin nạp vào kỳ bầu cử.
        </div>
      `;
    } else {
      listEl.innerHTML = selfRegHtml + `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; flex-wrap:wrap; gap:8px;">
          <div style="font-size:13px; font-weight:700; color:#581c87;">
            📋 Danh sách các kỳ bạn tham gia ứng cử HĐQT (${participatingElections.length} kỳ):
          </div>
          <button type="button" class="btn btn-outline btn-sm" onclick="switchTab('voterCandidateHistoryTab', document.getElementById('voterCandidateSidebarBtn'))" style="border-color:#8b5cf6; color:#7c3aed; font-size:11.5px; padding:2px 10px; background:#fff; font-weight:700;">
            Xem chi tiết kiểm phiếu &amp; bảng điểm →
          </button>
        </div>
        <div style="display:flex; flex-direction:column; gap:8px;">
          ${participatingElections.map(item => `
            <div style="display:flex; justify-content:space-between; align-items:center; background:#fff; border:1px solid #e9d5ff; border-radius:8px; padding:10px 14px; flex-wrap:wrap; gap:8px;">
              <div style="min-width:220px; flex:1;">
                <strong style="color:#4c1d95; font-size:13.5px;">Kỳ #${item.election.id}: ${escapeHtml(item.election.title)}</strong>
                <div style="font-size:12px; color:#64748b; margin-top:2px;">
                  Hồ sơ: <strong>${escapeHtml(item.candidate.name)}</strong> • Số ghế: <strong>${item.election.seats}</strong> • ${item.resultDetailText}
                </div>
              </div>
              <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                <span class="badge ${item.phase.className}" style="font-size:11.5px;">${item.phase.label}</span>
                <span style="font-size:13px; font-weight:800; color:#7c3aed; background:#f5f3ff; border:1px solid #ddd6fe; border-radius:6px; padding:3px 10px;">
                  🗳️ ${Number(item.candidate.votes).toLocaleString()} phiếu
                </span>
                ${item.resultBadgeHtml}
                <button type="button" class="btn btn-outline btn-sm" onclick="openElectionScoreboardModal(${item.election.id})" style="font-size:11.5px; padding:3px 8px; font-weight:600;" title="Xem bảng điểm và kiểm phiếu trực tiếp kỳ này">
                  📊 Bảng điểm
                </button>
              </div>
            </div>
          `).join("")}
        </div>
      `;
    }
  }

  // 3. Cập nhật Thống kê & Danh sách chi tiết tại Tab Lịch Sử Ứng Cử (voterCandidateHistoryTab)
  const totalVotesTabEl = document.getElementById("candTabTotalVotes");
  if (totalVotesTabEl) totalVotesTabEl.textContent = `${totalVotesReceived.toLocaleString()} Phiếu`;

  const totalPartTabEl = document.getElementById("candTabTotalParticipating");
  if (totalPartTabEl) totalPartTabEl.textContent = `${participatingCount} Kỳ`;

  const totalElectedTabEl = document.getElementById("candTabTotalElected");
  if (totalElectedTabEl) totalElectedTabEl.textContent = `${electedCount} Kỳ`;

  const electedRateTabEl = document.getElementById("candTabElectedRate");
  if (electedRateTabEl) electedRateTabEl.textContent = `${electedRate}%`;

  const filterSelect = document.getElementById("candFilterStatus");
  const currentFilter = filterSelect ? filterSelect.value : "all";
  if (currentFilter && currentFilter !== "all") {
    filterCandidateElectionList(currentFilter);
  } else {
    renderCandidateHistoryCards(participatingElections);
  }
}

// Render danh sách các thẻ cuộc bầu cử tại Tab Lịch Sử Ứng Cử
function renderCandidateHistoryCards(list) {
  const container = document.getElementById("candidateElectionHistoryList");
  if (!container) return;

  if (!list || list.length === 0) {
    container.innerHTML = `
      <div style="text-align:center; padding:36px 20px; color:var(--text-muted); background:#f8fafc; border-radius:8px; border:1px dashed #cbd5e1;">
        <div style="font-size:32px; margin-bottom:8px;">🗳️</div>
        <div style="font-size:14px; font-weight:700; color:#334155;">Chưa có dữ liệu ứng cử nào phù hợp</div>
        <div style="font-size:12.5px; margin-top:4px;">Khi bạn được thêm vào danh sách ứng cử viên của kỳ bầu cử, dữ liệu và số phiếu sẽ hiển thị tại đây.</div>
      </div>
    `;
    return;
  }

  container.innerHTML = list.map(item => {
    let cardClass = "cand-history-card";
    if (item.resultType === "elected") cardClass += " card-elected";
    else if (item.resultType === "running") cardClass += " card-running";
    else if (item.resultType === "cancelled") cardClass += " card-cancelled";
    else if (item.resultType === "not_elected") cardClass += " card-not-elected";

    const isVoting = Number(item.election.status) === STATUS_CONTRACT.VOTING && !isPaused;

    return `
      <div class="${cardClass}">
        <div class="cand-history-info">
          <div class="cand-history-title-wrap">
            <span class="cand-history-title">Kỳ #${item.election.id}: ${escapeHtml(item.election.title)}</span>
            <span class="badge ${item.phase.className}" style="font-size:11px;">${item.phase.label}</span>
          </div>
          <div class="cand-history-sub">
            <span>Hồ sơ ứng viên: <strong style="color:#1e293b;">${escapeHtml(item.candidate.name)}</strong></span>
            <span>•</span>
            <span>Số ghế cần bầu: <strong style="color:#1e293b;">${item.election.seats} ghế</strong></span>
            <span>•</span>
            <span>Xếp hạng: <strong style="color:#4c1d95;">Hạng #${item.candRank} / ${item.allCands.length}</strong></span>
          </div>
          <div style="font-size:12px; color:#64748b; margin-top:3px;">
            ${item.resultDetailText}
          </div>
        </div>

        <div class="cand-history-metrics">
          <div class="cand-votes-highlight">
            <span>🗳️</span>
            <span>${Number(item.candidate.votes).toLocaleString()}</span>
            <span style="font-size:11px; font-weight:600; color:#6b21a8;">phiếu</span>
          </div>

          <div>
            ${item.resultBadgeHtml}
          </div>

          <div style="display:flex; align-items:center; gap:6px;">
            <button type="button" class="btn btn-outline btn-sm" onclick="openElectionScoreboardModal(${item.election.id})" style="font-weight:600; font-size:12px; padding:6px 12px; background:#fff;" title="Xem bảng điểm xếp hạng và chi tiết kiểm phiếu">
              📊 Bảng điểm
            </button>
            ${isVoting ? `
              <button type="button" class="btn btn-primary btn-sm" onclick="goToVoteElection(${item.election.id})" style="font-weight:700; font-size:12px; padding:6px 12px; background:#16a34a; border-color:#15803d;" title="Đi đến màn hình bỏ phiếu bầu dồn">
                Bỏ phiếu kỳ này
              </button>
            ` : ''}
          </div>
        </div>
      </div>
    `;
  }).join("");
}

// Bộ lọc trạng thái tại Tab Lịch Sử Ứng Cử
function filterCandidateElectionList(filterStatus) {
  if (!window.candidateHistoryData) return;
  if (!filterStatus || filterStatus === "all") {
    renderCandidateHistoryCards(window.candidateHistoryData);
    return;
  }
  const filtered = window.candidateHistoryData.filter(item => item.resultType === filterStatus);
  renderCandidateHistoryCards(filtered);
}

// Chuyển hướng nhanh đến kỳ bầu cử để bỏ phiếu bầu dồn
async function goToVoteElection(id) {
  const tabBtn = document.querySelector("#voterSidebarTabs button[onclick*='voterVotingTab']");
  if (tabBtn) switchTab('voterVotingTab', tabBtn);
  const select = document.getElementById("voterElectionSelect");
  if (select) {
    select.value = id;
    if (typeof voterSelectElection === 'function') {
      await voterSelectElection(id);
    }
  }
}

// Hiển thị banner thông báo chúc mừng trúng cử thành viên HĐQT cho cổ đông
async function checkAndRenderElectedShareholderNotice() {
  const banner = document.getElementById("voterElectedNoticeBanner");
  if (!banner) return;

  const role = currentAccountInfo?.resolvedRole;
  const isVoterOrCandidate = (role === "voter" || role === "voter_candidate" || role === "candidate");
  if (!currentAccountInfo || !isVoterOrCandidate) {
    banner.style.display = "none";
    banner.innerHTML = "";
    return;
  }

  const wins = await getElectedBoardVictories();
  if (wins.length === 0) {
    banner.style.display = "none";
    banner.innerHTML = "";
    return;
  }

  banner.style.display = "block";
  banner.innerHTML = wins.map(w => `
    <div style="background: linear-gradient(135deg, #fefce8 0%, #fef3c7 100%); border: 2px solid #f59e0b; border-radius: 12px; padding: 16px 20px; margin-bottom: 14px; box-shadow: 0 4px 16px rgba(245, 158, 11, 0.15); position: relative;">
      <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px;">
        <div style="display: flex; align-items: center; gap: 14px;">
          <div>
            <div style="font-size: 16px; font-weight: 800; color: #92400e; display: flex; align-items: center; gap: 6px;">
              <span>CHÚC MỪNG BẠN ĐÃ TRÚNG CỬ THÀNH VIÊN HỘI ĐỒNG QUẢN TRỊ!</span>
            </div>
            <div style="font-size: 13px; color: #78350f; margin-top: 3px; line-height: 1.5;">
              Bạn đã chính thức đắc cử tại <strong>Kỳ #${w.election.id} ("${escapeHtml(w.election.title)}")</strong> với <strong>${w.candidate.votes} phiếu bầu</strong> (Hạng #${w.rank})! Quyết định có hiệu lực pháp lý chính thức theo Đại hội đồng Cổ đông.
            </div>
          </div>
        </div>
        <button type="button" class="btn btn-warning" onclick="openElectionScoreboardModal(${w.election.id})" style="font-weight: 700; background: #f59e0b; border-color: #d97706; color: #fff; box-shadow: 0 2px 8px rgba(217,119,6,0.25);">
          Xem bảng điểm kỳ #${w.election.id}
        </button>
      </div>
    </div>
  `).join("");
}

// Cập nhật hàm tải lịch sử bỏ phiếu và lịch sử trúng cử của cổ đông
async function loadVoteHistory() {
  const container = document.getElementById("voteHistoryContainer");
  if (!container) return;

  const wins = await getElectedBoardVictories();
  const key = `voteHistory_${currentAccountInfo?.address?.toLowerCase()}`;
  const history = JSON.parse(localStorage.getItem(key) || "[]");

  let victoriesHtml = "";
  if (wins.length > 0) {
    victoriesHtml = `
      <div style="background: linear-gradient(135deg, #fefce8 0%, #fef3c7 100%); border: 2px solid #f59e0b; border-radius: 12px; padding: 16px 20px; margin-bottom: 22px; box-shadow: 0 4px 14px rgba(245,158,11,0.12);">
        <div style="font-size: 15.5px; font-weight: 800; color: #92400e; margin-bottom: 6px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px;">
          <div style="display: flex; align-items: center; gap: 8px;">
            <span>KẾT QUẢ ĐẮC CỬ HỘI ĐỒNG QUẢN TRỊ CỦA BẠN (${wins.length} KỲ TRÚNG CỬ)</span>
          </div>
          <span style="font-size: 12px; font-weight: 700; color: #b45309; background: #fff; border: 1px solid #fde68a; padding: 3px 10px; border-radius: 20px;">
            Thành viên HĐQT Chính thức
          </span>
        </div>
        <p style="font-size: 12.5px; color: #78350f; margin-bottom: 12px; line-height: 1.5;">
          Xin chúc mừng! Bạn đã trúng cử thành viên Hội đồng Quản trị qua cơ chế bầu dồn on-chain tại các kỳ bầu cử sau:
        </p>
        <div style="display: flex; flex-direction: column; gap: 8px;">
          ${wins.map(w => `
            <div style="display: flex; align-items: center; justify-content: space-between; background: #fff; border: 1px solid #fde68a; border-radius: 8px; padding: 10px 14px; flex-wrap: wrap; gap: 10px;">
              <div>
                <div style="font-weight: 800; color: #0f172a; font-size: 14px;">
                  Kỳ #${w.election.id}: ${escapeHtml(w.election.title)} (${w.election.seats} ghế HĐQT)
                </div>
                <div style="font-size: 12px; color: #64748b; margin-top: 2px;">
                  Tên ứng viên: <strong>${escapeHtml(w.candidate.name)}</strong> • Xếp hạng: <strong>Hạng #${w.rank}</strong> • Ngày chốt kết quả: ${w.election.endTime > 0 ? new Date(w.election.endTime * 1000).toLocaleDateString('vi-VN') : '--'}
                </div>
              </div>
              <div style="display: flex; align-items: center; gap: 12px;">
                <div style="text-align: right;">
                  <div style="font-size: 15px; font-weight: 800; color: #059669;">${w.candidate.votes} phiếu</div>
                  <div style="font-size: 11px; font-weight: 700; color: #92400e;">ĐẮC CỬ HĐQT</div>
                </div>
                <button type="button" class="btn btn-outline btn-sm" onclick="openElectionScoreboardModal(${w.election.id})" style="border-color: #f59e0b; color: #b45309; font-weight: 700;">
                  Xem bảng điểm
                </button>
              </div>
            </div>
          `).join("")}
        </div>
      </div>
    `;
  }

  if (history.length === 0 && wins.length === 0) {
    container.innerHTML = `
      <div class="history-empty">
        <div>Chưa có lịch sử bỏ phiếu hoặc đắc cử nào cho ví này. Hãy tham gia bỏ phiếu để đối chiếu!</div>
      </div>`;
    return;
  }

  let tableHtml = "";
  if (history.length > 0) {
    const rows = history.map(h => {
      const date = new Date(h.timestamp).toLocaleString("vi-VN");
      const chips = h.candidates.map(c =>
        `<span class="vote-candidate-chip">${c.name}: ${c.votes} phiếu</span>`
      ).join("");
      const shortHash = h.txHash ? h.txHash.substring(0, 10) + "..." + h.txHash.substring(58) : "--";
      return `
        <tr>
          <td><strong>#${h.electionId}</strong><div style="font-size:11px;color:var(--text-muted);">${h.electionTitle}</div></td>
          <td><div style="max-width:300px;">${chips}</div></td>
          <td><strong style="color:var(--primary); font-size:15px;">${h.totalVotes}</strong> phiếu</td>
          <td>
            ${h.txHash
              ? `<a class="tx-link" href="javascript:void(0)" onclick="copyToClipboard('${h.txHash}')" title="Sao chép toàn bộ Transaction Hash: ${h.txHash}">${shortHash} Copy</a>`
              : "--"
            }
          </td>
          <td style="font-size:12px;color:var(--text-muted);">${date}</td>
        </tr>
      `;
    }).join("");

    tableHtml = `
      <div style="font-weight: 700; font-size: 14px; color: #0f172a; margin-bottom: 8px;">
        Lịch sử bỏ phiếu
      </div>
      <div class="table-container">
        <table>
          <thead>
            <tr>
              <th>Cuộc bầu cử</th>
              <th>Ứng viên đã dồn phiếu</th>
              <th>Tổng phiếu dồn</th>
              <th>Mã băm giao dịch (TX Hash)</th>
              <th>Thời gian bỏ phiếu</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <p style="font-size:12px;color:var(--text-muted);margin-top:10px;">
        Dữ liệu đối chiếu được lưu theo địa chỉ ví. Chọn <strong>Copy</strong> để lấy mã giao dịch và tra cứu trên blockchain.
      </p>
    `;
  }

  container.innerHTML = victoriesHtml + tableHtml;
}

// ============================================================
// CỬA SỔ CON XEM CHI TIẾT BẢNG ĐIỂM & KẾT QUẢ KỲ BẦU CỬ (POPUP SCOREBOARD)
// ============================================================

async function openElectionScoreboardModal(electionId) {
  const eid = Number(electionId);
  const modal = document.getElementById("modalElectionScoreboard");
  if (!modal) return;
  modal.style.display = "flex";

  const election = allElections.find(e => e.id === eid) || await loadSingleElection(eid);
  if (!election) {
    showToast("Không tìm thấy thông tin cuộc bầu cử!", "danger");
    return;
  }

  const phase = getElectionPhase(election, isPaused);
  setText("scoreboardModalTitle", `Bảng điểm & kết quả: ${election.title} (Kỳ #${election.id})`);
  setText("scoreboardModalSubtitle", `Trạng thái: ${phase.label} • Tổ chức bởi Ban Quản Trị Công Ty`);

  const badgeEl = document.getElementById("scoreboardPhaseBadge");
  if (badgeEl) {
    badgeEl.innerHTML = `<span class="badge ${phase.badgeClass}">${phase.icon} ${phase.label}</span>`;
  }

  setText("sbSeats", `${election.seats} ghế HĐQT`);
  setText("sbSnapshotBlock", election.snapshotBlock > 0 ? `#${election.snapshotBlock}` : "Chưa chốt snapshot");
  setText("sbCandidateCount", `${election.candidateCount} ứng viên`);
  setText("sbStartTime", election.startTime > 0 ? new Date(election.startTime * 1000).toLocaleString("vi-VN") : "Ngay khi mở");
  setText("sbEndTime", election.endTime > 0 ? new Date(election.endTime * 1000).toLocaleString("vi-VN") : "--");

  const tbody = document.getElementById("scoreboardTableBody");
  const winnersCard = document.getElementById("scoreboardWinnersCard");
  const tiedNotice = document.getElementById("scoreboardTiedNotice");

  if (election.candidateCount === 0) {
    if (tbody) tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--text-muted);">Chưa có ứng viên nào cho kỳ này.</td></tr>`;
    if (winnersCard) winnersCard.style.display = "none";
    setText("sbTotalVotes", "0 phiếu");
    return;
  }

  // Nạp ứng viên on-chain
  let all = [], totalAllVotes = 0;
  for (let i = 0; i < election.candidateCount; i++) {
    const c = await electionContract.getCandidate(election.id, i);
    const v = Number(c[2]);
    totalAllVotes += v;
    all.push({ id: i, name: c[0], profileCid: c[1], votes: v });
  }

  setText("sbTotalVotes", `${totalAllVotes} phiếu`);

  let winners = [], isTied = false;
  if (election.status === STATUS_CONTRACT.CLOSED) {
    try {
      const res = await electionContract.getWinners(election.id);
      winners = res[0].map(Number);
      isTied  = res[1];
    } catch {}
  }

  if (tiedNotice) tiedNotice.style.display = isTied ? "inline-block" : "none";

  all.sort((a, b) => b.votes - a.votes);

  // Nếu đã kết thúc mà winners rỗng thì lấy top seats có votes > 0
  if (winners.length === 0 && election.status === STATUS_CONTRACT.CLOSED) {
    winners = all.slice(0, election.seats).filter(c => c.votes > 0).map(c => c.id);
  }

  // Render Golden Winners Card nếu kỳ đã kết thúc
  if (winnersCard) {
    if (election.status === STATUS_CONTRACT.CLOSED && winners.length > 0) {
      winnersCard.style.display = "block";
      const winnerCands = all.filter(c => winners.includes(c.id));
      winnersCard.innerHTML = `
        <div style="background: linear-gradient(135deg, #fefce8 0%, #fef3c7 100%); border: 2px solid #f59e0b; border-radius: 10px; padding: 14px 18px; box-shadow: 0 4px 12px rgba(245,158,11,0.12);">
          <div style="font-weight: 800; font-size: 14.5px; color: #92400e; margin-bottom: 8px; display: flex; align-items: center; gap: 8px;">
            <span>DANH SÁCH THÀNH VIÊN TRÚNG CỬ HỘI ĐỒNG QUẢN TRỊ (${winnerCands.length}/${election.seats} GHẾ)</span>
          </div>
          <div style="font-size: 12.5px; color: #78350f; margin-bottom: 10px; line-height: 1.4;">
            Căn cứ quy chế bầu dồn (Điều 148 Luật Doanh nghiệp), các ứng viên sau đã đạt đủ số phiếu và chính thức đắc cử:
          </div>
          <div style="display: flex; flex-direction: column; gap: 6px;">
            ${winnerCands.map((w, idx) => `
              <div style="display: flex; align-items: center; justify-content: space-between; background: #fff; border: 1px solid #fde68a; border-radius: 6px; padding: 8px 12px;">
                <div style="display: flex; align-items: center; gap: 10px;">
                  <span style="font-size: 13px; font-weight:700;">#${idx + 1}</span>
                  <div>
                    <strong style="color: #0f172a; font-size: 13.5px;">${escapeHtml(w.name)}</strong>
                    <div style="font-size: 11px; color: #64748b;">Mã ID #${w.id}</div>
                  </div>
                </div>
                <div style="text-align: right;">
                  <span style="font-weight: 800; color: #059669; font-size: 14px;">${w.votes} phiếu</span>
                  <div style="font-size: 11px; color: #92400e; font-weight: 700;">ĐẮC CỬ HĐQT</div>
                </div>
              </div>
            `).join("")}
          </div>
        </div>
      `;
    } else if (phase.isCancelled) {
      winnersCard.style.display = "block";
      winnersCard.innerHTML = `
        <div style="background: #fff1f2; border: 1.5px solid #f43f5e; border-radius: 10px; padding: 12px 16px; color: #9f1239; font-size: 13px; line-height: 1.5;">
          <strong>Kỳ bầu cử đã bị hủy vĩnh viễn:</strong> Toàn bộ kết quả và phiếu bầu của kỳ này đã bị vô hiệu hóa.
        </div>
      `;
    } else {
      winnersCard.style.display = "none";
    }
  }

  // Render bảng xếp hạng chi tiết
  if (tbody) {
    tbody.innerHTML = all.map((cand, rank) => {
      const isWinner = winners.includes(cand.id) || (election.status !== STATUS_CONTRACT.CLOSED && rank < election.seats && cand.votes > 0);
      const pct = totalAllVotes > 0 ? Math.round((cand.votes / totalAllVotes) * 100) : 0;
      let statusBadge;
      if (election.status === STATUS_CONTRACT.CLOSED && winners.includes(cand.id)) {
        statusBadge = `<span class="badge badge-success">Đắc cử HĐQT</span>`;
      } else if (election.status === STATUS_CONTRACT.CLOSED) {
        statusBadge = `<span class="badge badge-secondary">Không đắc cử</span>`;
      } else if (election.status === STATUS_CONTRACT.VOTING && rank < election.seats && cand.votes > 0) {
        statusBadge = `<span class="badge badge-primary">Tạm dẫn đầu</span>`;
      } else {
        statusBadge = `<span class="badge badge-secondary">Đang tranh cử</span>`;
      }

      const ipfsDisplay = formatIpfsLink(cand.profileCid);
      const rankIcon = `#${rank + 1}`;
      return `
        <tr>
          <td><strong>${rankIcon}</strong></td>
          <td>
            <div style="font-weight:700; color:#0f172a;">${escapeHtml(cand.name)}</div>
            <div style="font-size:11px; color:#64748b;">Mã ID #${cand.id}</div>
          </td>
          <td>${ipfsDisplay}</td>
          <td><span style="font-size:16px; font-weight:800; color:#2563eb;">${cand.votes}</span> phiếu</td>
          <td style="min-width:130px;">
            <div style="display:flex; align-items:center; gap:6px;">
              <div style="flex:1; height:8px; background:#e2e8f0; border-radius:4px; overflow:hidden;">
                <div style="height:100%; width:${pct}%; background:${isWinner ? "#10b981" : "#3b82f6"}; transition:width 0.5s;"></div>
              </div>
              <span style="font-size:12px; font-weight:700; min-width:30px;">${pct}%</span>
            </div>
          </td>
          <td>${statusBadge}</td>
        </tr>
      `;
    }).join("");
  }
}

function closeElectionScoreboardModal() {
  const modal = document.getElementById("modalElectionScoreboard");
  if (modal) modal.style.display = "none";
}

function copyToClipboard(text) {
  navigator.clipboard.writeText(text).then(() => showToast("Đã copy Transaction Hash!", "success")).catch(() => {});
}

// ============================================================
// KẾT QUẢ VÀ BẢNG XẾP HẠNG (RESULTS)
// ============================================================
async function loadResults(forcedEid) {
  const sel = document.getElementById("adminResultsElectionSelect");
  let eid = forcedEid || currentResultsElectionId;
  if (!eid && sel && sel.value) {
    eid = Number(sel.value);
  }
  if (!eid) {
    // Ưu tiên kỳ đang diễn ra hoặc kỳ có ID nhỏ nhất nếu chưa chọn
    const activeEl = allElections.find(e => e.status === STATUS_CONTRACT.VOTING);
    eid = activeEl ? activeEl.id : (currentElectionId || voterCurrentElectionId || (allElections.length > 0 ? allElections[0].id : null));
  }
  if (!eid) return;

  currentResultsElectionId = Number(eid);
  if (sel && sel.value !== String(eid)) {
    sel.value = String(eid);
  }

  const election = allElections.find(e => e.id === Number(eid)) || await loadSingleElection(Number(eid));
  if (!election) return;

  const phase = getElectionPhase(election, isPaused);

  // Cập nhật Header thông tin kỳ bầu cử ở trên bảng xếp hạng
  setText("adminResultsElectionTitle", `#${election.id} — ${election.title}`);
  const badgeEl = document.getElementById("adminResultsElectionBadge");
  if (badgeEl) {
    badgeEl.innerHTML = `<span class="badge ${phase.badgeClass}">${phase.icon} ${phase.label}</span>`;
  }
  const endStr = election.endTime > 0 ? new Date(election.endTime * 1000).toLocaleString("vi-VN") : "Ngay khi mở";
  const snapStr = election.snapshotBlock > 0 ? `Block #${election.snapshotBlock}` : "Chưa chốt snapshot";
  setText("adminResultsElectionMeta", `Ghế cần bầu: ${election.seats} ghế • Ứng viên: ${election.candidateCount} người • Snapshot: ${snapStr} • Hạn chót: ${endStr}`);

  const tbody = document.getElementById("resultsTableBody");
  if (!tbody) return;

  if (election.candidateCount === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:20px;">Chưa có ứng viên nào cho kỳ #${election.id}.</td></tr>`;
    return;
  }

  let all = [], totalAllVotes = 0;
  for (let i = 0; i < election.candidateCount; i++) {
    const c = await electionContract.getCandidate(election.id, i);
    const v = Number(c[2]);
    totalAllVotes += v;
    all.push({ id: i, name: c[0], profileCid: c[1], votes: v });
  }

  let winners = [], isTied = false;
  if (election.status === STATUS_CONTRACT.CLOSED) {
    try {
      const res = await electionContract.getWinners(election.id);
      winners = res[0].map(Number);
      isTied  = res[1];
    } catch {}
  }

  const tiedBox = document.getElementById("tiedWarningBox");
  if (tiedBox) tiedBox.style.display = isTied ? "block" : "none";

  all.sort((a, b) => b.votes - a.votes);

  tbody.innerHTML = all.map((cand, rank) => {
    const isWinner = winners.includes(cand.id) ||
      (election.status !== STATUS_CONTRACT.CLOSED && rank < election.seats && cand.votes > 0);
    const pct = totalAllVotes > 0 ? Math.round((cand.votes / totalAllVotes) * 100) : 0;
    let statusBadge;
    if (election.status === STATUS_CONTRACT.CLOSED && winners.includes(cand.id))
      statusBadge = `<span class="badge badge-success">Đắc cử HĐQT</span>`;
    else if (election.status === STATUS_CONTRACT.VOTING && rank < election.seats && cand.votes > 0)
      statusBadge = `<span class="badge badge-primary">Tạm dẫn đầu</span>`;
    else
      statusBadge = `<span class="badge badge-secondary">Đang tranh cử</span>`;

    const ipfsDisplay = formatIpfsLink(cand.profileCid);
    const rankIcon = `#${rank + 1}`;
    return `
      <tr>
        <td><strong>${rankIcon}</strong></td>
        <td><div style="font-weight:600;color:#0f172a;">${cand.name}</div><div style="font-size:11px;color:var(--text-muted);">Mã ID #${cand.id}</div></td>
        <td>${ipfsDisplay}</td>
        <td><span style="font-size:16px;font-weight:700;color:var(--primary);">${cand.votes}</span> phiếu</td>
        <td style="min-width:140px;">
          <div style="display:flex;align-items:center;gap:6px;">
            <div style="flex:1;height:7px;background:#e2e8f0;border-radius:4px;overflow:hidden;">
              <div style="height:100%;width:${pct}%;background:${isWinner ? "var(--success)" : "var(--primary)"};transition:width 0.5s;"></div>
            </div>
            <span style="font-size:12px;font-weight:600;min-width:28px;">${pct}%</span>
          </div>
        </td>
        <td>${statusBadge}</td>
      </tr>
    `;
  }).join("");
}

// ============================================================
// HIỂN THỊ DANH SÁCH TẤT CẢ CUỘC BẦU CỬ & BỘ LỌC (VOTER / GUEST)
// ============================================================

window.electionResultsDetailsCache = window.electionResultsDetailsCache || {};

// Tạo mã HTML cho từng thẻ kỳ bầu cử & kết quả
function buildElectionResultCardHtml(election, details, phase) {
  let resultHtml = "";
  const isClosed = Number(election.status) === STATUS_CONTRACT.CLOSED;
  const isVoting = Number(election.status) === STATUS_CONTRACT.VOTING;

  if (isClosed || isVoting) {
    const { candidateList = [], totalVotes = 0, winners = [], isTied = false } = details || {};

    if (candidateList.length > 0) {
      const rows = candidateList.map((c, rank) => {
        const isWinner = winners.includes(c.id) || (isVoting && rank < election.seats && c.votes > 0);
        const pct = totalVotes > 0 ? Math.round((c.votes / totalVotes) * 100) : 0;
        let badge;
        if (isClosed && winners.includes(c.id))
          badge = `<span class="badge badge-success">🏆 Đắc cử</span>`;
        else if (isVoting && rank < election.seats && c.votes > 0)
          badge = `<span class="badge badge-primary">Dẫn đầu</span>`;
        else
          badge = `<span class="badge badge-secondary">Tranh cử</span>`;
        const rankIcon = `#${rank + 1}`;
        return `<tr>
          <td style="font-weight:700;">${rankIcon}</td>
          <td><strong>${escapeHtml(c.name)}</strong><div style="font-size:11px;color:var(--text-muted);">ID #${c.id}</div></td>
          <td><strong style="color:var(--primary);">${c.votes.toLocaleString()}</strong> phiếu</td>
          <td>
            <div style="display:flex;align-items:center;gap:5px;">
              <div style="flex:1;height:6px;background:#e2e8f0;border-radius:3px;overflow:hidden;">
                <div style="height:100%;width:${pct}%;background:${isWinner?"var(--success)":"var(--primary)"};"></div>
              </div>
              <span style="font-size:11px;min-width:25px;font-weight:600;">${pct}%</span>
            </div>
          </td>
          <td>${badge}</td>
        </tr>`;
      }).join("");

      resultHtml = `
        ${isTied ? `<div class="tied-warning" style="display:block;margin-bottom:10px;">Phát hiện đồng phiếu ở vị trí cuối cùng.</div>` : ""}
        <div class="table-container"><table>
          <thead><tr><th style="width:50px">Hạng</th><th>Ứng viên</th><th>Số phiếu</th><th>Tỷ lệ</th><th>Trạng thái</th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>
      `;
    } else {
      resultHtml = `<div style="color:var(--text-muted);font-size:13px;padding:8px 0;">Chưa có ứng viên nào được thêm vào kỳ này.</div>`;
    }
  } else {
    resultHtml = `<div style="color:var(--text-muted);font-size:13px;padding:8px 0;">Đang trong giai đoạn chuẩn bị — danh sách ứng viên sẽ được mở công khai khi bắt đầu.</div>`;
  }

  const endTimeStr = election.endTime > 0
    ? new Date(election.endTime * 1000).toLocaleString("vi-VN")
    : "--";

  const isCurrentVoting = isVoting && !isPaused && !phase.isCancelled;

  return `
    <div class="card election-result-card" style="margin-bottom:20px;border-left:4px solid ${
      phase.isCancelled ? '#ef4444' :
      election.status === 1 ? '#d97706' :
      election.status === 2 && !isPaused ? '#16a34a' :
      election.status === 2 && isPaused  ? '#dc2626' :
      '#6b7280'
    };">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:16px;">
        <div>
          <div style="font-size:17px;font-weight:800;color:#0f172a;">${escapeHtml(election.title)}</div>
          <div style="font-size:12px;color:var(--text-muted);margin-top:3px;">
            Cuộc bầu cử #${election.id} • ${election.seats} ghế HĐQT • Kết thúc: ${endTimeStr}
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          ${isCurrentVoting ? `
            <button type="button" class="btn btn-primary btn-sm" onclick="goToVoteElection(${election.id})" style="font-size:12px;font-weight:700;background:#16a34a;border-color:#15803d;">
              Bỏ phiếu kỳ này
            </button>
          ` : ''}
          <button type="button" class="btn btn-outline btn-sm" onclick="openElectionScoreboardModal(${election.id})" style="font-size:12px;font-weight:700;border-color:#3b82f6;color:#2563eb;">
            Xem bảng điểm kỳ #${election.id}
          </button>
          <span class="badge ${phase.badgeClass || phase.className}" style="font-size:13px;padding:5px 14px;">${phase.label}</span>
        </div>
      </div>
      ${resultHtml}
    </div>
  `;
}

// Nạp chi tiết ứng viên cho một kỳ bầu cử (có lưu cache)
async function getElectionResultsDetails(election) {
  if (window.electionResultsDetailsCache[election.id]) {
    return window.electionResultsDetailsCache[election.id];
  }

  let candidateList = [], totalVotes = 0;
  let winners = [], isTied = false;

  if (election.status === STATUS_CONTRACT.CLOSED || election.status === STATUS_CONTRACT.VOTING) {
    if (electionContract) {
      for (let i = 0; i < election.candidateCount; i++) {
        try {
          const c = await electionContract.getCandidate(election.id, i);
          const v = Number(c[2]);
          totalVotes += v;
          candidateList.push({ id: i, name: c[0], votes: v, profileCid: c[1] });
        } catch {}
      }
      if (election.status === STATUS_CONTRACT.CLOSED) {
        try {
          const res = await electionContract.getWinners(election.id);
          winners = res[0].map(Number);
          isTied  = res[1];
        } catch {}
      }
      candidateList.sort((a, b) => b.votes - a.votes);
    }
  }

  const details = { candidateList, totalVotes, winners, isTied };
  window.electionResultsDetailsCache[election.id] = details;
  return details;
}

// Cập nhật số lượng đếm trên thanh Filter Chips
function updateResultsChipCounters() {
  let countAll = allElections.length;
  let countVoting = 0;
  let countClosed = 0;
  let countDraft = 0;
  let countCancelled = 0;

  for (const e of allElections) {
    const ph = getElectionPhase(e, isPaused);
    const isCancelled = Boolean(ph.isCancelled || ph.label === 'Đã hủy vĩnh viễn' || Number(e.status) === STATUS_CONTRACT.CANCELLED);
    if (isCancelled) {
      countCancelled++;
    } else if (Number(e.status) === STATUS_CONTRACT.CLOSED || ph.label === 'Đã kết thúc' || ph.cssClass === 'phase-closed') {
      countClosed++;
    } else if ((Number(e.status) === STATUS_CONTRACT.VOTING && !isPaused && !ph.isPaused) || ph.label === 'Đang diễn ra') {
      countVoting++;
    } else if (Number(e.status) === STATUS_CONTRACT.REGISTRATION || ph.label === 'Sắp diễn ra' || ph.label === 'Chờ mở phiên' || ph.label.includes('Tạm hoãn') || ph.cssClass === 'phase-upcoming') {
      countDraft++;
    }
  }

  const elAll = document.getElementById("voterResultsCountAll");
  const elVoting = document.getElementById("voterResultsCountVoting");
  const elClosed = document.getElementById("voterResultsCountClosed");
  const elDraft = document.getElementById("voterResultsCountDraft");
  const elCancelled = document.getElementById("voterResultsCountCancelled");
  if (elAll) elAll.textContent = countAll;
  if (elVoting) elVoting.textContent = countVoting;
  if (elClosed) elClosed.textContent = countClosed;
  if (elDraft) elDraft.textContent = countDraft;
  if (elCancelled) elCancelled.textContent = countCancelled;

  const gAll = document.getElementById("guestResultsCountAll");
  const gVoting = document.getElementById("guestResultsCountVoting");
  const gClosed = document.getElementById("guestResultsCountClosed");
  const gDraft = document.getElementById("guestResultsCountDraft");
  const gCancelled = document.getElementById("guestResultsCountCancelled");
  if (gAll) gAll.textContent = countAll;
  if (gVoting) gVoting.textContent = countVoting;
  if (gClosed) gClosed.textContent = countClosed;
  if (gDraft) gDraft.textContent = countDraft;
  if (gCancelled) gCancelled.textContent = countCancelled;
}

// Hàm lọc và sắp xếp danh sách các kỳ bầu cử
function filterAndSortElections(searchInputId, statusFilterId, sortFilterId) {
  const searchInput = document.getElementById(searchInputId);
  const statusFilter = document.getElementById(statusFilterId);
  const sortFilter = document.getElementById(sortFilterId);

  const query = (searchInput?.value || "").trim().toLowerCase();
  const statusVal = statusFilter?.value || "all";
  const sortVal = sortFilter?.value || "newest";

  let list = [...allElections];

  // 1. Lọc theo trạng thái
  if (statusVal !== "all") {
    list = list.filter(e => {
      const ph = getElectionPhase(e, isPaused);
      const isCancelled = Boolean(ph.isCancelled || ph.label === 'Đã hủy vĩnh viễn' || Number(e.status) === STATUS_CONTRACT.CANCELLED);
      if (statusVal === "cancelled") {
        return isCancelled;
      }
      if (statusVal === "voting") {
        return !isCancelled && !isPaused && !ph.isPaused && (Number(e.status) === STATUS_CONTRACT.VOTING || ph.label === 'Đang diễn ra');
      }
      if (statusVal === "closed") {
        return !isCancelled && (Number(e.status) === STATUS_CONTRACT.CLOSED || ph.label === 'Đã kết thúc' || ph.cssClass === 'phase-closed');
      }
      if (statusVal === "draft") {
        return !isCancelled && (Number(e.status) === STATUS_CONTRACT.REGISTRATION || ph.label === 'Sắp diễn ra' || ph.label === 'Chờ mở phiên' || ph.label.includes('Tạm hoãn') || ph.cssClass === 'phase-upcoming');
      }
      if (statusVal === "paused") {
        return Boolean(isPaused || ph.isPaused || localStorage.getItem(`paused_election_${e.id}`) === "true" || localStorage.getItem(`postponed_election_${e.id}`) === "true");
      }
      return true;
    });
  }

  // 2. Lọc theo từ khóa (Mã kỳ, tên kỳ hoặc tên ứng viên)
  if (query) {
    list = list.filter(e => {
      const idMatch = String(e.id) === query || `#${e.id}` === query || `kỳ #${e.id}`.includes(query) || `kỳ ${e.id}`.includes(query);
      const titleMatch = (e.title || "").toLowerCase().includes(query);
      
      const details = window.electionResultsDetailsCache?.[e.id];
      let candMatch = false;
      if (details?.candidateList) {
        candMatch = details.candidateList.some(c => (c.name || "").toLowerCase().includes(query));
      } else if (e.candidates && Array.isArray(e.candidates)) {
        candMatch = e.candidates.some(c => (c.name || "").toLowerCase().includes(query));
      }

      return idMatch || titleMatch || candMatch;
    });
  }

  // 3. Sắp xếp
  if (sortVal === "oldest") {
    list.sort((a, b) => a.id - b.id);
  } else if (sortVal === "most_seats") {
    list.sort((a, b) => (b.seats || 0) - (a.seats || 0));
  } else if (sortVal === "most_cands") {
    list.sort((a, b) => (b.candidateCount || 0) - (a.candidateCount || 0));
  } else {
    // Mặc định: Mới nhất trước (ID giảm dần)
    list.sort((a, b) => b.id - a.id);
  }

  return list;
}

// Bộ lọc cho Cổ Đông (Voter Results)
async function filterVoterResultsList() {
  const container = document.getElementById("voterAllElections");
  if (!container) return;

  const filtered = filterAndSortElections("voterResultsSearchInput", "voterResultsStatusFilter", "voterResultsSortFilter");

  const badge = document.getElementById("voterResultsCountBadge");
  if (badge) badge.textContent = `${filtered.length} / ${allElections.length} kỳ`;

  if (filtered.length === 0) {
    container.innerHTML = `
      <div style="text-align:center; padding:36px 20px; background:#f8fafc; border:1px dashed #cbd5e1; border-radius:10px; color:var(--text-muted); margin-top:10px;">
        <div style="font-size:32px; margin-bottom:8px;">🔍</div>
        <div style="font-size:15px; font-weight:700; color:#334155;">Không tìm thấy kỳ bầu cử nào khớp với điều kiện lọc</div>
        <div style="font-size:12.5px; margin:4px 0 14px 0;">Thử tìm kiếm với từ khóa khác hoặc xóa bộ lọc để xem tất cả cuộc bầu cử.</div>
        <button type="button" class="btn btn-outline btn-sm" onclick="resetVoterResultsFilter()">
          🔄 Đặt lại bộ lọc
        </button>
      </div>
    `;
    return;
  }

  const html = [];
  for (const election of filtered) {
    const phase = getElectionPhase(election, isPaused);
    const details = await getElectionResultsDetails(election);
    html.push(buildElectionResultCardHtml(election, details, phase));
  }
  container.innerHTML = html.join("");
}

function setVoterResultsFilterChip(status, btnEl) {
  const container = document.getElementById("voterResultsChipBar");
  if (container) {
    container.querySelectorAll(".filter-chip").forEach(c => c.classList.remove("active"));
  }
  if (btnEl) btnEl.classList.add("active");
  const select = document.getElementById("voterResultsStatusFilter");
  if (select) select.value = status;
  filterVoterResultsList();
}

function onVoterResultsStatusSelectChange(status) {
  const container = document.getElementById("voterResultsChipBar");
  if (container) {
    container.querySelectorAll(".filter-chip").forEach(c => {
      if (c.dataset.filter === status) c.classList.add("active");
      else c.classList.remove("active");
    });
  }
  filterVoterResultsList();
}

function resetVoterResultsFilter() {
  const searchInput = document.getElementById("voterResultsSearchInput");
  const statusFilter = document.getElementById("voterResultsStatusFilter");
  const sortFilter = document.getElementById("voterResultsSortFilter");
  if (searchInput) searchInput.value = "";
  if (statusFilter) statusFilter.value = "all";
  if (sortFilter) sortFilter.value = "newest";

  const chipBar = document.getElementById("voterResultsChipBar");
  if (chipBar) {
    chipBar.querySelectorAll(".filter-chip").forEach(c => {
      if (c.dataset.filter === "all") c.classList.add("active");
      else c.classList.remove("active");
    });
  }
  filterVoterResultsList();
}

// Bộ lọc cho Ban Giám Sát (Guest Results)
async function filterGuestResultsList() {
  const container = document.getElementById("guestAllElections");
  if (!container) return;

  const filtered = filterAndSortElections("guestResultsSearchInput", "guestResultsStatusFilter", "guestResultsSortFilter");

  const badge = document.getElementById("guestResultsCountBadge");
  if (badge) badge.textContent = `${filtered.length} / ${allElections.length} kỳ`;

  if (filtered.length === 0) {
    container.innerHTML = `
      <div style="text-align:center; padding:36px 20px; background:#f8fafc; border:1px dashed #cbd5e1; border-radius:10px; color:var(--text-muted); margin-top:10px;">
        <div style="font-size:32px; margin-bottom:8px;">🔍</div>
        <div style="font-size:15px; font-weight:700; color:#334155;">Không tìm thấy kỳ bầu cử nào khớp với điều kiện lọc</div>
        <div style="font-size:12.5px; margin:4px 0 14px 0;">Thử tìm kiếm với từ khóa khác hoặc xóa bộ lọc để xem tất cả cuộc bầu cử.</div>
        <button type="button" class="btn btn-outline btn-sm" onclick="resetGuestResultsFilter()">
          🔄 Đặt lại bộ lọc
        </button>
      </div>
    `;
    return;
  }

  const html = [];
  for (const election of filtered) {
    const phase = getElectionPhase(election, isPaused);
    const details = await getElectionResultsDetails(election);
    html.push(buildElectionResultCardHtml(election, details, phase));
  }
  container.innerHTML = html.join("");
}

function setGuestResultsFilterChip(status, btnEl) {
  const container = document.getElementById("guestResultsChipBar");
  if (container) {
    container.querySelectorAll(".filter-chip").forEach(c => c.classList.remove("active"));
  }
  if (btnEl) btnEl.classList.add("active");
  const select = document.getElementById("guestResultsStatusFilter");
  if (select) select.value = status;
  filterGuestResultsList();
}

function onGuestResultsStatusSelectChange(status) {
  const container = document.getElementById("guestResultsChipBar");
  if (container) {
    container.querySelectorAll(".filter-chip").forEach(c => {
      if (c.dataset.filter === status) c.classList.add("active");
      else c.classList.remove("active");
    });
  }
  filterGuestResultsList();
}

function resetGuestResultsFilter() {
  const searchInput = document.getElementById("guestResultsSearchInput");
  const statusFilter = document.getElementById("guestResultsStatusFilter");
  const sortFilter = document.getElementById("guestResultsSortFilter");
  if (searchInput) searchInput.value = "";
  if (statusFilter) statusFilter.value = "all";
  if (sortFilter) sortFilter.value = "newest";

  const chipBar = document.getElementById("guestResultsChipBar");
  if (chipBar) {
    chipBar.querySelectorAll(".filter-chip").forEach(c => {
      if (c.dataset.filter === "all") c.classList.add("active");
      else c.classList.remove("active");
    });
  }
  filterGuestResultsList();
}

// Hiển thị danh sách tất cả cuộc bầu cử
async function renderAllElectionsResults(containerId) {
  const container = document.getElementById(containerId);
  if (!container) return;

  if (allElections.length === 0) {
    container.innerHTML = `<div style="text-align:center;padding:30px;color:var(--text-muted);">Chưa có cuộc bầu cử nào được tạo trong hệ thống.</div>`;
    return;
  }

  updateResultsChipCounters();

  if (containerId === "voterAllElections") {
    await filterVoterResultsList();
    return;
  }

  if (containerId === "guestAllElections") {
    await filterGuestResultsList();
    return;
  }

  // Dành cho allElectionsListAdmin hoặc container khác
  const html = [];
  for (const election of [...allElections].reverse()) {
    const phase = getElectionPhase(election, isPaused);
    const details = await getElectionResultsDetails(election);
    html.push(buildElectionResultCardHtml(election, details, phase));
  }
  container.innerHTML = html.join("");
}

// ============================================================
// UI-UX PRO MAX: TRUNG TÂM QUẢN LÝ CUỘC BẦU CỬ UNIFIED
// ============================================================

function setAdminElectionFilter(filterType, btnEl) {
  currentAdminFilter = filterType;
  const chipBar = btnEl?.closest(".filter-chip-bar") || document.querySelector("#adminPanelTab .filter-chip-bar");
  if (chipBar) {
    chipBar.querySelectorAll(".filter-chip").forEach(el => el.classList.remove("active"));
  }
  if (btnEl) btnEl.classList.add("active");
  renderAdminUnifiedElectionList();
}

async function renderAdminUnifiedElectionList() {
  const container = document.getElementById("adminUnifiedElectionList");
  if (!container) return;

  // Cập nhật số liệu các bộ lọc chuẩn xác theo phase
  const total = allElections.length;
  const countCancelled = allElections.filter(e => {
    const ph = getElectionPhase(e, isPaused);
    return Boolean(ph.isCancelled || ph.label === 'Đã hủy vĩnh viễn' || Number(e.status) === STATUS_CONTRACT.CANCELLED);
  }).length;

  const countUpcoming = allElections.filter(e => {
    const ph = getElectionPhase(e, isPaused);
    const isCancelled = Boolean(ph.isCancelled || ph.label === 'Đã hủy vĩnh viễn' || Number(e.status) === STATUS_CONTRACT.CANCELLED);
    return !isCancelled && (Number(e.status) === STATUS_CONTRACT.REGISTRATION || ph.label === 'Sắp diễn ra' || ph.label === 'Chờ mở phiên' || ph.label.includes('Tạm hoãn') || ph.cssClass === 'phase-upcoming');
  }).length;

  const countActive = allElections.filter(e => {
    const ph = getElectionPhase(e, isPaused);
    const isCancelled = Boolean(ph.isCancelled || ph.label === 'Đã hủy vĩnh viễn' || Number(e.status) === STATUS_CONTRACT.CANCELLED);
    return !isCancelled && (Number(e.status) === STATUS_CONTRACT.VOTING || ph.label === 'Đang diễn ra' || ph.label === 'Tạm dừng bỏ phiếu' || ph.cssClass === 'phase-active');
  }).length;

  const countClosed = allElections.filter(e => {
    const ph = getElectionPhase(e, isPaused);
    const isCancelled = Boolean(ph.isCancelled || ph.label === 'Đã hủy vĩnh viễn' || Number(e.status) === STATUS_CONTRACT.CANCELLED);
    return !isCancelled && (Number(e.status) === STATUS_CONTRACT.CLOSED || ph.label === 'Đã kết thúc' || ph.cssClass === 'phase-closed');
  }).length;

  setText("countFilterAll", total);
  setText("countFilterUpcoming", countUpcoming);
  setText("countFilterActive", countActive);
  setText("countFilterClosed", countClosed);
  setText("countFilterCancelled", countCancelled);
  setText("adminElectionCountBadge", `${total} cuộc bầu cử`);

  const globalHint = document.getElementById("adminGlobalPauseStatusHint");
  if (globalHint) {
    if (isPaused) {
      globalHint.style.background = "#fef2f2";
      globalHint.style.borderColor = "#fecaca";
      globalHint.style.color = "#991b1b";
      globalHint.innerHTML = "Trạng thái hiện tại: <strong>Hệ thống đang dừng khẩn cấp trên blockchain</strong>";
    } else {
      globalHint.style.background = "#f0fdf4";
      globalHint.style.borderColor = "#bbf7d0";
      globalHint.style.color = "#166534";
      globalHint.innerHTML = "Trạng thái hiện tại: <strong>Hệ thống hoạt động bình thường, sẵn sàng giao dịch</strong>";
    }
  }

  if (total === 0) {
    container.innerHTML = `
      <div style="text-align:center; padding:48px 24px; background:#f8fafc; border:1px dashed #cbd5e1; border-radius:12px;">
        <h4 style="font-size:16px; font-weight:700; color:#334155; margin-bottom:6px;">Chưa có cuộc bầu cử nào được tạo</h4>
        <p style="font-size:13px; color:var(--text-muted); margin-bottom:16px;">
          Bắt đầu thiết lập cuộc bầu cử HĐQT đầu tiên bằng nút bên dưới.
        </p>
        <button type="button" class="btn btn-primary" onclick="openCreateElectionModal()">
          Tạo cuộc bầu cử đầu tiên
        </button>
      </div>
    `;
    return;
  }

  // Lọc theo currentAdminFilter
  let filtered = [...allElections].reverse();
  if (currentAdminFilter === "upcoming") {
    filtered = filtered.filter(e => {
      const ph = getElectionPhase(e, isPaused);
      const isCancelled = Boolean(ph.isCancelled || ph.label === 'Đã hủy vĩnh viễn' || Number(e.status) === STATUS_CONTRACT.CANCELLED);
      return !isCancelled && (Number(e.status) === STATUS_CONTRACT.REGISTRATION || ph.label === 'Sắp diễn ra' || ph.label === 'Chờ mở phiên' || ph.label.includes('Tạm hoãn') || ph.cssClass === 'phase-upcoming');
    });
  } else if (currentAdminFilter === "active") {
    filtered = filtered.filter(e => {
      const ph = getElectionPhase(e, isPaused);
      const isCancelled = Boolean(ph.isCancelled || ph.label === 'Đã hủy vĩnh viễn' || Number(e.status) === STATUS_CONTRACT.CANCELLED);
      return !isCancelled && (Number(e.status) === STATUS_CONTRACT.VOTING || ph.label === 'Đang diễn ra' || ph.label === 'Tạm dừng bỏ phiếu' || ph.cssClass === 'phase-active');
    });
  } else if (currentAdminFilter === "closed") {
    filtered = filtered.filter(e => {
      const ph = getElectionPhase(e, isPaused);
      const isCancelled = Boolean(ph.isCancelled || ph.label === 'Đã hủy vĩnh viễn' || Number(e.status) === STATUS_CONTRACT.CANCELLED);
      return !isCancelled && (Number(e.status) === STATUS_CONTRACT.CLOSED || ph.label === 'Đã kết thúc' || ph.cssClass === 'phase-closed');
    });
  } else if (currentAdminFilter === "cancelled") {
    filtered = filtered.filter(e => {
      const ph = getElectionPhase(e, isPaused);
      return Boolean(ph.isCancelled || ph.label === 'Đã hủy vĩnh viễn' || Number(e.status) === STATUS_CONTRACT.CANCELLED);
    });
  }

  if (filtered.length === 0) {
    container.innerHTML = `
      <div style="text-align:center; padding:32px; background:#f8fafc; border:1px dashed #cbd5e1; border-radius:12px; color:var(--text-muted); font-size:13px;">
        Không có cuộc bầu cử nào phù hợp với bộ lọc đã chọn.
      </div>
    `;
    return;
  }

  const itemsHtml = [];
  for (const e of filtered) {
    const phase = getElectionPhase(e, isPaused);
    const isCancelled = phase.isCancelled || phase.label === 'Đã hủy vĩnh viễn';
    const isUpcoming = !isCancelled && e.status === STATUS_CONTRACT.REGISTRATION;
    const isActive = !isCancelled && e.status === STATUS_CONTRACT.VOTING && !isPaused;
    const isClosed = !isCancelled && (e.status === STATUS_CONTRACT.CLOSED || (e.endTime > 0 && Math.floor(Date.now()/1000) >= e.endTime));

    const candCount = Number(e.candidateCount) || 0;
    const seats = Number(e.seats) || 1;
    const hasEnoughCand = candCount >= seats;

    // Tải danh sách ứng viên của kỳ này
    let candList = [];
    let winners = [];
    let isTied = false;
    let totalVotes = 0;

    for (let i = 0; i < candCount; i++) {
      try {
        const c = await electionContract.getCandidate(e.id, i);
        const v = Number(c[2]);
        totalVotes += v;
        candList.push({ id: i, name: c[0], profileCid: c[1], votes: v });
      } catch {}
    }

    if (isClosed && candList.length > 0) {
      try {
        const res = await electionContract.getWinners(e.id);
        winners = res[0].map(Number);
        isTied = res[1];
      } catch {}
    }

    candList.sort((a, b) => b.votes - a.votes);

    // Thời gian hiển thị
    const startStr = e.startTime > 0 ? new Date(e.startTime * 1000).toLocaleString("vi-VN") : "Ngay khi mở";
    const endStr = e.endTime > 0 ? new Date(e.endTime * 1000).toLocaleString("vi-VN") : "--";

    // 1. Phân vùng Action theo trạng thái
    let actionAreaHtml = "";
    if (isCancelled) {
      actionAreaHtml = `
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <span style="font-size:12px; font-weight:700; color:#e11d48; background:#fff1f2; padding:5px 12px; border-radius:6px; border:1.5px solid #fecdd3; display:inline-flex; align-items:center; gap:6px;">
            Kỳ đã bị hủy vĩnh viễn (không thể khôi phục)
          </span>
        </div>
      `;
    } else if (isUpcoming) {
      actionAreaHtml = `
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <button type="button" class="btn btn-outline btn-sm" onclick="openAddCandidateModal(${e.id})" style="border-color:#3b82f6; color:#2563eb; background:#eff6ff; font-weight:700;">
            + Thêm ứng viên (${candCount}/${seats})
          </button>
          <button type="button" class="btn btn-success btn-sm" onclick="adminQuickStartVoting(${e.id})" ${!hasEnoughCand || isPaused ? 'disabled style="opacity:0.5;"' : 'style="font-weight:700;"'}>
            Mở phiên
          </button>
        </div>
      `;
    } else if (isActive) {
      actionAreaHtml = `
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <span style="font-size:12px; font-weight:600; color:#16a34a; background:#dcfce7; padding:4px 10px; border-radius:6px; border:1px solid #bbf7d0;">
            Phiên đang nhận phiếu bầu
          </span>
          <button type="button" class="btn btn-outline btn-sm" onclick="adminQuickCloseVoting(${e.id})" title="Đóng phiên bỏ phiếu trên blockchain">
            Đóng phiên
          </button>
        </div>
      `;
    } else {
      actionAreaHtml = `
        <span style="font-size:12px; font-weight:600; color:#475569; background:#f1f5f9; padding:4px 10px; border-radius:6px; border:1px solid #cbd5e1;">
          Đã kết thúc &amp; chốt kết quả
        </span>
      `;
    }

    // 2. Render danh sách ứng viên / kết quả
    let detailsHtml = "";
    if (isCancelled) {
      const cancelAnn = getCachedAnnouncements();
      const cancelItem = cancelAnn.find(a => Number(a.electionId) === Number(e.id));
      const reasonText = cancelItem?.reason || localStorage.getItem(`cancelled_reason_${e.id}`) || "Phát hiện nghi vấn bất thường hoặc vi phạm quy chế";
      const authorText = cancelItem?.author || "Ban Quản Trị";
      const timeText = cancelItem?.createdAt ? new Date(cancelItem.createdAt).toLocaleString('vi-VN') : "Gần đây";

      detailsHtml = `
        <div style="margin-top:12px; padding:14px 18px; background:linear-gradient(135deg, #fff1f2 0%, #ffe4e6 100%); border:1.5px solid #f43f5e; border-radius:10px; box-shadow:0 2px 8px rgba(225,29,72,0.08);">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <strong style="color:#9f1239; font-size:14px; display:flex; align-items:center; gap:8px;">
              QUYẾT ĐỊNH HỦY VĨNH VIỄN KỲ BẦU CỬ ON-CHAIN
            </strong>
            <span style="font-size:12px; color:#be123c; font-weight:600;">Thời gian: ${timeText} • Bởi: ${escapeHtml(authorText)}</span>
          </div>
          <div style="font-size:13px; color:#881337; margin-top:8px; line-height:1.6; background:#fff; padding:10px 14px; border-radius:6px; border:1px solid #fecdd3;">
            <strong>Lý do giải trình:</strong> ${escapeHtml(reasonText)}
          </div>
          <div style="font-size:12px; color:#9f1239; margin-top:8px; display:flex; align-items:center; gap:6px;">
            <span><strong>Lưu ý:</strong> Quyết định này có hiệu lực <strong>VĨNH VIỄN</strong> và không thể khôi phục. Toàn bộ hoạt động bỏ phiếu và kết quả đã bị vô hiệu hóa.</span>
          </div>
        </div>
      `;
    } else if (isUpcoming) {
      // Hiển thị danh sách ứng viên đã nạp
      if (candList.length === 0) {
        detailsHtml = `
          <div style="margin-top:16px; padding:14px 16px; background:#fffbeb; border:1px dashed #fde68a; border-radius:8px; font-size:13px; color:#92400e; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px;">
            <span><strong>Chưa có ứng viên:</strong> Cần ít nhất <strong>${seats} ứng viên</strong> để mở phiên bỏ phiếu.</span>
            <button type="button" class="btn btn-warning btn-sm" onclick="openAddCandidateModal(${e.id})">
              Thêm ứng viên đầu tiên
            </button>
          </div>
        `;
      } else {
        const candItems = candList.map((c, idx) => `
          <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; padding:8px 12px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; font-size:13px; gap:8px; min-width:0; overflow:hidden;">
            <div style="display:flex; align-items:center; gap:8px; min-width:0; flex:1 1 130px; overflow:hidden;">
              <span class="candidate-avatar" style="width:28px; height:28px; font-size:12px; flex-shrink:0;">#${idx+1}</span>
              <div style="min-width:0; overflow:hidden;">
                <strong style="color:#0f172a; display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${escapeHtml(c.name)}">${escapeHtml(c.name)}</strong>
                <div style="font-size:11px; color:var(--text-muted); white-space:nowrap;">Mã ứng viên #${c.id}</div>
              </div>
            </div>
            <div style="flex-shrink:0; max-width:100%; overflow:hidden;">
              ${formatIpfsLink(c.profileCid)}
            </div>
          </div>
        `).join("");

        detailsHtml = `
          <div style="margin-top:12px; border-top:1px solid #e2e8f0; padding-top:12px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; flex-wrap:wrap; gap:6px;">
              <span style="font-size:13px; font-weight:700; color:#334155;">
                Danh sách ứng viên đã đăng ký (${candList.length}/${seats} ghế):
              </span>
              <span style="font-size:12px; font-weight:600; color:${hasEnoughCand ? '#16a34a' : '#dc2626'};">
                ${hasEnoughCand ? 'Đủ điều kiện mở phiên' : `Thiếu ${seats - candList.length} ứng viên`}
              </span>
            </div>
            <div style="display:grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap:8px;">
              ${candItems}
            </div>
          </div>
        `;
      }
    } else {
      // Đang diễn ra hoặc Đã kết thúc: Render bảng kết quả chi tiết
      if (candList.length === 0) {
        detailsHtml = `<div style="font-size:13px; color:var(--text-muted); padding:8px 0;">Không có thông tin ứng viên.</div>`;
      } else {
        const candRows = candList.map((c, rank) => {
          const isWinner = winners.includes(c.id) || (isActive && rank < seats && c.votes > 0);
          const pct = totalVotes > 0 ? Math.round((c.votes / totalVotes) * 100) : 0;
          let badgeHtml = "";
          if (isClosed && winners.includes(c.id)) {
            badgeHtml = `<span class="badge badge-success" style="font-weight:700;">ĐẮC CỬ</span>`;
          } else if (isActive && rank < seats && c.votes > 0) {
            badgeHtml = `<span class="badge badge-primary">Dẫn đầu</span>`;
          } else {
            badgeHtml = `<span class="badge badge-secondary">Tranh cử</span>`;
          }
          const rankIcon = `#${rank + 1}`;
          return `
            <tr>
              <td style="font-weight:700;">${rankIcon}</td>
              <td>
                <div style="font-weight:700; color:#0f172a;">${c.name}</div>
                <div style="font-size:11px; color:var(--text-muted);">Mã #${c.id}</div>
              </td>
              <td>${formatIpfsLink(c.profileCid)}</td>
              <td><strong style="color:var(--primary); font-size:15px;">${c.votes}</strong> phiếu</td>
              <td>
                <div style="display:flex; align-items:center; gap:6px;">
                  <div class="progress-bar-container" style="flex:1;">
                    <div class="progress-bar-fill" style="width:${pct}%; background:${isWinner ? 'var(--success)' : 'var(--primary)'};"></div>
                  </div>
                  <span style="font-size:12px; font-weight:600; min-width:32px;">${pct}%</span>
                </div>
              </td>
              <td>${badgeHtml}</td>
            </tr>
          `;
        }).join("");

        detailsHtml = `
          <div style="margin-top:12px; border-top:1px solid #e2e8f0; padding-top:12px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
              <span style="font-size:13px; font-weight:700; color:#334155;">
                Bảng thống kê phiếu bầu &amp; ứng viên trúng cử
              </span>
              <span style="font-size:12px; color:var(--text-muted);">
                Tổng phiếu đã bỏ: <strong style="color:var(--primary);">${totalVotes}</strong> phiếu
              </span>
            </div>
            ${isTied ? `<div class="tied-warning" style="display:block; margin-bottom:8px;">Phát hiện đồng phiếu ở ghế cuối cùng. Cần xử lý theo điều lệ.</div>` : ""}
            <div class="table-container">
              <table>
                <thead>
                  <tr>
                    <th style="width:50px">Hạng</th>
                    <th>Ứng viên</th>
                    <th>Hồ sơ IPFS</th>
                    <th style="width:130px">Số phiếu</th>
                    <th style="min-width:140px">Tỷ lệ</th>
                    <th style="width:140px">Kết quả</th>
                  </tr>
                </thead>
                <tbody>${candRows}</tbody>
              </table>
            </div>
          </div>
        `;
      }
    }

    itemsHtml.push(`
      <div class="election-card-item ${phase.cssClass}" id="adminElectionCard_${e.id}">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; margin-bottom:6px;">
          <div>
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <h4 style="font-size:16px; font-weight:800; color:#0f172a; margin:0;">
                #${e.id} — ${e.title}
              </h4>
              <span class="badge ${phase.badgeClass}">${phase.label}</span>
            </div>
            <div style="font-size:12px; color:var(--text-muted); margin-top:4px; display:flex; gap:14px; flex-wrap:wrap;">
              <span>Số ghế: <strong>${e.seats} ghế</strong></span>
              <span>Ứng viên: <strong>${candCount} người</strong></span>
              <span>Bắt đầu: <strong>${startStr}</strong></span>
              <span>Kết thúc: <strong>${endStr}</strong></span>
              ${e.snapshotBlock > 0 ? `<span>Snapshot: <strong>Block #${e.snapshotBlock}</strong></span>` : ''}
            </div>
          </div>
          <div>
            ${actionAreaHtml}
          </div>
        </div>

        <!-- Chi tiết ứng viên / kết quả -->
        ${detailsHtml}
      </div>
    `);
  }

  container.innerHTML = itemsHtml.join("");
  renderUpcomingChecklist();
  renderActiveChecklist();
  renderCancelChecklist();
}

// ------------------------------------------------------------
// MODAL CONTROLLERS & FORM VALIDATION
// ------------------------------------------------------------
function openCreateElectionModal() {
  const modal = document.getElementById("modalCreateElection");
  if (!modal) return;
  modal.style.display = "flex";

  // Khởi tạo thời gian hợp lệ: Bắt đầu sau 30 phút, kết thúc sau 24h30
  const now = new Date();
  const startDefault = new Date(now.getTime() + 1800000); // +30 phút
  const endDefault   = new Date(now.getTime() + 1800000 + 24 * 3600000); // +24 tiếng bỏ phiếu
  const toLocal = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

  const startEl = document.getElementById("newElectionStart");
  const endEl = document.getElementById("newElectionEnd");
  if (startEl) {
    startEl.value = toLocal(startDefault);
    startEl.min = toLocal(now);
  }
  if (endEl) {
    endEl.value = toLocal(endDefault);
  }
  validateCreateElectionForm();
}

function closeCreateElectionModal() {
  const modal = document.getElementById("modalCreateElection");
  if (modal) modal.style.display = "none";
}

// Validate thời gian thực cho Modal Tạo Kỳ Bầu Cử
function validateCreateElectionForm() {
  const title = (document.getElementById("newElectionTitle")?.value || "").trim();
  const seats = Number(document.getElementById("newElectionSeats")?.value) || 0;
  const startVal = document.getElementById("newElectionStart")?.value;
  const endVal = document.getElementById("newElectionEnd")?.value;

  const titleHint = document.getElementById("valTitleHint");
  const seatsHint = document.getElementById("valSeatsHint");
  const startHint = document.getElementById("valStartHint");
  const durationHint = document.getElementById("valDurationHint");
  const submitBtn = document.getElementById("btnSubmitCreateElection");
  const summaryText = document.getElementById("summaryElectionDuration");

  let isValidTitle = title.length > 0;
  if (titleHint) {
    titleHint.className = `validation-hint ${isValidTitle ? 'valid' : 'invalid'}`;
    titleHint.innerHTML = isValidTitle ? "✅ Tên cuộc bầu cử hợp lệ" : "❌ Chưa nhập tên cuộc bầu cử";
  }

  let isValidSeats = seats >= 1 && seats <= 20;
  if (seatsHint) {
    seatsHint.className = `validation-hint ${isValidSeats ? 'valid' : 'invalid'}`;
    seatsHint.innerHTML = isValidSeats ? `✅ Số ghế hợp lệ (${seats} ghế)` : "❌ Số ghế phải từ 1 đến 20";
  }

  const nowTs = Math.floor(Date.now() / 1000);
  const startTs = startVal ? Math.floor(new Date(startVal).getTime() / 1000) : 0;
  const endTs = endVal ? Math.floor(new Date(endVal).getTime() / 1000) : 0;

  // Điều kiện 1: Bắt đầu > hiện tại (dung sai 60s)
  let isValidStart = startTs >= (nowTs - 60);
  if (startHint) {
    startHint.className = `validation-hint ${isValidStart ? 'valid' : 'invalid'}`;
    startHint.innerHTML = isValidStart ? "✅ Thời gian bắt đầu hợp lệ (> hiện tại)" : "❌ Thời gian bắt đầu phải lớn hơn thời gian hiện tại";
  }

  // Điều kiện 2: Thời lượng mở/đóng trong vòng 24 tiếng (1 phút đến 24h)
  let duration = endTs - startTs;
  let isValidDuration = duration > 0 && duration <= 86400;
  if (durationHint) {
    const hours = (duration / 3600).toFixed(1);
    durationHint.className = `validation-hint ${isValidDuration ? 'valid' : 'invalid'}`;
    if (endTs <= startTs) {
      durationHint.innerHTML = "❌ Thời gian kết thúc phải sau thời gian bắt đầu";
    } else if (duration > 86400) {
      durationHint.innerHTML = `❌ Thời gian mở & đóng chỉ được trong vòng 24 giờ (Hiện tại: ${hours}h)`;
    } else {
      durationHint.innerHTML = `✅ Thời lượng hợp lệ: ${hours} giờ (trong 24h)`;
    }
  }

  // Điều kiện 3: Kiểm tra trùng lịch & thời gian nhiệm kỳ đối với MAIN / SUPPLEMENTARY
  const electionType = Number(document.getElementById("newElectionType")?.value ?? 0);
  const termStartVal = document.getElementById("newTermStartTime")?.value;
  const termEndVal = document.getElementById("newTermEndTime")?.value;
  const termHint = document.getElementById("valTermHint");
  let isValidTermAndOverlap = true;

  if (electionType === 0) {
    const termStartTs = termStartVal ? Math.floor(new Date(termStartVal).getTime() / 1000) : 0;
    const termEndTs = termEndVal ? Math.floor(new Date(termEndVal).getTime() / 1000) : 0;
    if (!termStartTs || !termEndTs || termEndTs <= termStartTs) {
      isValidTermAndOverlap = false;
      if (termHint) {
        termHint.className = "validation-hint invalid";
        termHint.innerHTML = "❌ Vui lòng nhập thời gian bắt đầu và kết thúc nhiệm kỳ hợp lệ";
      }
    } else {
      const nowSec = Math.floor(Date.now() / 1000);
      const activeMains = (allElections || []).filter(e => {
        if (Number(e.electionType) !== 0) return false;
        if (Number(e.status) === STATUS_CONTRACT.CANCELLED) return false;
        const autoCan = Number(e.status) === STATUS_CONTRACT.REGISTRATION && Number(e.startTime) > 0 && nowSec >= Number(e.startTime) && Number(e.candidateCount) < Number(e.seats);
        return !autoCan;
      });
      const termConflict = activeMains.find(e => e.termStartTime > 0 && e.termEndTime > 0 && !(termEndTs <= e.termStartTime || termStartTs >= e.termEndTime));
      const pollConflict = (startTs > 0 && endTs > startTs) ? activeMains.find(e => e.startTime > 0 && e.endTime > 0 && !(endTs <= e.startTime || startTs >= e.endTime)) : null;

      if (termConflict) {
        isValidTermAndOverlap = false;
        if (termHint) {
          termHint.className = "validation-hint invalid";
          termHint.innerHTML = `❌ Trùng thời gian nhiệm kỳ với kỳ #${termConflict.id} ("${escapeHtml(termConflict.title)}")`;
        }
      } else if (pollConflict) {
        isValidTermAndOverlap = false;
        if (durationHint) {
          durationHint.className = "validation-hint invalid";
          durationHint.innerHTML = `❌ Trùng thời gian bỏ phiếu với kỳ MAIN #${pollConflict.id} ("${escapeHtml(pollConflict.title)}")`;
        }
      } else if (termHint) {
        termHint.className = "validation-hint valid";
        termHint.innerHTML = "✅ Khung thời gian nhiệm kỳ mới hợp lệ (Không trùng với kỳ chính khác)";
      }
    }
  } else {
    if (termHint) {
      termHint.className = "validation-hint valid";
      termHint.innerHTML = "✅ Bầu bổ sung sử dụng nhiệm kỳ chính hiện hành";
    }
  }

  if (summaryText) {
    if (startTs > 0 && endTs > startTs) {
      const h = Math.floor(duration / 3600);
      const m = Math.floor((duration % 3600) / 60);
      summaryText.innerHTML = `<strong>${h} giờ ${m > 0 ? m + ' phút' : ''}</strong> (${seats} ghế HĐQT)`;
    } else {
      summaryText.innerHTML = "Chưa xác định";
    }
  }

  // Khóa / Mở nút submit
  const allValid = isValidTitle && isValidSeats && isValidStart && isValidDuration && isValidTermAndOverlap;
  if (submitBtn) {
    submitBtn.disabled = !allValid;
    submitBtn.style.opacity = allValid ? "1" : "0.5";
  }
}

// ------------------------------------------------------------
// MODAL THÊM ỨNG VIÊN CHO MỘT CUỘC BẦU CỬ CỤ THỂ
// ------------------------------------------------------------
async function openAddCandidateModal(electionId) {
  currentElectionId = Number(electionId);
  const election = allElections.find(e => e.id === currentElectionId) || await loadSingleElection(currentElectionId);
  if (!election) {
    showToast("Không tìm thấy cuộc bầu cử!", "warning");
    return;
  }

  // Chỉ cho phép thêm nếu đang ở Registration
  if (election.status !== STATUS_CONTRACT.REGISTRATION) {
    showToast("Cuộc bầu cử này đã mở hoặc đã kết thúc, không thể thêm ứng viên!", "warning");
    return;
  }

  const modal = document.getElementById("modalAddCandidate");
  const targetIdInput = document.getElementById("candidateTargetElectionId");
  const targetLabel = document.getElementById("modalCandidateTargetElection");
  if (targetIdInput) targetIdInput.value = currentElectionId;
  if (targetLabel) {
    targetLabel.innerHTML = `Đang thêm cho: <strong>#${election.id} — ${election.title}</strong> (${election.seats} ghế • Hiện có ${election.candidateCount} ứng viên)`;
  }

  // Reset form
  document.getElementById("candidateNameInput").value = "";
  if (document.getElementById("candidateWalletInput")) document.getElementById("candidateWalletInput").value = "";
  document.getElementById("candidateCidInput").value = "";
  if (document.getElementById("candidateFileInput")) document.getElementById("candidateFileInput").value = "";
  const successBox = document.getElementById("ipfsUploadSuccessBox");
  if (successBox) successBox.style.display = "none";
  const progressBox = document.getElementById("ipfsUploadProgress");
  if (progressBox) progressBox.style.display = "none";

  // Reset hộp thông báo quyền ứng cử và mở khóa nút
  const alertEl = document.getElementById("addCandidateValidationAlert");
  if (alertEl) {
    alertEl.style.display = "none";
    alertEl.style.background = "";
    alertEl.style.borderLeft = "";
  }
  const submitBtn = document.getElementById("btnAddCandidate");
  if (submitBtn) submitBtn.disabled = false;

  // Nạp danh bạ cổ đông vào select nhanh
  populateQuickCandidateDropdown();

  if (modal) modal.style.display = "flex";
}

function closeAddCandidateModal() {
  const modal = document.getElementById("modalAddCandidate");
  if (modal) modal.style.display = "none";
}

function populateQuickCandidateDropdown() {
  const sel = document.getElementById("quickCandidateSelect");
  if (!sel) return;

  // CHỈ LẤY CÁC VÍ ĐÃ ĐƯỢC ADMIN DUYỆT TƯ CÁCH ỨNG CỬ (loại bỏ Cổ đông thường chưa duyệt)
  const approvedCandidates = companyWallets.filter(w => (w.isCandidate === true || w.role === "candidate" || w.role === "voter_candidate") && w.role !== "admin");

  if (approvedCandidates.length === 0) {
    sel.innerHTML = '<option value="" disabled selected>-- Chưa có ứng viên nào được duyệt (Vui lòng vào tab "Danh Sách Ví" để duyệt ứng cử trước) --</option>';
    return;
  }

  sel.innerHTML = `<option value="">-- Chọn nhanh ứng viên đã duyệt (${approvedCandidates.length} ứng viên sẵn sàng) --</option>`;

  approvedCandidates.forEach(v => {
    const opt = document.createElement("option");
    const shares = (v.onChainBalance !== undefined) ? v.onChainBalance : (Number(v.shares) || 0);
    const roleDesc = (shares > 0) ? `Cổ đông & Ứng viên (${shares} CP)` : "Ứng viên HĐQT";
    opt.value = `${v.name} (${roleDesc})|${v.address}`;
    opt.textContent = `👑 ${v.name} — ${roleDesc} (${v.title || 'Nhân sự'})`;
    sel.appendChild(opt);
  });
}

// Mở phiên nhanh từ Card
async function adminQuickStartVoting(electionId) {
  currentElectionId = Number(electionId);
  await adminStartVoting();
  await loadAllElections();
}

// Đóng phiên nhanh từ Card
async function adminQuickCloseVoting(electionId) {
  currentElectionId = Number(electionId);
  await adminCloseElection();
  await loadAllElections();
}

// ============================================================
// SỰ KIỆN BLOCKCHAIN (EVENT LISTENERS)
// ============================================================
let _reloadElectionsTimeout = null;
function debouncedLoadAllElections() {
  if (_reloadElectionsTimeout) clearTimeout(_reloadElectionsTimeout);
  _reloadElectionsTimeout = setTimeout(() => {
    loadAllElections();
  }, 400);
}

const processedEventKeys = new Set();

function setupEventListeners() {
  if (!electionContract) return;
  try {
    electionContract.removeAllListeners();

    electionContract.on("VoteCast", (electionId, voter, totalVotes, event) => {
      const eventKey = event?.log ? `${event.log.transactionHash}_${event.log.index}` : `VoteCast_${electionId}_${voter}_${totalVotes}`;
      if (processedEventKeys.has(eventKey)) return;
      processedEventKeys.add(eventKey);

      addLog(`VoteCast: Cổ đông ${String(voter).substring(0,10)}... đã bỏ ${totalVotes} phiếu (Kỳ #${electionId})`);
      debouncedLoadAllElections();
    });

    electionContract.on("CandidateAdded", (electionId, candidateId, name, event) => {
      const eventKey = event?.log ? `${event.log.transactionHash}_${event.log.index}` : `CandidateAdded_${electionId}_${candidateId}_${name}`;
      if (processedEventKeys.has(eventKey)) return;
      processedEventKeys.add(eventKey);

      addLog(`CandidateAdded: Thêm ứng viên #${candidateId} "${name}" vào Kỳ #${electionId}`);
      debouncedLoadAllElections();
    });

    electionContract.on("ElectionCreated", (electionId, title, seats, event) => {
      const eventKey = event?.log ? `${event.log.transactionHash}_${event.log.index}` : `ElectionCreated_${electionId}_${title}_${seats}`;
      if (processedEventKeys.has(eventKey)) return;
      processedEventKeys.add(eventKey);

      addLog(`ElectionCreated: Khởi tạo cuộc bầu cử #${electionId} "${title}" (${seats} ghế)`);
      debouncedLoadAllElections();
    });

    electionContract.on("VotingStarted", (electionId, snapshotBlock, endTime, event) => {
      const eventKey = event?.log ? `${event.log.transactionHash}_${event.log.index}` : `VotingStarted_${electionId}_${snapshotBlock}`;
      if (processedEventKeys.has(eventKey)) return;
      processedEventKeys.add(eventKey);

      addLog(`VotingStarted: Mở phiên kỳ #${electionId} tại snapshot block ${snapshotBlock}`);
      debouncedLoadAllElections();
    });

    electionContract.on("ElectionClosed", (electionId, event) => {
      const eventKey = event?.log ? `${event.log.transactionHash}_${event.log.index}` : `ElectionClosed_${electionId}`;
      if (processedEventKeys.has(eventKey)) return;
      processedEventKeys.add(eventKey);

      addLog(`ElectionClosed: Kỳ #${electionId} đã kết thúc và chốt kết quả.`);
      debouncedLoadAllElections();
    });
  } catch (e) {
    console.warn("Event listeners setup warning:", e);
  }
}

// ============================================================
// HÀNH ĐỘNG DÀNH CHO ADMIN (ADMIN ACTIONS)
// ============================================================
function assertAdmin() {
  if (currentAccountInfo?.resolvedRole !== "admin") {
    showToast("Bạn không có quyền Admin để thực hiện thao tác này!", "warning");
    return false;
  }
  return true;
}

async function adminCreateElection() {
  if (!assertAdmin()) return;
  try {
    const title = document.getElementById("newElectionTitle").value.trim();
    const seats = Number(document.getElementById("newElectionSeats").value);
    const startVal = document.getElementById("newElectionStart").value;
    const endVal   = document.getElementById("newElectionEnd").value;

    if (!title) { showToast("Vui lòng nhập tên cuộc bầu cử!", "warning"); return; }
    if (!seats || seats < 1) { showToast("Số ghế phải lớn hơn 0!", "warning"); return; }
    if (!startVal || !endVal) { showToast("Vui lòng nhập thời gian bắt đầu và kết thúc!", "warning"); return; }

    const startTs = Math.floor(new Date(startVal).getTime() / 1000);
    const endTs   = Math.floor(new Date(endVal).getTime() / 1000);
    const nowTs   = Math.floor(Date.now() / 1000);

    // 1. Kiểm tra thời gian bắt đầu phải lớn hơn thời gian hiện tại (cho phép dung sai 60s để tránh lệch giây khi bấm)
    if (startTs < nowTs - 60) {
      showToast("Thời gian khởi tạo không hợp lệ! Thời gian bắt đầu phải lớn hơn thời gian hiện tại.", "danger");
      return;
    }

    // 2. Kiểm tra thời gian kết thúc phải sau thời gian bắt đầu
    if (endTs <= startTs) {
      showToast("Thời gian kết thúc phải sau thời gian bắt đầu!", "danger");
      return;
    }

    // 3. Quy định thời lượng bỏ phiếu trong vòng 24 tiếng
    const duration = endTs - startTs;
    if (duration > 86400) {
      const hoursGiven = (duration / 3600).toFixed(1);
      showToast(`Thời gian bỏ phiếu không hợp lệ! Chỉ được phép tối đa 24 tiếng (Hiện tại: ${hoursGiven}h).`, "danger");
      return;
    }

    const electionType = Number(document.getElementById("newElectionType") ? document.getElementById("newElectionType").value : 0);
    let termStartTs = 0;
    let termEndTs = 0;

    if (electionType === 0) { // MAIN
      const termStartVal = document.getElementById("newTermStartTime") ? document.getElementById("newTermStartTime").value : "";
      const termEndVal = document.getElementById("newTermEndTime") ? document.getElementById("newTermEndTime").value : "";
      if (!termStartVal || !termEndVal) {
        showToast("Vui lòng nhập thời gian bắt đầu và kết thúc nhiệm kỳ HĐQT mới!", "warning");
        return;
      }
      termStartTs = Math.floor(new Date(termStartVal).getTime() / 1000);
      termEndTs = Math.floor(new Date(termEndVal).getTime() / 1000);
      if (termEndTs <= termStartTs) {
        showToast("Thời gian kết thúc nhiệm kỳ phải lớn hơn thời gian bắt đầu!", "danger");
        return;
      }
    }

    showToast("Đang tạo cuộc bầu cử trên smart contract...", "primary");
    const tx = await electionContract["createElection(string,uint8,uint8,uint256,uint256,uint256,uint256)"](
      title, seats, electionType, startTs, endTs, termStartTs, termEndTs
    );
    addLog(`Đang gửi giao dịch tạo kỳ "${title}" (tx: ${tx.hash})`);

    const receipt = await tx.wait(1);

    let newElectionId = null;
    const iface = electionContract.interface;
    for (const log of receipt.logs) {
      try {
        const parsed = iface.parseLog({ topics: log.topics, data: log.data });
        if (parsed && parsed.name === "ElectionCreated") {
          newElectionId = Number(parsed.args.electionId);
          break;
        }
      } catch {}
    }

    if (newElectionId !== null) {
      localStorage.setItem(`electionStartTime_${newElectionId}`, startTs.toString());
      localStorage.setItem(`electionEndTime_${newElectionId}`, endTs.toString());
      localStorage.setItem(`electionDuration_${newElectionId}`, duration.toString());
    }

    showToast(`✅ Đã tạo cuộc bầu cử "${title}" thành công! ID: #${newElectionId}`, "success");
    addLog(`Khởi tạo thành công: Kỳ #${newElectionId} "${title}" (tx: ${tx.hash})`);

    document.getElementById("newElectionTitle").value = "";
    document.getElementById("newElectionSeats").value = "3";
    closeCreateElectionModal();

    await loadAllElections();

    if (newElectionId !== null) {
      currentElectionId = newElectionId;
      const sel = document.getElementById("adminElectionSelect");
      if (sel) sel.value = newElectionId;
      await adminSelectElection(newElectionId);
      // Gợi ý mở modal nạp ứng viên ngay
      setTimeout(() => {
        openAddCandidateModal(newElectionId);
      }, 500);
    }
  } catch (err) {
    showToast("Lỗi tạo cuộc bầu cử: " + parseErrorMessage(err), "danger");
    console.error(err);
  }
}

async function adminMintTokens() {
  if (!assertAdmin()) return;
  try {
    const toEl = document.getElementById("mintToAddress");
    const amountEl = document.getElementById("mintAmount");
    if (!toEl || !amountEl) return;
    const to     = toEl.value.trim();
    const amount = amountEl.value.trim();
    if (!to || !amount) { showToast("Vui lòng nhập địa chỉ ví và số lượng cổ phần!", "warning"); return; }

    const targetWallet = companyWallets.find(w => w.address.toLowerCase() === to.toLowerCase());
    if (targetWallet && targetWallet.role === "admin") {
      showToast("Không thể cấp phát cổ phần cho Quản trị viên (Admin)! Admin chỉ thực hiện quản trị hệ thống.", "danger");
      return;
    }

    // Kiểm tra hạn mức Ví Quỹ (Treasury) trước khi phân phối
    const treasuryAddr = await tokenContract.treasury();
    const treasuryBal = await tokenContract.balanceOf(treasuryAddr);
    if (BigInt(amount) > treasuryBal) {
      showToast(`Ví Quỹ (Treasury) chỉ còn ${Number(treasuryBal).toLocaleString()} CP, không đủ cấp ${amount} CP! Cần HĐQT duyệt tăng vốn điều lệ trước.`, "danger");
      return;
    }

    showToast("Đang phân phối cổ phần từ Quỹ công ty (Treasury)...", "primary");
    const tx = await tokenContract.allocateShares(to, BigInt(amount));
    await tx.wait(1);
    if (typeof loadTreasuryStats === "function") loadTreasuryStats();

    showToast(`✅ Đã cấp phát ${amount} cổ phần cho ${to.substring(0, 10)}...`, "success");
    addLog(`Admin mint ${amount} CP cho ví ${to} (tx: ${tx.hash})`);
    toEl.value = "";
    amountEl.value = "";

    // Cập nhật ngay số dư on-chain trong danh bạ ví và giao diện mà không cần reload trang
    try {
      const b = await tokenContract.balanceOf(to);
      const newBal = Number(b);
      const targetIdx = companyWallets.findIndex(w => w.address.toLowerCase() === to.toLowerCase());
      if (targetIdx >= 0) {
        companyWallets[targetIdx].shares = newBal;
        companyWallets[targetIdx].onChainBalance = newBal;
        localStorage.setItem("company_wallets_cache", JSON.stringify(companyWallets));
        fetch(`/api/company-wallets/${ethers.getAddress(to)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...companyWallets[targetIdx], shares: newBal })
        }).catch(() => {});
        filterCompanyWallets();
      }
    } catch (syncErr) {
      console.warn("Lỗi cập nhật số dư sau mint:", syncErr);
    }

    await updateAccountCard();
  } catch (err) {
    showToast("Lỗi cấp phát cổ phần: " + parseErrorMessage(err), "danger");
  }
}

// ============================================================
// XÁC THỰC QUYỀN ỨNG CỬ & CHỐT CHẶN HỢP LỆ (CANDIDATE VALIDATION)
// ============================================================
function checkCandidateValidity(name, wallet) {
  const alertEl = document.getElementById("addCandidateValidationAlert");
  const alertMsg = document.getElementById("addCandidateValidationAlertMsg");
  const submitBtn = document.getElementById("btnAddCandidate");

  if (!name && !wallet) {
    if (alertEl) alertEl.style.display = "none";
    if (submitBtn) submitBtn.disabled = false;
    return { valid: true };
  }

  const walletClean = (wallet || "").trim().toLowerCase();
  const nameClean = (name || "").split("[")[0].split("(")[0].trim().toLowerCase();

  let matched = null;
  if (walletClean && /^0x[a-fA-F0-9]{40}$/i.test(walletClean)) {
    matched = companyWallets.find(w => w.address && w.address.toLowerCase() === walletClean);
  }
  if (!matched && nameClean) {
    matched = companyWallets.find(w => (w.name || "").toLowerCase().trim() === nameClean);
  }

  if (matched) {
    const isCand = matched.isCandidate === true || matched.role === "candidate" || matched.role === "voter_candidate";
    if (!isCand) {
      // Cổ đông chưa được cấp quyền trước đó -> Nhập tay vẫn OK, thông báo chuyển đổi vai trò tự động
      if (alertEl) {
        alertEl.style.display = "block";
        alertEl.style.background = "#f5f3ff";
        alertEl.style.borderLeft = "4px solid #7c3aed";
        const iconEl = alertEl.querySelector("span");
        if (iconEl) iconEl.textContent = "👑";
        const titleEl = alertEl.querySelector("strong");
        if (titleEl) {
          titleEl.textContent = "Tự động nâng cấp quyền Ứng viên HĐQT";
          titleEl.style.color = "#6d28d9";
        }
        if (alertMsg) {
          const shares = (matched.onChainBalance !== undefined) ? matched.onChainBalance : (Number(matched.shares) || 0);
          alertMsg.innerHTML = `Cổ đông <b>${matched.name}</b> (${shares} CP) sẽ được <u>tự động chuyển đổi vai trò sang "Cổ đông & Ứng viên HĐQT"</u> khi bạn thêm vào kỳ bầu cử này.`;
          alertMsg.style.color = "#5b21b6";
        }
      }
      if (submitBtn) submitBtn.disabled = false;
      return { valid: true, autoUpgrade: true, entry: matched };
    } else {
      if (alertEl) alertEl.style.display = "none";
      if (submitBtn) submitBtn.disabled = false;
      return { valid: true, entry: matched };
    }
  }

  if (alertEl) alertEl.style.display = "none";
  if (submitBtn) submitBtn.disabled = false;
  return { valid: true, entry: null };
}

function applyQuickCandidate(val) {
  if (!val) {
    checkCandidateValidity("", "");
    return;
  }
  const parts = val.split("|");
  const name = parts[0];
  const wallet = parts[1] || "";
  document.getElementById("candidateNameInput").value = name;
  const wInput = document.getElementById("candidateWalletInput");
  if (wInput) wInput.value = wallet;

  const check = checkCandidateValidity(name, wallet);
  if (!check.valid) {
    showToast(check.reason, "warning");
  }
}

// Xử lý upload file hồ sơ trực tiếp: đọc tệp và gửi lên Backend để lưu lên Pinata IPFS thật
async function handleCandidateFileUpload(input) {
  if (!input.files || input.files.length === 0) return;
  const file = input.files[0];

  const progressEl = document.getElementById("ipfsUploadProgress");
  const successBox = document.getElementById("ipfsUploadSuccessBox");
  if (progressEl) progressEl.style.display = "block";
  if (successBox) successBox.style.display = "none";

  showToast(`Đang đọc tệp "${file.name}" và tải lên Pinata IPFS...`, "primary");

  try {
    // Đọc file thành base64
    const base64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = reader.result;
        const b64 = result.includes(",") ? result.split(",")[1] : result;
        resolve(b64);
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

    // Gửi lên Backend upload Pinata
    const response = await fetch("/api/upload-pinata", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: file.name,
        type: file.type || "application/octet-stream",
        base64: base64
      })
    });

    if (progressEl) progressEl.style.display = "none";

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.error || `HTTP ${response.status}`);
    }

    const data = await response.json();
    if (!data.success || !data.cid) {
      throw new Error(data.error || "Không nhận được CID từ Pinata");
    }

    const realCid = data.cid;
    document.getElementById("candidateCidInput").value = realCid;

    if (successBox) {
      const cidText = document.getElementById("uploadedCidText");
      const gatewayBtn = document.getElementById("uploadedGatewayBtn");
      if (cidText) cidText.textContent = realCid;
      if (gatewayBtn) gatewayBtn.href = data.gatewayUrl || `https://purple-fashionable-rooster-653.mypinata.cloud/ipfs/${realCid}`;
      successBox.style.display = "block";
    }

    showToast(`✅ Đã lưu hồ sơ lên IPFS (Pinata) thành công! CID: ${realCid.substring(0, 12)}...`, "success");
  } catch (err) {
    if (progressEl) progressEl.style.display = "none";
    console.warn("Lỗi tải lên Pinata IPFS:", err);
    showToast(`⚠️ Không thể kết nối Pinata (${err.message}). Đang chuyển sang băm nội bộ dự phòng...`, "warning");

    try {
      const arrayBuffer = await file.arrayBuffer();
      const hashBuffer = await crypto.subtle.digest("SHA-256", arrayBuffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      const hex = hashArray.map(b => b.toString(16).padStart(2, "0")).join("");
      const fallbackCid = "Qm" + hex.substring(0, 44);
      document.getElementById("candidateCidInput").value = fallbackCid;
    } catch {
      document.getElementById("candidateCidInput").value = "Qm" + Math.random().toString(36).substring(2, 15);
    }
  }
}

async function adminAddCandidate() {
  if (!assertAdmin()) return;
  if (!currentElectionId) { showToast("Vui lòng chọn cuộc bầu cử trước!", "warning"); return; }
  try {
    let name = document.getElementById("candidateNameInput").value.trim();
    const wallet = document.getElementById("candidateWalletInput")?.value.trim();
    let cid  = document.getElementById("candidateCidInput").value.trim();
    if (!name) { showToast("Vui lòng nhập họ tên ứng viên!", "warning"); return; }

    // 0. Chốt chặn bắt buộc: Xác thực vai trò Ứng viên HĐQT hợp lệ
    const candValidity = checkCandidateValidity(name, wallet);
    if (!candValidity.valid) {
      showToast(candValidity.reason, "warning");
      const alertEl = document.getElementById("addCandidateValidationAlert");
      if (alertEl) {
        alertEl.style.display = "block";
        alertEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
      return;
    }

    // 1. Kiểm tra định dạng địa chỉ ví cổ đông (nếu có nhập)
    if (wallet) {
      if (!/^0x[a-fA-F0-9]{40}$/.test(wallet)) {
        showToast("⚠️ Địa chỉ ví cổ đông không đúng định dạng (phải là dạng 0x... gồm 42 ký tự hex)!", "danger");
        return;
      }
    }

    // 2. Kiểm tra chống trùng lặp ứng viên & trùng lặp địa chỉ ví trong cùng cuộc bầu cử
    const election = allElections.find(e => e.id === currentElectionId) || await loadSingleElection(currentElectionId);
    if (election && election.candidateCount > 0) {
      const inputPureName = name.toLowerCase().split("[")[0].trim();
      const inputWalletLower = wallet ? wallet.toLowerCase() : null;
      const savedWallets = JSON.parse(localStorage.getItem(`candidate_wallets_${currentElectionId}`) || "[]");

      // 2a. Kiểm tra ví đã được ghi nhận trong kỳ này chưa
      if (inputWalletLower && savedWallets.map(w => w.toLowerCase()).includes(inputWalletLower)) {
        showToast(`⚠️ Không thể thêm: Địa chỉ ví ${wallet.substring(0, 8)}... đã được đăng ký cho ứng viên khác trong kỳ bầu cử #${currentElectionId}!`, "danger");
        return;
      }

      // 2b. Quét trực tiếp danh sách ứng viên on-chain của kỳ này
      for (let i = 0; i < election.candidateCount; i++) {
        const c = await electionContract.getCandidate(currentElectionId, i);
        const existingFullName = c[0] || "";
        const existingLower = existingFullName.toLowerCase();
        const existingPureName = existingLower.split("[")[0].trim();

        // Trùng họ tên
        if (existingPureName === inputPureName) {
          showToast(`⚠️ Không thể thêm: Ứng viên "${inputPureName}" đã có trong danh sách (Ứng viên #${i}: ${existingFullName})!`, "warning");
          return;
        }

        // Trùng ví cổ đông (dò trong tên hiển thị hoặc chuỗi tag)
        if (inputWalletLower) {
          const prefix = inputWalletLower.substring(2, 6);
          const suffix = inputWalletLower.substring(38);
          if (existingLower.includes(prefix) && existingLower.includes(suffix)) {
            showToast(`⚠️ Không thể thêm: Cổ đông ví ${wallet.substring(0, 8)}... đã có trong danh sách (Ứng viên #${i}: ${existingFullName})!`, "danger");
            return;
          }
        }
      }
    }

    // Nếu có địa chỉ ví cổ đông, ghép hiển thị chuẩn để cử tri nhận diện rõ
    if (wallet && !name.includes("0x")) {
      name = `${name} [${wallet.substring(0, 6)}...${wallet.substring(38)}]`;
    }

    if (!cid) {
      cid = "N/A";
    }

    showToast("Đang thêm ứng viên lên smart contract...", "primary");
    const candidateWallet = wallet && ethers.isAddress(wallet) ? wallet : currentAccountInfo.address;
    const tx = await electionContract.addCandidate(currentElectionId, candidateWallet, name, cid);
    await tx.wait(1);

    // Lưu ví vào danh sách đã duyệt của kỳ này để chống trùng lần sau
    if (wallet) {
      const savedWallets = JSON.parse(localStorage.getItem(`candidate_wallets_${currentElectionId}`) || "[]");
      if (!savedWallets.map(w => w.toLowerCase()).includes(wallet.toLowerCase())) {
        savedWallets.push(wallet);
        localStorage.setItem(`candidate_wallets_${currentElectionId}`, JSON.stringify(savedWallets));
      }
    }

    // Tự động nâng cấp / đồng bộ vai trò Ứng viên HĐQT cho cổ đông trong danh bạ công ty
    try {
      const walletClean = (wallet || "").trim().toLowerCase();
      const pureName = (name || "").split("[")[0].split("(")[0].trim().toLowerCase();

      let targetWallet = null;
      if (walletClean && ethers.isAddress(walletClean)) {
        targetWallet = companyWallets.find(w => w.address && w.address.toLowerCase() === walletClean);
      }
      if (!targetWallet && pureName) {
        targetWallet = companyWallets.find(w => (w.name || "").toLowerCase().trim() === pureName);
      }

      if (targetWallet) {
        // Cổ đông đã có trong danh bạ: tự động chuyển role sang Cổ đông & Ứng viên
        const shares = Number(targetWallet.onChainBalance !== undefined ? targetWallet.onChainBalance : targetWallet.shares) || 0;
        targetWallet.isCandidate = true;
        targetWallet.role = (shares > 0 || targetWallet.role === "voter" || targetWallet.role === "voter_candidate")
          ? "voter_candidate"
          : "candidate";
        targetWallet.updatedAt = new Date().toISOString();

        localStorage.setItem("company_wallets_cache", JSON.stringify(companyWallets));
        try {
          await fetch(`/api/company-wallets/${targetWallet.address}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              role: targetWallet.role,
              isCandidate: true
            })
          });
        } catch (e) {
          console.warn("Backend API sync failed, fallback LocalStorage:", e);
        }
      } else if (walletClean && ethers.isAddress(walletClean)) {
        // Ví nhập tay mới: tự động ghi nhận vào danh bạ nội bộ
        let balNum = 0;
        try {
          if (tokenContract) {
            const bal = await tokenContract.balanceOf(walletClean);
            balNum = Number(bal);
          }
        } catch (e) {}

        const displayName = (name || "").split("[")[0].split("(")[0].trim() || `Ứng viên ${walletClean.substring(0, 8)}...`;
        const newEntry = {
          address: ethers.getAddress(walletClean),
          name: displayName,
          title: "Ứng viên HĐQT",
          role: balNum > 0 ? "voter_candidate" : "candidate",
          isCandidate: true,
          shares: balNum,
          onChainBalance: balNum,
          notes: `Tự động cấp quyền ứng cử khi nạp vào Kỳ #${currentElectionId}`,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };
        companyWallets.push(newEntry);
        localStorage.setItem("company_wallets_cache", JSON.stringify(companyWallets));

        try {
          await fetch("/api/company-wallets", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(newEntry)
          });
        } catch (e) {
          console.warn("Backend API sync failed, fallback LocalStorage:", e);
        }
      }

      // Làm mới danh bạ ví và dropdown ứng viên
      filterCompanyWallets();
      populateQuickCandidateDropdown();

      // Nếu ví của tài khoản đang kết nối trùng với ứng viên vừa thêm -> tự động cập nhật ngay lập tức
      if (currentAccountInfo && targetWallet && currentAccountInfo.address.toLowerCase() === targetWallet.address.toLowerCase()) {
        currentAccountInfo.role = targetWallet.role;
        currentAccountInfo.resolvedRole = targetWallet.role;
        currentAccountInfo.isCandidate = true;
        renderRoleScreen(targetWallet.role);
      }
    } catch (errSync) {
      console.warn("Lỗi tự động nâng cấp vai trò ứng viên:", errSync);
    }

    showToast(`✅ Đã thêm ứng viên "${name}" thành công!`, "success");
    addLog(`Admin thêm ứng viên "${name}" vào Kỳ #${currentElectionId} (tx: ${tx.hash})`);
    document.getElementById("candidateNameInput").value = "";
    if (document.getElementById("candidateWalletInput")) document.getElementById("candidateWalletInput").value = "";
    document.getElementById("candidateCidInput").value = "";
    if (document.getElementById("candidateFileInput")) document.getElementById("candidateFileInput").value = "";
    const successBox = document.getElementById("ipfsUploadSuccessBox");
    if (successBox) successBox.style.display = "none";
    const quickSel = document.getElementById("quickCandidateSelect");
    if (quickSel) quickSel.value = "";

    await loadSingleElection(currentElectionId);
    await adminSelectElection(currentElectionId);
    closeAddCandidateModal();
    renderAdminUnifiedElectionList();
    if (typeof renderAdminCandidatesTab === "function") {
      renderAdminCandidatesTab(false);
    }
  } catch (err) {
    showToast("Lỗi thêm ứng viên: " + parseErrorMessage(err), "danger");
  }
}

async function adminStartVoting() {
  if (!assertAdmin()) return;
  if (!currentElectionId) { showToast("Vui lòng chọn cuộc bầu cử trước!", "warning"); return; }

  const election = allElections.find(e => e.id === currentElectionId);
  if (election) {
    if (Number(election.candidateCount) < Number(election.seats)) {
      showToast(`Không thể mở phiên! Cần ít nhất ${election.seats} ứng viên (Hiện có ${election.candidateCount}).`, "danger");
      return;
    }
  }

  let duration = Number(localStorage.getItem(`electionDuration_${currentElectionId}`));
  if (!duration || duration <= 0) {
    const startTs = Number(election?.startTime) || 0;
    const endTs   = Number(election?.endTime) || 0;
    const now = Math.floor(Date.now() / 1000);
    if (endTs > now) {
      duration = endTs - now;
    } else {
      duration = 86400; // Mặc định 24h
    }
  }

  try {
    showToast("Đang mở phiên bỏ phiếu và chốt snapshot...", "primary");
    const tx = await electionContract.startVoting(currentElectionId, BigInt(duration));
    await tx.wait(1);

    localStorage.removeItem(`postponed_election_${currentElectionId}`);

    showToast("✅ Đã mở cuộc bầu cử thành công! Chốt snapshot quyền biểu quyết.", "success");
    addLog(`Admin mở phiên bỏ phiếu Kỳ #${currentElectionId} (${duration}s) (tx: ${tx.hash})`);
    await loadAllElections();
  } catch (err) {
    showToast("Lỗi mở phiên: " + parseErrorMessage(err), "danger");
  }
}

async function adminCloseElection() {
  if (!assertAdmin()) return;
  if (!currentElectionId) { showToast("Vui lòng chọn cuộc bầu cử trước!", "warning"); return; }

  try {
    showToast("⏳ Đang xử lý đóng phiên và chốt kết quả...", "primary");

    try {
      await provider.send("evm_increaseTime", [86500]);
      await provider.send("evm_mine", []);
      addLog("Đã tua thời gian block quá hạn kết thúc (evm_increaseTime)");
    } catch (e) {
      console.warn("evm_increaseTime không khả dụng:", e.message);
    }

    const tx = await (electionContract.finalizeElection ? electionContract.finalizeElection(currentElectionId) : electionContract.closeElection(currentElectionId));
    await tx.wait(1);

    localStorage.removeItem(`paused_election_${currentElectionId}`);
    localStorage.removeItem(`postponed_election_${currentElectionId}`);

    showToast("✅ Đã đóng cuộc bầu cử thành công! Kết quả trúng cử đã được công bố.", "success");
    addLog(`Admin đóng phiên Kỳ #${currentElectionId} (tx: ${tx.hash})`);
    await loadAllElections();
  } catch (err) {
    const msg = parseErrorMessage(err);
    if (msg.includes("Tie detected") || msg.includes("finalizeElectionWithTieBreaker")) {
      showToast("⚠️ Phát hiện đồng phiếu ở ghế cuối cùng! Vui lòng chọn ứng viên trúng cử trong nhóm đồng phiếu.", "warning");
      openTieBreakerModal(currentElectionId);
    } else {
      showToast("Lỗi đóng phiên: " + msg, "danger");
    }
  }
}

// ============================================================
// ĐỒNG PHIẾU (TIE-BREAKER) & THU HỒI CỔ PHẦN (RECLAIM SHARES)
// ============================================================
async function openTieBreakerModal(electionId) {
  try {
    const election = allElections.find(e => e.id === Number(electionId)) || await loadSingleElection(electionId);
    if (!election || !electionContract) return;

    const cands = [];
    for (let i = 0; i < election.candidateCount; i++) {
      const c = await electionContract.getCandidate(electionId, i);
      cands.push({ id: i, wallet: c.wallet ?? c[0], name: c.name ?? c[1], votes: Number(c.votes ?? c[3] ?? 0) });
    }
    const sorted = [...cands].sort((a, b) => b.votes - a.votes);
    const tieVotes = sorted[election.seats - 1].votes;
    const guaranteed = sorted.filter(c => c.votes > tieVotes);
    const tiedGroup = sorted.filter(c => c.votes === tieVotes);
    const needed = election.seats - guaranteed.length;

    let modal = document.getElementById("modalTieBreaker");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "modalTieBreaker";
      modal.className = "modal-backdrop";
      document.body.appendChild(modal);
    }
    modal.innerHTML = `
      <div class="modal-dialog">
        <div class="modal-header" style="background:#fffbeb; border-bottom:1px solid #fde68a;">
          <h3 style="margin:0; font-size:16px; font-weight:800; color:#92400e;">⚖️ Xử Lý Đồng Phiếu Kỳ #${electionId}</h3>
          <button type="button" class="modal-close-btn" onclick="document.getElementById('modalTieBreaker').style.display='none'">&times;</button>
        </div>
        <div class="modal-body">
          <p style="font-size:12.5px; color:#78350f; margin-bottom:10px;">
            Có đồng phiếu tại mức <strong>${tieVotes.toLocaleString()} phiếu</strong>.
            ${guaranteed.length > 0 ? `<strong>${guaranteed.length}</strong> ứng viên cao phiếu hơn đã tự động trúng (${guaranteed.map(g => escapeHtml(g.name)).join(", ")}).` : ""}
            Admin cần chọn đúng <strong>${needed}</strong> ứng viên từ nhóm đồng phiếu dưới đây:
          </p>
          <div style="display:flex; flex-direction:column; gap:8px;">
            ${tiedGroup.map(c => `
              <label style="display:flex; align-items:center; gap:8px; padding:8px 10px; border:1px solid #e2e8f0; border-radius:6px; cursor:pointer; background:#f8fafc;">
                <input type="checkbox" class="tie-choice-cb" value="${c.id}">
                <span style="font-weight:700;">#${c.id} — ${escapeHtml(c.name)}</span>
                <span style="margin-left:auto; font-size:12px; color:#64748b;">${c.votes.toLocaleString()} phiếu</span>
              </label>
            `).join("")}
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-outline" onclick="document.getElementById('modalTieBreaker').style.display='none'">Đóng</button>
          <button type="button" class="btn btn-primary" onclick="submitTieBreaker(${electionId}, ${needed})">Chốt Kết Quả On-Chain</button>
        </div>
      </div>
    `;
    modal.style.display = "flex";
  } catch (err) {
    showToast("Lỗi mở bảng xử lý đồng phiếu: " + parseErrorMessage(err), "danger");
  }
}

async function submitTieBreaker(electionId, needed) {
  const checked = Array.from(document.querySelectorAll(".tie-choice-cb:checked")).map(el => BigInt(el.value));
  if (checked.length !== needed) {
    showToast(`Vui lòng chọn đúng ${needed} ứng viên trong nhóm đồng phiếu!`, "warning");
    return;
  }
  try {
    showToast("Đang gửi quyết định xử lý đồng phiếu lên Smart Contract...", "primary");
    const tx = await electionContract.finalizeElectionWithTieBreaker(electionId, checked);
    await tx.wait(1);
    document.getElementById("modalTieBreaker").style.display = "none";
    showToast("✅ Đã chốt kết quả bầu cử (kèm xử lý đồng phiếu) thành công!", "success");
    await loadAllElections();
  } catch (err) {
    showToast("Lỗi chốt đồng phiếu: " + parseErrorMessage(err), "danger");
  }
}

async function executeReclaimShares(address) {
  if (!assertAdmin() || !tokenContract) return;
  try {
    const bal = await tokenContract.balanceOf(address);
    const balNum = Number(bal);
    if (balNum <= 0) {
      showToast("Ví này hiện có 0 cổ phần, không có gì để thu hồi!", "warning");
      return;
    }
    const w = companyWallets.find(x => x.address && x.address.toLowerCase() === address.toLowerCase());
    const displayName = w ? `${w.name} (${address.substring(0, 8)}...)` : address;

    let modal = document.getElementById("modalReclaimShares");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "modalReclaimShares";
      modal.className = "modal-backdrop";
      document.body.appendChild(modal);
    }
    modal.innerHTML = `
      <div class="modal-dialog">
        <div class="modal-header" style="background:#fffbeb; border-bottom:1px solid #fde68a;">
          <h3 style="margin:0; font-size:17px; font-weight:800; color:#92400e;">🏦 Thu Hồi Cổ Phần Về Treasury</h3>
          <button type="button" class="modal-close-btn" onclick="document.getElementById('modalReclaimShares').style.display='none'">&times;</button>
        </div>
        <div class="modal-body">
          <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px 12px; margin-bottom:12px; font-size:12.5px;">
            <div><strong>Tài khoản bị thu hồi:</strong> ${escapeHtml(displayName)}</div>
            <div style="margin-top:4px;"><strong>Số dư cổ phần hiện có:</strong> <span style="color:#0f766e; font-weight:700;">${balNum.toLocaleString()} CP</span></div>
          </div>
          <div class="form-group">
            <label class="form-label" style="font-weight:700;">Số lượng cổ phần thu hồi về Quỹ công ty (CP):</label>
            <input type="number" id="reclaimSharesAmountInput" class="form-input" value="${balNum}" min="1" max="${balNum}">
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-outline" onclick="document.getElementById('modalReclaimShares').style.display='none'">Hủy</button>
          <button type="button" class="btn btn-warning" onclick="submitReclaimShares('${address}', ${balNum})" style="font-weight:700;">Xác Nhận Thu Hồi On-Chain</button>
        </div>
      </div>
    `;
    modal.style.display = "flex";
  } catch (err) {
    showToast("Lỗi kiểm tra số dư thu hồi: " + parseErrorMessage(err), "danger");
  }
}

async function submitReclaimShares(address, maxBal) {
  const amount = Number(document.getElementById("reclaimSharesAmountInput")?.value || 0);
  if (!amount || amount <= 0 || amount > maxBal) {
    showToast(`Số lượng thu hồi không hợp lệ (từ 1 đến ${maxBal} CP)!`, "danger");
    return;
  }
  document.getElementById("modalReclaimShares").style.display = "none";
  showLoadingOverlay(`Đang thu hồi ${amount} CP về Quỹ Treasury...`);
  try {
    const tx = await tokenContract.reclaimShares(address, BigInt(amount));
    await tx.wait(1);
    const newBal = Number(await tokenContract.balanceOf(address));
    const idx = companyWallets.findIndex(w => w.address.toLowerCase() === address.toLowerCase());
    if (idx >= 0) {
      companyWallets[idx].shares = newBal;
      companyWallets[idx].onChainBalance = newBal;
      localStorage.setItem("company_wallets_cache", JSON.stringify(companyWallets));
      filterCompanyWallets();
    }
    showToast(`✅ Đã thu hồi ${amount} cổ phần về Treasury!`, "success");
    if (typeof loadTreasuryStats === "function") loadTreasuryStats();
  } catch (err) {
    showToast("Lỗi thu hồi cổ phần: " + parseErrorMessage(err), "danger");
  } finally {
    hideLoadingOverlay();
  }
}

async function selfRegisterForElection(electionId) {
  if (!electionContract || !currentAccountInfo?.address) {
    showToast("Vui lòng kết nối ví trước khi tự ứng cử!", "warning");
    return;
  }
  const election = allElections.find(e => Number(e.id) === Number(electionId));
  const matchedWallet = companyWallets.find(w => w.address && w.address.toLowerCase() === currentAccountInfo.address.toLowerCase());
  const accName = matchedWallet?.name || currentAccountInfo.name || "Ứng viên HĐQT";
  const accTitle = matchedWallet?.title || "Cổ đông / Thành viên công ty";
  const accShares = Number(currentAccountInfo.balance ?? matchedWallet?.shares ?? 0);
  const typeLabel = election ? (Number(election.electionType) === 0 ? "Nhiệm kỳ chính (MAIN)" : "Bầu bổ sung (SUPPLEMENTARY)") : "";

  let modal = document.getElementById("modalSelfRegisterCandidate");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "modalSelfRegisterCandidate";
    modal.className = "modal-backdrop";
    document.body.appendChild(modal);
  }
  modal.innerHTML = `
    <div class="modal-dialog">
      <div class="modal-header" style="background:#f0fdf4; border-bottom:1px solid #bbf7d0;">
        <h3 style="margin:0; font-size:17px; font-weight:800; color:#14532d;">✍️ Xác Nhận Tự Ứng Cử HĐQT</h3>
        <button type="button" class="modal-close-btn" onclick="document.getElementById('modalSelfRegisterCandidate').style.display='none'">&times;</button>
      </div>
      <div class="modal-body">
        <div style="background:#eff6ff; border:1px solid #bfdbfe; border-radius:8px; padding:10px 12px; margin-bottom:12px; font-size:12.5px; color:#1e3a8a;">
          <div><strong>Kỳ bầu cử:</strong> #${electionId} — ${escapeHtml(election?.title || "")}</div>
          <div style="margin-top:3px;"><strong>Loại:</strong> ${typeLabel} • <strong>Số ghế:</strong> ${election?.seats || "--"}</div>
        </div>
        <div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:8px; padding:12px; margin-bottom:12px;">
          <div style="font-size:12px; font-weight:700; color:#334155; margin-bottom:8px;">👤 Thông tin tài khoản ứng cử (tự động lấy từ ví đang đăng nhập)</div>
          <div class="form-group" style="margin-bottom:8px;">
            <label class="form-label" style="font-size:12px; font-weight:600;">Họ và tên ứng viên:</label>
            <input type="text" id="selfRegNameInput" class="form-input" value="${escapeHtml(accName)}">
          </div>
          <div style="font-size:12px; color:#475569; line-height:1.6;">
            <div><strong>Chức danh:</strong> ${escapeHtml(accTitle)}</div>
            <div><strong>Ví ứng cử:</strong> <code>${currentAccountInfo.address}</code></div>
            <div><strong>Cổ phần đang nắm giữ:</strong> ${accShares.toLocaleString()} CP</div>
          </div>
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" style="font-size:12px; font-weight:600;">Mã hồ sơ IPFS CID (tùy chọn):</label>
          <input type="text" id="selfRegCidInput" class="form-input" value="ipfs://self-nominated-${currentAccountInfo.address.substring(2, 10)}">
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" onclick="document.getElementById('modalSelfRegisterCandidate').style.display='none'">Hủy</button>
        <button type="button" class="btn btn-success" onclick="submitSelfRegisterCandidate(${electionId})" style="font-weight:700;">✅ Ký Giao Dịch Tự Ứng Cử</button>
      </div>
    </div>
  `;
  modal.style.display = "flex";
}

async function submitSelfRegisterCandidate(electionId) {
  const candName = (document.getElementById("selfRegNameInput")?.value || "").trim();
  const profileCid = (document.getElementById("selfRegCidInput")?.value || "").trim() || "ipfs://self-nominated-profile";
  if (!candName) {
    showToast("Vui lòng nhập họ tên ứng viên!", "warning");
    return;
  }
  document.getElementById("modalSelfRegisterCandidate").style.display = "none";
  try {
    showLoadingOverlay("Đang gửi giao dịch tự đăng ký ứng cử lên Smart Contract...");
    const tx = await electionContract.selfRegisterCandidate(electionId, candName, profileCid);
    await tx.wait(1);
    showToast(`✅ Bạn đã tự ứng cử thành công vào Kỳ #${electionId}!`, "success");
    await loadAllElections();
    if (typeof loadCandidateHistoryAndStats === "function") await loadCandidateHistoryAndStats();
  } catch (err) {
    showToast("Không thể tự ứng cử: " + parseErrorMessage(err), "danger");
  } finally {
    hideLoadingOverlay();
  }
}

// ============================================================
// 1. CHECKLIST TẠM HOÃN CÁC KỲ CHƯA DIỄN RA (REGISTRATION)
// ============================================================
function renderUpcomingChecklist() {
  const container = document.getElementById("upcomingChecklistContainer");
  if (!container) return;

  const cancelAnnouncements = getCachedAnnouncements();
  const cancelEidSet = new Set(cancelAnnouncements.map(a => Number(a.electionId)));
  allElections.forEach(e => {
    if (localStorage.getItem(`cancelled_election_${e.id}`) === "true") cancelEidSet.add(e.id);
  });

  // Lọc chỉ những kỳ Registration chưa bị Admin hủy / dừng hẳn
  const upcomingList = allElections.filter(e => Number(e.status) === STATUS_CONTRACT.REGISTRATION && !cancelEidSet.has(e.id));
  if (upcomingList.length === 0) {
    container.innerHTML = `<div style="padding:15px; text-align:center; color:var(--text-muted); font-size:12px;">Hiện không có cuộc bầu cử nào chưa diễn ra.</div>`;
    return;
  }

  const prevChecked = new Set(
    Array.from(container.querySelectorAll(".upcoming-chk:checked")).map(el => Number(el.value))
  );

  container.innerHTML = upcomingList.slice().reverse().map(e => {
    const isPostponed = localStorage.getItem(`postponed_election_${e.id}`) === "true";
    const badgeHtml = isPostponed
      ? `<span class="badge badge-paused" style="font-weight:700;">⏸️ Đang tạm hoãn</span>`
      : `<span class="badge badge-warning" style="font-weight:600;">Sắp diễn ra</span>`;

    const timeStr = e.startTime > 0
      ? `Bắt đầu: ${new Date(e.startTime * 1000).toLocaleTimeString("vi-VN")} ${new Date(e.startTime * 1000).toLocaleDateString("vi-VN")}`
      : "Chưa đặt giờ bắt đầu";

    const isChecked = prevChecked.size > 0 ? prevChecked.has(e.id) : (isPostponed || e.id === currentElectionId);

    return `
      <label style="display:flex; align-items:center; justify-content:space-between; padding:10px 12px; border-bottom:1px solid #f1f5f9; cursor:pointer; user-select:none; transition:background 0.2s; background:${isPostponed ? '#fffbeb' : '#fff'}; border-radius:6px; margin-bottom:4px;" onmouseover="this.style.background='#f8fafc'" onmouseout="this.style.background='${isPostponed ? '#fffbeb' : '#fff'}'">
        <div style="display:flex; align-items:center; gap:10px;">
          <input type="checkbox" class="upcoming-chk" value="${e.id}" ${isChecked ? "checked" : ""} style="width:16px; height:16px; cursor:pointer; accent-color:#f59e0b;">
          <div>
            <div style="font-weight:700; font-size:13px; color:#1e293b;">#${e.id} — ${e.title}</div>
            <div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">${e.seats} ghế • ${e.candidateCount} ứng viên • ${timeStr}</div>
          </div>
        </div>
        <div>${badgeHtml}</div>
      </label>
    `;
  }).join("");
}

function adminSelectAllUpcoming(selectAll) {
  const checkboxes = document.querySelectorAll("#upcomingChecklistContainer .upcoming-chk");
  checkboxes.forEach(chk => { chk.checked = selectAll; });
}

async function adminApplyUpcomingPostpone(postpone) {
  if (!assertAdmin()) return;
  const checkboxes = document.querySelectorAll("#upcomingChecklistContainer .upcoming-chk:checked");
  if (checkboxes.length === 0) {
    showToast("Vui lòng tích chọn ít nhất một cuộc bầu cử chưa diễn ra!", "warning");
    return;
  }

  const selectedIds = Array.from(checkboxes).map(chk => Number(chk.value));
  selectedIds.forEach(id => {
    if (postpone) {
      localStorage.setItem(`postponed_election_${id}`, "true");
    } else {
      localStorage.removeItem(`postponed_election_${id}`);
    }
  });

  if (postpone) {
    showToast(`⏸️ Đã tạm hoãn ${selectedIds.length} cuộc bầu cử chưa diễn ra (Khóa tự động mở)!`, "warning");
    addLog(`Admin tạm hoãn các kỳ chưa diễn ra: [${selectedIds.join(", ")}]`);
  } else {
    showToast(`✅ Đã khôi phục tiếp tục lịch trình cho ${selectedIds.length} cuộc bầu cử!`, "success");
    addLog(`Admin khôi phục tiếp tục lịch trình: [${selectedIds.join(", ")}]`);
  }

  await refreshAllScreensAfterLifecycleChange();
}

// ============================================================
// 2. CHECKLIST TẠM DỪNG CÁC KỲ ĐANG DIỄN RA (VOTING)
// ============================================================
function renderActiveChecklist() {
  const container = document.getElementById("activeChecklistContainer");
  if (!container) return;

  const cancelAnnouncements = getCachedAnnouncements();
  const cancelEidSet = new Set(cancelAnnouncements.map(a => Number(a.electionId)));
  allElections.forEach(e => {
    if (localStorage.getItem(`cancelled_election_${e.id}`) === "true") cancelEidSet.add(e.id);
  });

  // Lọc chỉ những kỳ Voting chưa bị Admin hủy / dừng hẳn
  const activeList = allElections.filter(e => Number(e.status) === STATUS_CONTRACT.VOTING && !cancelEidSet.has(e.id));
  if (activeList.length === 0) {
    container.innerHTML = `<div style="padding:15px; text-align:center; color:var(--text-muted); font-size:12px;">Hiện không có cuộc bầu cử nào đang diễn ra.</div>`;
    return;
  }

  const prevChecked = new Set(
    Array.from(container.querySelectorAll(".active-chk:checked")).map(el => Number(el.value))
  );

  container.innerHTML = activeList.slice().reverse().map(e => {
    const isPausedElection = localStorage.getItem(`paused_election_${e.id}`) === "true";
    const badgeHtml = isPausedElection
      ? `<span class="badge badge-paused" style="font-weight:700;">⏸️ Đang tạm dừng</span>`
      : `<span class="badge badge-success" style="font-weight:600;">Đang mở bỏ phiếu</span>`;

    const endStr = e.endTime > 0
      ? `Hạn chót: ${new Date(e.endTime * 1000).toLocaleTimeString("vi-VN")}`
      : "--";

    const isChecked = prevChecked.size > 0 ? prevChecked.has(e.id) : (isPausedElection || e.id === currentElectionId);

    return `
      <label style="display:flex; align-items:center; justify-content:space-between; padding:10px 12px; border-bottom:1px solid #fed7aa; cursor:pointer; user-select:none; transition:background 0.2s; background:${isPausedElection ? '#fff7ed' : '#fff'}; border-radius:6px; margin-bottom:4px;" onmouseover="this.style.background='#ffedd5'" onmouseout="this.style.background='${isPausedElection ? '#fff7ed' : '#fff'}'">
        <div style="display:flex; align-items:center; gap:10px;">
          <input type="checkbox" class="active-chk" value="${e.id}" ${isChecked ? "checked" : ""} style="width:16px; height:16px; cursor:pointer; accent-color:#ea580c;">
          <div>
            <div style="font-weight:700; font-size:13px; color:#1e293b;">#${e.id} — ${e.title}</div>
            <div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">${e.seats} ghế • ${e.candidateCount} ứng viên • ${endStr}</div>
          </div>
        </div>
        <div>${badgeHtml}</div>
      </label>
    `;
  }).join("");
}

function adminSelectAllActive(selectAll) {
  const checkboxes = document.querySelectorAll("#activeChecklistContainer .active-chk");
  checkboxes.forEach(chk => { chk.checked = selectAll; });
}

async function adminApplyActivePause(pause) {
  if (!assertAdmin()) return;
  const checkboxes = document.querySelectorAll("#activeChecklistContainer .active-chk:checked");
  if (checkboxes.length === 0) {
    showToast("Vui lòng tích chọn ít nhất một cuộc bầu cử đang diễn ra!", "warning");
    return;
  }

  const selectedIds = Array.from(checkboxes).map(chk => Number(chk.value));
  selectedIds.forEach(id => {
    if (pause) {
      localStorage.setItem(`paused_election_${id}`, "true");
    } else {
      localStorage.removeItem(`paused_election_${id}`);
    }
  });

  if (pause) {
    showToast(`⏸️ Đã tạm dừng nhận phiếu bầu cho ${selectedIds.length} cuộc bầu cử đang diễn ra!`, "warning");
    addLog(`Admin tạm dừng bỏ phiếu kỳ đang diễn ra: [${selectedIds.join(", ")}]`);
  } else {
    showToast(`✅ Đã mở lại bỏ phiếu cho ${selectedIds.length} cuộc bầu cử!`, "success");
    addLog(`Admin mở lại bỏ phiếu kỳ: [${selectedIds.join(", ")}]`);
  }

  await refreshAllScreensAfterLifecycleChange();
}

// ============================================================
// HỦY / DỪNG HẲN KỲ BẦU CỬ DO NGHI VẤN GIAN LẬN / SAI PHẠM
// ============================================================
function getCachedAnnouncements() {
  let list = [];
  try {
    list = JSON.parse(localStorage.getItem("election_announcements_cache") || "[]");
    if (!Array.isArray(list)) list = [];
  } catch {
    list = [];
  }

  // Luôn đồng bộ với các cờ cancelled_election_* trong localStorage
  allElections.forEach(e => {
    if (localStorage.getItem(`cancelled_election_${e.id}`) === "true") {
      const exists = list.some(a => Number(a.electionId) === Number(e.id));
      if (!exists) {
        list.push({
          electionId: e.id,
          title: e.title || `Cuộc bầu cử #${e.id}`,
          actionType: "CANCEL",
          reason: localStorage.getItem(`cancelled_reason_${e.id}`) || "Phát hiện nghi vấn bất thường hoặc vi phạm quy chế bầu cử",
          author: "Ban Quản Trị",
          createdAt: new Date().toISOString()
        });
      }
    }
  });

  return list;
}

async function fetchAnnouncements() {
  try {
    const res = await fetch("/api/announcements", { cache: "no-cache" });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        localStorage.setItem("election_announcements_cache", JSON.stringify(data));
        return data;
      }
    }
  } catch (err) {
    console.warn("Lỗi đồng bộ /api/announcements:", err);
  }
  return getCachedAnnouncements();
}

function renderCancelChecklist() {
  const container = document.getElementById("cancelChecklistContainer");
  if (!container) return;

  const cancelAnnouncements = getCachedAnnouncements();
  const cancelEidSet = new Set(cancelAnnouncements.map(a => Number(a.electionId)));
  allElections.forEach(e => {
    if (localStorage.getItem(`cancelled_election_${e.id}`) === "true") {
      cancelEidSet.add(e.id);
    }
  });

  // Chỉ hiển thị các kỳ chưa kết thúc và chưa bị hủy vĩnh viễn
  const eligibleList = allElections.filter(e => e.status !== STATUS_CONTRACT.CLOSED && !cancelEidSet.has(e.id));
  if (eligibleList.length === 0) {
    container.innerHTML = `<div style="padding:15px; text-align:center; color:var(--text-muted); font-size:12px;">Hiện không có cuộc bầu cử nào khả dụng để hủy bỏ (các kỳ đã hoàn tất hoặc đã hủy vĩnh viễn).</div>`;
    return;
  }

  const prevChecked = new Set(
    Array.from(container.querySelectorAll(".cancel-chk:checked:not([disabled])")).map(el => Number(el.value))
  );

  container.innerHTML = eligibleList.slice().reverse().map(e => {
    const isCancelled = cancelEidSet.has(e.id);
    const cancelItem = cancelAnnouncements.find(a => Number(a.electionId) === Number(e.id));
    const cancelReason = cancelItem?.reason || localStorage.getItem(`cancelled_reason_${e.id}`) || 'Đã hủy vĩnh viễn';

    const badgeHtml = isCancelled
      ? `<span class="badge badge-danger" style="font-weight:700;">Đã hủy vĩnh viễn</span>`
      : `<span class="badge ${e.status === STATUS_CONTRACT.VOTING ? 'badge-success' : 'badge-warning'}" style="font-size:11px;">
           ${e.status === STATUS_CONTRACT.VOTING ? 'Đang bỏ phiếu' : 'Sắp diễn ra'}
         </span>`;

    const isChecked = !isCancelled && (prevChecked.has(e.id) || e.id === currentElectionId);

    return `
      <label style="display:flex; align-items:center; justify-content:space-between; padding:10px 12px; border-bottom:1px solid #fee2e2; cursor:${isCancelled ? 'not-allowed' : 'pointer'}; user-select:none; transition:background 0.2s; background:${isCancelled ? '#fff1f2' : '#fff'}; border-radius:6px; margin-bottom:4px;" ${!isCancelled ? 'onmouseover="this.style.background=\'#ffe4e6\'" onmouseout="this.style.background=\'#fff\'"' : ''}>
        <div style="display:flex; align-items:center; gap:10px;">
          <input type="checkbox" class="cancel-chk" value="${e.id}" data-cancelled="${isCancelled ? '1' : '0'}" ${isCancelled ? "disabled" : (isChecked ? "checked" : "")} style="width:16px; height:16px; cursor:${isCancelled ? 'not-allowed' : 'pointer'}; accent-color:#e11d48; ${isCancelled ? 'opacity:0.35;' : ''}">
          <div>
            <div style="font-weight:700; font-size:13px; color:#1e293b;">#${e.id} — ${escapeHtml(e.title)}</div>
            <div style="font-size:11.5px; color:${isCancelled ? '#be123c' : 'var(--text-muted)'}; margin-top:2px;">
              ${isCancelled ? `Đã dừng vĩnh viễn: ${escapeHtml(cancelReason)}` : `${e.seats} ghế • ${e.candidateCount} ứng viên`}
            </div>
          </div>
        </div>
        <div>${badgeHtml}</div>
      </label>
    `;
  }).join("");
}

function adminSelectAllCancelable(selectAll) {
  const checkboxes = document.querySelectorAll("#cancelChecklistContainer .cancel-chk:not([disabled])");
  checkboxes.forEach(chk => { chk.checked = selectAll; });
}

function openCancelElectionModal() {
  if (!assertAdmin()) return;
  const checkboxes = document.querySelectorAll("#cancelChecklistContainer .cancel-chk:checked:not([disabled])");
  if (checkboxes.length === 0) {
    showToast("Vui lòng tích chọn ít nhất một cuộc bầu cử chưa bị hủy để tiến hành hủy bỏ vĩnh viễn!", "warning");
    return;
  }

  const selectedListEl = document.getElementById("modalCancelSelectedList");
  const selectedInfo = [];
  checkboxes.forEach(chk => {
    const id = Number(chk.value);
    const el = allElections.find(e => e.id === id);
    selectedInfo.push(`Kỳ #${id}: ${el?.title || 'Bầu cử'}`);
  });

  if (selectedListEl) {
    selectedListEl.innerHTML = selectedInfo.map(str => `<div>• <strong>${escapeHtml(str)}</strong></div>`).join("");
  }

  const authorEl = document.getElementById("modalCancelAuthor");
  if (authorEl) authorEl.textContent = currentAccountInfo?.name || "Admin";

  const timeEl = document.getElementById("modalCancelTimestamp");
  if (timeEl) timeEl.textContent = new Date().toLocaleString("vi-VN");

  const presetSel = document.getElementById("modalCancelReasonPreset");
  const textarea = document.getElementById("modalCancelReasonText");
  if (presetSel && textarea) {
    if (presetSel.value === "custom") {
      textarea.style.display = "block";
    } else {
      textarea.style.display = "none";
      textarea.value = presetSel.value;
    }
  }

  const modal = document.getElementById("modalCancelElection");
  if (modal) modal.style.display = "flex";
}

function closeCancelElectionModal() {
  const modal = document.getElementById("modalCancelElection");
  if (modal) modal.style.display = "none";
}

function onCancelReasonPresetChange(val) {
  const textarea = document.getElementById("modalCancelReasonText");
  if (!textarea) return;
  if (val === "custom") {
    textarea.style.display = "block";
    textarea.value = "";
    textarea.placeholder = "Nhập chi tiết lý do hủy/dừng để giải trình với cổ đông...";
    textarea.focus();
  } else {
    textarea.style.display = "none";
    textarea.value = val;
  }
}

let _pendingCancelElectionIds = [];
let _pendingCancelReason = "";

async function adminConfirmCancelElection() {
  if (!assertAdmin()) return;
  const checkboxes = document.querySelectorAll("#cancelChecklistContainer .cancel-chk:checked:not([disabled])");
  if (checkboxes.length === 0) {
    showToast("Vui lòng tích chọn cuộc bầu cử chưa bị hủy!", "warning");
    return;
  }

  const presetSel = document.getElementById("modalCancelReasonPreset");
  const textarea = document.getElementById("modalCancelReasonText");
  let reason = "";
  if (presetSel && presetSel.value !== "custom") {
    reason = (presetSel.value || "").trim();
  } else if (textarea) {
    reason = (textarea.value || "").trim();
  }

  if (!reason) {
    showToast("Vui lòng cung cấp lý do hủy bỏ vĩnh viễn cuộc bầu cử!", "warning");
    return;
  }

  const selectedIds = Array.from(checkboxes).map(chk => Number(chk.value));
  _pendingCancelElectionIds = selectedIds;
  _pendingCancelReason = reason;

  const selectedTitles = selectedIds.map(id => {
    const el = allElections.find(e => e.id === id);
    return `Kỳ #${id}: ${el?.title || 'Cuộc bầu cử'}`;
  });

  const detailsBox = document.getElementById("confirmCancelDetailsBox");
  if (detailsBox) {
    detailsBox.innerHTML = `
      <div style="font-weight:700; color:#0f172a; margin-bottom:4px;">Kỳ bầu cử được chọn (${selectedIds.length}):</div>
      <div style="color:#b91c1c; font-weight:600; margin-bottom:8px;">${selectedTitles.map(t => `• ${escapeHtml(t)}`).join("<br>")}</div>
      <div style="font-weight:700; color:#0f172a; margin-bottom:2px;">Lý do giải trình gửi đến toàn bộ cổ đông:</div>
      <div style="color:#475569; font-style:italic; background:#fff; padding:6px 10px; border-radius:4px; border:1px solid #e2e8f0;">"${escapeHtml(reason)}"</div>
    `;
  }

  const confirmModal = document.getElementById("modalConfirmPermanentCancel");
  if (confirmModal) confirmModal.style.display = "flex";
}

function closeConfirmPermanentCancelModal() {
  const modal = document.getElementById("modalConfirmPermanentCancel");
  if (modal) modal.style.display = "none";
}

async function executePermanentCancelElection() {
  closeConfirmPermanentCancelModal();
  const selectedIds = _pendingCancelElectionIds;
  const reason = _pendingCancelReason;

  if (!selectedIds || selectedIds.length === 0 || !reason) {
    showToast("Không tìm thấy thông tin kỳ bầu cử cần hủy!", "danger");
    return;
  }

  showToast(`Đang phát thông báo dừng và hủy vĩnh viễn ${selectedIds.length} kỳ bầu cử...`, "primary");

  const authorName = currentAccountInfo?.name || currentAccountInfo?.address || "Admin";
  const nowIso = new Date().toISOString();

  // 1. Cập nhật localStorage ngay lập tức để đồng bộ giao diện tức thì
  let announcements = [];
  try {
    announcements = JSON.parse(localStorage.getItem("election_announcements_cache") || "[]");
    if (!Array.isArray(announcements)) announcements = [];
  } catch {
    announcements = [];
  }

  for (const id of selectedIds) {
    const election = allElections.find(e => e.id === id);
    const title = election?.title || `Cuộc bầu cử #${id}`;

    localStorage.setItem(`cancelled_election_${id}`, "true");
    localStorage.setItem(`cancelled_reason_${id}`, reason);
    localStorage.setItem(`paused_election_${id}`, "true");

    const existingIdx = announcements.findIndex(a => Number(a.electionId) === Number(id));
    const newAnn = {
      electionId: id,
      title: title,
      actionType: "CANCEL",
      reason: reason,
      author: authorName,
      createdAt: nowIso
    };
    if (existingIdx >= 0) {
      announcements[existingIdx] = newAnn;
    } else {
      announcements.unshift(newAnn);
    }

    addLog(`Admin hủy vĩnh viễn kỳ #${id}: "${reason}"`);

    // Lưu vào backend REST API (chạy bất đồng bộ)
    try {
      fetch("/api/announcements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newAnn)
      }).catch(e => console.warn("Backend announcement post failed:", e));
    } catch {}
  }

  localStorage.setItem("election_announcements_cache", JSON.stringify(announcements));

  closeCancelElectionModal();
  showToast(`Đã hủy vĩnh viễn ${selectedIds.length} kỳ bầu cử và phát thông báo đến toàn bộ thành viên.`, "success");

  await refreshAllScreensAfterLifecycleChange();
}

function adminRestoreCancelledElections() {
  showToast("Quy chế bầu cử quy định: Quyết định hủy bỏ kỳ bầu cử là vĩnh viễn, không thể khôi phục!", "warning");
}

function adminQuickRestoreCancelled(id) {
  showToast("Quy chế bầu cử quy định: Quyết định hủy bỏ kỳ bầu cử là vĩnh viễn, không thể khôi phục!", "warning");
}

async function refreshAllScreensAfterLifecycleChange() {
  populateAdminSelector();
  populateVoterSelector();

  if (currentElectionId !== null) {
    await adminSelectElection(currentElectionId);
  }
  if (voterCurrentElectionId !== null) {
    await voterSelectElection(voterCurrentElectionId);
  }

  await renderAdminUnifiedElectionList();
  renderUpcomingChecklist();
  renderActiveChecklist();
  renderCancelChecklist();
  renderVoterAlertBanner();
  renderAdminAlertBanner();
  await checkAndRenderElectedShareholderNotice();

  renderAllElectionsResults('voterAllElections');
  renderAllElectionsResults('guestAllElections');
  renderAllElectionsResults('allElectionsListAdmin');
  updateActiveElectionCount();
}

function getDismissedAnnouncements() {
  try {
    const data = JSON.parse(sessionStorage.getItem("dismissed_announcements") || "[]");
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function dismissAnnouncement(announcementKey) {
  const dismissed = getDismissedAnnouncements();
  if (!dismissed.includes(String(announcementKey))) {
    dismissed.push(String(announcementKey));
    sessionStorage.setItem("dismissed_announcements", JSON.stringify(dismissed));
  }
  renderVoterAlertBanner();
  renderAdminAlertBanner();
}

function renderAlertBannerHtml(containerId) {
  const banner = document.getElementById(containerId);
  if (!banner) return;

  const dismissed = getDismissedAnnouncements();
  const allAnnouncements = getCachedAnnouncements();
  // Lọc các thông báo chưa bị người dùng bấm tắt (dấu x)
  const announcements = allAnnouncements.filter(a => {
    const key = String(a.id || `election_${a.electionId}_${a.createdAt}`);
    return !dismissed.includes(key);
  });

  if (announcements.length === 0) {
    banner.style.display = "none";
    banner.innerHTML = "";
    return;
  }

  // Hiển thị các thông báo hủy bỏ khẩn cấp gần nhất kèm nút tắt (X)
  banner.style.display = "block";
  banner.innerHTML = announcements.slice(0, 3).map(a => {
    const key = String(a.id || `election_${a.electionId}_${a.createdAt}`);
    return `
      <div style="background: linear-gradient(135deg, #fff1f2 0%, #ffe4e6 100%); border: 1.5px solid #f43f5e; border-radius: 10px; padding: 14px 18px; margin-bottom: 10px; box-shadow: 0 4px 12px rgba(225,29,72,0.1); position: relative;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
          <div style="font-weight:800; font-size:14px; color:#9f1239; display:flex; align-items:center; gap:8px;">
            <span>THÔNG BÁO KHẨN CẤP: HỦY VĨNH VIỄN KỲ BẦU CỬ #${a.electionId}</span>
          </div>
          <div style="display:flex; align-items:center; gap:12px;">
            <span style="font-size:11.5px; color:#be123c; font-weight:600;">
              ${new Date(a.createdAt).toLocaleString('vi-VN')}
            </span>
            <button type="button" onclick="dismissAnnouncement('${key}')" title="Tắt thông báo này" style="background:#ffe4e6; border:1.5px solid #f43f5e; color:#9f1239; border-radius:50%; width:24px; height:24px; display:inline-flex; align-items:center; justify-content:center; cursor:pointer; font-size:13px; font-weight:bold; line-height:1; transition:all 0.2s; padding:0;" onmouseover="this.style.background='#f43f5e'; this.style.color='#fff';" onmouseout="this.style.background='#ffe4e6'; this.style.color='#9f1239';">
              ✕
            </button>
          </div>
        </div>
        <div style="font-size:13px; color:#881337; margin-top:6px; line-height:1.5;">
          <strong>Lý do giải trình:</strong> ${escapeHtml(a.reason)}
        </div>
        <div style="font-size:11.5px; color:#be123c; margin-top:6px; display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
          <span>Quyết định bởi Ban Quản Trị / BKS: <strong>${escapeHtml(a.author)}</strong></span>
          <span>•</span>
          <span>Quyết định hủy bỏ là VĨNH VIỄN (không thể khôi phục). Toàn bộ hoạt động bỏ phiếu và kết quả của kỳ này đã bị vô hiệu hóa.</span>
        </div>
      </div>
    `;
  }).join("");
}

function renderVoterAlertBanner() {
  renderAlertBannerHtml("voterElectionAlertBanner");
}

function renderAdminAlertBanner() {
  renderAlertBannerHtml("adminElectionAlertBanner");
}

// 3. Dừng khẩn cấp toàn bộ hệ thống (Áp dụng cho TẤT CẢ cuộc bầu cử trên Smart Contract)
let _pendingPauseTargetState = false; // true: pausing, false: unpausing

async function adminTogglePause() {
  if (!assertAdmin()) return;
  try {
    let paused = isPaused;
    if (electionContract) {
      paused = await electionContract.paused().catch(() => isPaused);
    }
    _pendingPauseTargetState = !paused;

    const modal = document.getElementById("modalConfirmPauseSystem");
    const titleEl = document.getElementById("confirmPauseTitle");
    const iconEl = document.getElementById("confirmPauseIcon");
    const largeIconEl = document.getElementById("confirmPauseLargeIcon");
    const headingEl = document.getElementById("confirmPauseHeading");
    const descEl = document.getElementById("confirmPauseDesc");
    const headerEl = document.getElementById("confirmPauseHeader");
    const noteEl = document.getElementById("confirmPauseNoteBox");
    const btnConfirm = document.getElementById("btnConfirmExecutePause");

    if (paused) {
      // Đang pause -> chuẩn bị unpause (mở lại)
      if (titleEl) titleEl.textContent = "Xác Nhận Kích Hoạt Lại Toàn Bộ Hệ Thống";
      if (iconEl) iconEl.textContent = "▶️";
      if (largeIconEl) largeIconEl.textContent = "▶️";
      if (headingEl) {
        headingEl.textContent = "Bạn có chắc chắn muốn KÍCH HOẠT LẠI toàn bộ hệ thống bầu cử?";
        headingEl.style.color = "#047857";
      }
      if (descEl) descEl.textContent = "Hệ thống sẽ dỡ bỏ lệnh đóng băng trên Smart Contract. Các cuộc bầu cử đang diễn ra sẽ tiếp tục nhận phiếu của cử tri và mở lại toàn bộ chức năng.";
      if (headerEl) headerEl.style.background = "linear-gradient(135deg, #ecfdf5 0%, #d1fae5 100%)";
      if (noteEl) {
        noteEl.style.background = "#f0fdf4";
        noteEl.style.borderColor = "#bbf7d0";
        noteEl.style.color = "#166534";
      }
      if (btnConfirm) {
        btnConfirm.className = "btn btn-success";
        btnConfirm.textContent = "▶️ Xác Nhận Mở Lại Hệ Thống";
        btnConfirm.style.background = "#059669";
        btnConfirm.style.borderColor = "#047857";
      }
    } else {
      // Đang bình thường -> chuẩn bị pause (tạm dừng)
      if (titleEl) titleEl.textContent = "Xác Nhận Tạm Dừng Khẩn Cấp Toàn Bộ Hệ Thống";
      if (iconEl) iconEl.textContent = "!";
      if (largeIconEl) largeIconEl.textContent = "!";
      if (headingEl) {
        headingEl.textContent = "Bạn có chắc chắn muốn TẠM DỪNG KHẨN CẤP toàn bộ hệ thống bầu cử?";
        headingEl.style.color = "#991b1b";
      }
      if (descEl) descEl.textContent = "Khi tạm dừng khẩn cấp trên Smart Contract, toàn bộ các cuộc bầu cử đang diễn ra sẽ bị đóng băng ngay lập tức, các nút bỏ phiếu của cử tri bị khóa và không thể khởi tạo kỳ mới.";
      if (headerEl) headerEl.style.background = "linear-gradient(135deg, #fff1f2 0%, #fee2e2 100%)";
      if (noteEl) {
        noteEl.style.background = "#fef2f2";
        noteEl.style.borderColor = "#fecdd3";
        noteEl.style.color = "#991b1b";
      }
      if (btnConfirm) {
        btnConfirm.className = "btn btn-danger";
        btnConfirm.textContent = "Xác nhận tạm dừng khẩn cấp";
        btnConfirm.style.background = "#dc2626";
        btnConfirm.style.borderColor = "#b91c1c";
      }
    }

    if (modal) modal.style.display = "flex";
  } catch (err) {
    showToast("Lỗi kiểm tra trạng thái tạm dừng: " + parseErrorMessage(err), "danger");
  }
}

function closeConfirmPauseSystemModal() {
  const modal = document.getElementById("modalConfirmPauseSystem");
  if (modal) modal.style.display = "none";
}

async function executeAdminTogglePause() {
  closeConfirmPauseSystemModal();
  showLoadingOverlay("Đang gửi giao dịch điều khiển hệ thống lên Smart Contract...");
  try {
    const paused = await electionContract.paused();
    let tx;
    if (paused) {
      showToast("Đang gửi giao dịch kích hoạt lại hệ thống lên blockchain...", "primary");
      tx = await electionContract.unpause();
      await tx.wait(1);
      showToast("✅ Đã kích hoạt lại toàn bộ hệ thống bầu cử thành công!", "success");
      addLog(`Admin unpause toàn bộ hệ thống (tx: ${tx.hash})`);
    } else {
      showToast("Đang gửi giao dịch tạm dừng khẩn cấp lên blockchain...", "primary");
      tx = await electionContract.pause();
      await tx.wait(1);
      showToast("Toàn bộ hệ thống bầu cử đã được tạm dừng khẩn cấp.", "warning");
      addLog(`Admin kích hoạt tạm dừng khẩn cấp toàn hệ thống (tx: ${tx.hash})`);
    }
    isPaused = !paused;
    await loadAllElections();
  } catch (err) {
    showToast("Lỗi thao tác tạm dừng: " + parseErrorMessage(err), "danger");
  } finally {
    hideLoadingOverlay();
  }
}

// ============================================================
// BÁO LỖI THÂN THIỆN (ERROR PARSER)
// ============================================================
function parseErrorMessage(err) {
  if (!err) return "Lỗi không xác định";
  const str = String(err.reason || err.message || err);
  if (str.includes("Already voted")) return "Cổ đông này đã bỏ phiếu rồi! Mỗi cổ đông chỉ được bỏ phiếu 1 lần duy nhất.";
  if (str.includes("AccessControlUnauthorizedAccount")) return "Tài khoản hiện tại không có quyền Admin!";
  if (str.includes("No voting power")) return "Tài khoản không có cổ phần tại thời điểm chốt snapshot!";
  if (str.includes("Exceeds voting power")) return "Tổng số phiếu phân bổ vượt quá số phiếu tối đa bạn sở hữu!";
  if (str.includes("Ids must be ascending")) return "Danh sách ID ứng viên phải tăng dần và không trùng lặp!";
  if (str.includes("Voting not ended")) return "Chưa hết thời hạn bỏ phiếu!";
  if (str.includes("Voting ended")) return "Cuộc bầu cử đã hết thời hạn bỏ phiếu!";
  if (str.includes("EnforcedPause")) return "Hệ thống đang tạm dừng khẩn cấp!";
  if (str.includes("Invalid election status")) return "Trạng thái cuộc bầu cử không hợp lệ cho thao tác này!";
  if (str.includes("Not enough candidates")) return "Chưa đủ số lượng ứng viên (cần ít nhất bằng số ghế HĐQT)!";
  if (str.includes("Too many candidates")) return "Đã đạt giới hạn tối đa số ứng viên (50)!";
  return err.reason || err.shortMessage || err.message || "Lỗi giao dịch blockchain";
}

// ============================================================
// CHUYỂN TAB GIAO DIỆN
// ============================================================
function switchTab(tabId, btn) {
  const parentSection = btn.closest(".role-screen") || document;
  parentSection.querySelectorAll(".tab-content").forEach(el => el.classList.remove("active"));
  
  const tabsContainer = btn.closest(".tabs") || btn.closest(".admin-sidebar-nav") || parentSection;
  tabsContainer.querySelectorAll(".tab-btn, .admin-nav-btn").forEach(el => el.classList.remove("active"));
  
  const targetTab = document.getElementById(tabId);
  if (targetTab) targetTab.classList.add("active");
  btn.classList.add("active");

  const breadcrumbEl = document.getElementById("adminActiveTabBreadcrumb");
  if (breadcrumbEl) {
    if (tabId === "adminPanelTab") breadcrumbEl.innerHTML = "Quản trị cuộc bầu cử";
    if (tabId === "adminWalletsTab") breadcrumbEl.innerHTML = "Ví &amp; cổ phần nội bộ";
    if (tabId === "adminCandidatesTab") breadcrumbEl.innerHTML = "🎯 Quản lý ứng viên đã ứng cử";
    if (tabId === "adminResultsTab") breadcrumbEl.innerHTML = "Kết quả &amp; giám sát";
    if (tabId === "adminLogsTab") breadcrumbEl.innerHTML = "Nhật ký blockchain";
  }

  const voterBreadcrumbEl = document.getElementById("voterActiveTabBreadcrumb");
  if (voterBreadcrumbEl) {
    if (tabId === "voterOverviewTab") voterBreadcrumbEl.innerHTML = "Quản lý chung &amp; Tài khoản";
    if (tabId === "voterVotingTab") voterBreadcrumbEl.innerHTML = "Bỏ phiếu bầu dồn";
    if (tabId === "voterTransferTab") voterBreadcrumbEl.innerHTML = "Chuyển nhượng cổ phần";
    if (tabId === "voterResultsTab") voterBreadcrumbEl.innerHTML = "Kỳ bầu cử &amp; Kết quả";
    if (tabId === "voterHistoryTab") voterBreadcrumbEl.innerHTML = "Lịch sử bỏ phiếu";
    if (tabId === "voterCandidateHistoryTab") voterBreadcrumbEl.innerHTML = "Lịch sử ứng cử HĐQT";
  }

  const guestBreadcrumbEl = document.getElementById("guestActiveTabBreadcrumb");
  if (guestBreadcrumbEl) {
    if (tabId === "guestResultsTab") guestBreadcrumbEl.innerHTML = "Cuộc bầu cử &amp; Kết quả";
  }

  // Quản lý hiển thị Thẻ Thông Tin Tổng Quan (globalStatsCard):
  // Chỉ hiển thị ở tab điều hành chính (adminPanelTab / voterOverviewTab), ẩn ở các màn chuyên biệt (Chuyển nhượng, Lịch sử, Kết quả, Ví...)
  const statsCard = document.getElementById("globalStatsCard");
  if (statsCard) {
    const isMainOverviewTab = (tabId === "adminPanelTab" || tabId === "voterOverviewTab");
    statsCard.style.display = isMainOverviewTab ? "" : "none";
  }

  if (tabId === "voterOverviewTab" || tabId === "voterCandidateHistoryTab") {
    renderCandidateDashboardSection();
  }

  if (tabId === "adminPanelTab") {
    renderAdminUnifiedElectionList();
    renderUpcomingChecklist();
    renderActiveChecklist();
    renderCancelChecklist();
  }
  if (tabId === "adminCandidatesTab") {
    renderAdminCandidatesTab();
  }
  if (tabId === "voterVotingTab" && voterCurrentElectionId) {
    voterSelectElection(voterCurrentElectionId);
  }
  if (tabId === "voterTransferTab") populateTransferForm();
  if (tabId === "voterHistoryTab") loadVoteHistory();
  if (tabId === "voterResultsTab") renderAllElectionsResults("voterAllElections");
  if (tabId === "guestResultsTab") renderAllElectionsResults("guestAllElections");
  if (tabId === "adminResultsTab") { loadResults(); renderAllElectionsResults("allElectionsListAdmin"); }
  if (tabId === "adminWalletsTab") {
    fetchCompanyWallets();
  }
}

function switchAdminTab(tabId) {
  const btn = document.querySelector(`.admin-sidebar-nav [data-tab="${tabId}"]`) || document.getElementById("btnNavAdminCandidates");
  if (btn) {
    switchTab(tabId, btn);
  } else {
    document.querySelectorAll(".role-screen .tab-content").forEach(el => el.classList.remove("active"));
    const target = document.getElementById(tabId);
    if (target) target.classList.add("active");
    if (tabId === "adminCandidatesTab") {
      renderAdminCandidatesTab();
    }
  }
}

// ============================================================
// QUẢN LÝ ỨNG VIÊN HĐQT ĐÃ ỨNG CỬ & KẾT QUẢ TRÚNG CỬ
// ============================================================
let adminCandidatesCache = [];

async function renderAdminCandidatesTab(forceRefresh = false) {
  const tbody = document.getElementById("adminCandidatesTableBody");
  if (!tbody) return;

  if (forceRefresh) {
    tbody.innerHTML = `
      <tr>
        <td colspan="8" style="text-align:center; padding:30px; color:var(--text-muted);">
          <div style="display:inline-block; animation:spin 1s linear infinite; margin-right:8px;">⏳</div>
          Đang đồng bộ dữ liệu ứng viên từ Smart Contract và IPFS...
        </td>
      </tr>
    `;
    if (typeof fetchCompanyWallets === "function") await fetchCompanyWallets(false);
    if (typeof loadAllElections === "function") await loadAllElections();
  }

  try {
    const list = [];
    const participatedWallets = new Set();
    const participatedNames = new Set();

    // 1. Quét tất cả các cuộc bầu cử
    for (const e of allElections) {
      let winners = [];
      if (Number(e.status) === STATUS_CONTRACT.CLOSED && electionContract) {
        try {
          const res = await electionContract.getWinners(e.id);
          winners = (res[0] || []).map(w => Number(w));
        } catch (wErr) {
          console.warn(`Lỗi lấy winners kỳ #${e.id}:`, wErr);
        }
      }

      const count = Number(e.candidateCount) || 0;
      for (let i = 0; i < count; i++) {
        let cName = `Ứng viên #${i}`;
        let cCid = "";
        let cVotes = 0n;

        if (electionContract) {
          try {
            const cData = await electionContract.getCandidate(e.id, i);
            cName = cData[0] || cName;
            cCid = cData[1] || "";
            cVotes = cData[2] || 0n;
          } catch (cErr) {
            console.warn(`Lỗi lấy ứng viên ${i} kỳ ${e.id}:`, cErr);
          }
        }

        // Tách ví từ chuỗi tên (nếu có format: Tên [0x...])
        let candWallet = "";
        const walletMatch = cName.match(/0x[a-fA-F0-9]{40}/i);
        if (walletMatch) {
          candWallet = walletMatch[0];
        }

        // Tên hiển thị thuần
        const pureName = cName.split("[")[0].split("(")[0].trim();

        // Đối chiếu trong companyWallets để lấy thêm thông tin
        let matchedWallet = null;
        if (candWallet) {
          matchedWallet = companyWallets.find(w => w.address && w.address.toLowerCase() === candWallet.toLowerCase());
        }
        if (!matchedWallet && pureName) {
          matchedWallet = companyWallets.find(w => (w.name || "").toLowerCase().trim() === pureName.toLowerCase());
          if (matchedWallet && !candWallet) candWallet = matchedWallet.address;
        }

        if (candWallet) participatedWallets.add(candWallet.toLowerCase());
        if (pureName) participatedNames.add(pureName.toLowerCase());

        // Xác định kết quả trúng cử
        let status = "running";
        if (Number(e.status) === STATUS_CONTRACT.CLOSED) {
          status = winners.includes(i) ? "elected" : "not_elected";
        } else if (Number(e.status) === STATUS_CONTRACT.VOTING) {
          status = "running";
        } else {
          status = "running"; // Registration
        }

        let roleDesc = "Ứng viên HĐQT";
        if (matchedWallet) {
          if (matchedWallet.role === "voter_candidate") roleDesc = "Cổ đông & Ứng viên";
          else if (matchedWallet.role === "candidate") roleDesc = "Ứng viên HĐQT";
          else if (matchedWallet.isCandidate) roleDesc = "Cổ đông & Ứng viên";
        }

        list.push({
          candidateIndex: i,
          name: pureName || cName,
          fullName: cName,
          wallet: candWallet,
          profileCid: cCid,
          title: (matchedWallet && matchedWallet.title) ? matchedWallet.title : "Thành viên ứng cử HĐQT",
          roleDesc: roleDesc,
          electionId: e.id,
          electionTitle: e.title,
          electionStatus: Number(e.status),
          votes: Number(cVotes),
          status: status, // "elected" | "running" | "not_elected"
          isApproved: true
        });
      }
    }

    // 2. Bổ sung các ứng viên đã được Admin duyệt trong Danh bạ ví nhưng chưa nạp vào kỳ nào
    for (const w of companyWallets) {
      if ((w.isCandidate || w.role === "candidate" || w.role === "voter_candidate") && w.role !== "admin") {
        const wAddrLower = (w.address || "").toLowerCase();
        const wNameLower = (w.name || "").toLowerCase().trim();

        if (!participatedWallets.has(wAddrLower) && !participatedNames.has(wNameLower)) {
          list.push({
            candidateIndex: null,
            name: w.name,
            fullName: w.name,
            wallet: w.address,
            profileCid: "",
            title: w.title || "Nhân sự được phê duyệt",
            roleDesc: w.role === "voter_candidate" ? "Cổ đông & Ứng viên" : "Ứng viên HĐQT",
            electionId: null,
            electionTitle: "Chưa tham gia kỳ nào",
            electionStatus: null,
            votes: 0,
            status: "pending", // "⭐ Đã duyệt - Chưa nạp kỳ nào"
            isApproved: true
          });
        }
      }
    }

    adminCandidatesCache = list;

    // 3. Cập nhật các thẻ thống kê
    const totalCount = list.length;
    const activeCount = list.filter(c => c.status === "running").length;
    const electedCount = list.filter(c => c.status === "elected").length;
    const finishedCount = list.filter(c => c.status === "elected" || c.status === "not_elected").length;
    const rate = finishedCount > 0 ? Math.round((electedCount / finishedCount) * 100) : 0;

    setText("statAdminCandTotal", totalCount);
    setText("statAdminCandActive", activeCount);
    setText("statAdminCandElected", electedCount);
    setText("statAdminCandRate", `${rate}%`);

    // 4. Cập nhật dropdown bộ lọc kỳ bầu cử (#candidateElectionFilter)
    const electionFilter = document.getElementById("candidateElectionFilter");
    if (electionFilter) {
      const currentVal = electionFilter.value;
      let opts = '<option value="">-- Tất cả kỳ bầu cử --</option>';
      allElections.forEach(e => {
        const statusLabel = Number(e.status) === STATUS_CONTRACT.CLOSED ? "[Đã đóng]" : (Number(e.status) === STATUS_CONTRACT.VOTING ? "[Đang bầu]" : "[Đăng ký]");
        opts += `<option value="${e.id}">Kỳ #${e.id}: ${e.title} ${statusLabel}</option>`;
      });
      opts += '<option value="pending">⭐ Chưa nạp vào kỳ nào</option>';
      electionFilter.innerHTML = opts;
      if (currentVal) electionFilter.value = currentVal;
    }

    // 5. Render bảng theo bộ lọc hiện tại
    filterAdminCandidatesTable();

    if (forceRefresh) showToast("Đã đồng bộ danh sách ứng viên HĐQT thành công!", "success");
  } catch (err) {
    console.error("Lỗi renderAdminCandidatesTab:", err);
    tbody.innerHTML = `
      <tr>
        <td colspan="8" style="text-align:center; padding:30px; color:#ef4444;">
          Lỗi tải danh sách ứng viên: ${parseErrorMessage(err)}
        </td>
      </tr>
    `;
  }
}

function filterAdminCandidatesTable() {
  const tbody = document.getElementById("adminCandidatesTableBody");
  if (!tbody) return;

  const query = (document.getElementById("candidateSearchInput")?.value || "").trim().toLowerCase();
  const eidFilter = document.getElementById("candidateElectionFilter")?.value || "";
  const statusFilter = document.getElementById("candidateStatusFilter")?.value || "";

  const filtered = adminCandidatesCache.filter(c => {
    // Tìm kiếm text
    if (query) {
      const matchName = (c.name || "").toLowerCase().includes(query);
      const matchWallet = (c.wallet || "").toLowerCase().includes(query);
      const matchTitle = (c.title || "").toLowerCase().includes(query);
      const matchElection = (c.electionTitle || "").toLowerCase().includes(query);
      if (!matchName && !matchWallet && !matchTitle && !matchElection) return false;
    }

    // Lọc theo kỳ
    if (eidFilter) {
      if (eidFilter === "pending") {
        if (c.electionId !== null) return false;
      } else {
        if (String(c.electionId) !== String(eidFilter)) return false;
      }
    }

    // Lọc theo trạng thái
    if (statusFilter) {
      if (c.status !== statusFilter) return false;
    }

    return true;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="8" style="text-align:center; padding:36px; color:var(--text-muted);">
          🔍 Không tìm thấy ứng viên nào phù hợp với bộ lọc tìm kiếm.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = filtered.map((c, idx) => {
    // Avatar
    const avatarLetter = (c.name || "U").charAt(0).toUpperCase();
    const avatarHtml = `<div class="cand-cell-avatar">${avatarLetter}</div>`;

    // Wallet HTML
    let walletHtml = `<span style="color:var(--text-muted); font-size:12px;">Chưa gán ví</span>`;
    if (c.wallet) {
      const shortAddr = `${c.wallet.substring(0, 6)}...${c.wallet.substring(38)}`;
      const etherscanUrl = `https://sepolia.etherscan.io/address/${c.wallet}`;
      walletHtml = `
        <div style="display:flex; align-items:center; gap:6px;">
          <code style="font-family:var(--font-mono); font-size:12px; background:#f1f5f9; padding:2px 5px; border-radius:4px;" title="${c.wallet}">${shortAddr}</code>
          <button type="button" class="btn btn-outline btn-sm" style="padding:1px 5px; font-size:10px;" onclick="copyToClipboard('${c.wallet}', 'Địa chỉ ví')">Copy</button>
          <a href="${etherscanUrl}" target="_blank" rel="noopener noreferrer" style="font-size:11px; text-decoration:none;" title="Xem trên Sepolia Etherscan">🔗</a>
        </div>
      `;
    }

    // Internal role badge
    const roleBadge = c.roleDesc.includes("Cổ đông") 
      ? `<span class="badge" style="background:#ede9fe; color:#6d28d9; border:1px solid #ddd6fe; font-size:11px;">👑 ${c.roleDesc}</span>`
      : `<span class="badge" style="background:#e0f2fe; color:#0369a1; border:1px solid #bae6fd; font-size:11px;">🎯 ${c.roleDesc}</span>`;

    // Election info (kèm loại bầu cử & khung nhiệm kỳ)
    let electionHtml = `<span style="color:var(--text-muted); font-size:12px;">⭐ Chưa tham gia kỳ nào</span>`;
    if (c.electionId) {
      const matchedEl = allElections.find(el => Number(el.id) === Number(c.electionId));
      const typeLabel = matchedEl ? (Number(matchedEl.electionType) === 0 ? "Nhiệm kỳ chính" : "Bổ sung") : "";
      const termLabel = (matchedEl && matchedEl.termStartTime > 0 && matchedEl.termEndTime > 0)
        ? `${new Date(matchedEl.termStartTime * 1000).toLocaleDateString("vi-VN")} - ${new Date(matchedEl.termEndTime * 1000).toLocaleDateString("vi-VN")}`
        : "";
      electionHtml = `
        <div>
          <strong style="color:#1e3a8a; font-size:12.5px;">Kỳ #${c.electionId} ${typeLabel ? `(${typeLabel})` : ""}</strong>
          <div style="font-size:11.5px; color:#64748b; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:220px;" title="${c.electionTitle}">
            ${c.electionTitle}
          </div>
          ${termLabel ? `<div style="font-size:11px; color:#0f766e;">🗓️ Nhiệm kỳ: ${termLabel}</div>` : ""}
        </div>
      `;
    }

    // Votes
    const votesHtml = c.electionId !== null 
      ? `<span class="cand-votes-badge">${c.votes.toLocaleString()} phiếu</span>`
      : `<span style="color:var(--text-muted); font-size:12px;">--</span>`;

    // Result status badge
    let statusBadge = "";
    if (c.status === "elected") {
      statusBadge = `<span class="badge-elected">🏆 Đã Trúng Cử HĐQT</span>`;
    } else if (c.status === "running") {
      statusBadge = `<span class="badge-running">⏳ Đang Tranh Cử</span>`;
    } else if (c.status === "not_elected") {
      statusBadge = `<span class="badge-not-elected">❌ Không Đắc Cử</span>`;
    } else {
      statusBadge = `<span class="badge-approved-pending">⭐ Đã Duyệt - Chưa Nạp</span>`;
    }

    // Actions
    let actionBtn = "";
    if (c.electionId) {
      actionBtn = `
        <button type="button" class="btn btn-outline btn-sm" style="font-size:11px; padding:3px 8px; font-weight:600;" onclick="adminViewCandidateElection(${c.electionId}, '${escapeHtml(c.name)}')" title="Xem bảng kỳ và kết quả ứng cử trực tiếp tại màn này">
          👁️ Xem Kỳ
        </button>
      `;
    } else {
      actionBtn = `
        <button type="button" class="btn btn-primary btn-sm" style="font-size:11px; padding:3px 8px;" onclick="openAddCandidateForPending('${c.name}', '${c.wallet}')" title="Nạp ứng viên này vào kỳ bầu cử">
          ➕ Nạp Kỳ
        </button>
      `;
    }

    return `
      <tr>
        <td data-label="STT" style="text-align:center; font-weight:600; color:#64748b;">${idx + 1}</td>
        <td data-label="Ứng viên HĐQT">
          <div class="cand-cell-info">
            ${avatarHtml}
            <div class="cand-cell-details">
              <span class="cand-cell-name">${c.name}</span>
              <span class="cand-cell-title">${c.title}</span>
              ${c.profileCid ? `<a href="https://purple-fashionable-rooster-653.mypinata.cloud/ipfs/${c.profileCid.replace('ipfs://', '')}" target="_blank" rel="noopener noreferrer" style="font-size:11px; color:#2563eb; text-decoration:none;">📄 Xem hồ sơ IPFS</a>` : ''}
            </div>
          </div>
        </td>
        <td data-label="Địa chỉ ví">${walletHtml}</td>
        <td data-label="Vai trò nội bộ">${roleBadge}</td>
        <td data-label="Kỳ bầu cử">${electionHtml}</td>
        <td data-label="Phiếu bầu" style="text-align:right;">${votesHtml}</td>
        <td data-label="Kết quả trúng cử" style="text-align:center;">${statusBadge}</td>
        <td data-label="Thao tác" style="text-align:center;">${actionBtn}</td>
      </tr>
    `;
  }).join("");
}

async function adminViewCandidateElection(electionId, highlightCandidateName = "") {
  const eid = Number(electionId);
  if (isNaN(eid)) return;

  // GIỮ NGUYÊN MÀN HÌNH "QUẢN LÝ ỨNG VIÊN" (adminCandidatesTab), TUYỆT ĐỐI KHÔNG CHUYỂN TAB
  currentElectionId = eid;

  // 1. Mở popup Modal Bảng Điểm & Kết Quả chi tiết của kỳ đó ngay tại màn này
  if (typeof openElectionScoreboardModal === "function") {
    await openElectionScoreboardModal(eid);
  }

  // 2. Đồng thời nạp và hiển thị Bảng Điểm chi tiết kỳ này ngay dưới danh sách ứng viên (Inline Card)
  await renderAdminCandidateElectionInline(eid, highlightCandidateName);
}

function closeAdminCandidateElectionInline() {
  const card = document.getElementById("adminCandidateElectionInlineCard");
  if (card) card.style.display = "none";
}

async function renderAdminCandidateElectionInline(electionId, highlightName = "") {
  const card = document.getElementById("adminCandidateElectionInlineCard");
  if (!card) return;

  const election = allElections.find(e => e.id === electionId) || await loadSingleElection(electionId);
  if (!election) return;

  const phase = getElectionPhase(election, isPaused);
  card.style.display = "block";

  setText("inlineCandidateElectionTitle", `Bảng Điểm & Kết Quả: Kỳ #${election.id} — ${election.title}`);
  setText("inlineCandidateElectionSub", `Trạng thái: ${phase.label} • Số ghế HĐQT cần bầu: ${election.seats} ghế • Snapshot Block: #${election.snapshotBlock || 'Chưa chốt'}`);

  const phaseBadge = document.getElementById("inlineCandidateElectionPhaseBadge");
  if (phaseBadge) {
    phaseBadge.innerHTML = `<span class="badge ${phase.badgeClass}">${phase.icon} ${phase.label}</span>`;
  }

  // Nạp dữ liệu ứng viên của kỳ từ Smart Contract
  let all = [], totalAllVotes = 0;
  if (electionContract) {
    try {
      for (let i = 0; i < election.candidateCount; i++) {
        const c = await electionContract.getCandidate(election.id, i);
        const v = Number(c[2]);
        totalAllVotes += v;
        all.push({ id: i, name: c[0], profileCid: c[1], votes: v });
      }
    } catch (e) {
      console.warn("Lỗi nạp ứng viên kỳ:", e);
    }
  }

  // Lấy danh sách trúng cử nếu kỳ đã đóng
  let winners = [];
  if (Number(election.status) === STATUS_CONTRACT.CLOSED && electionContract) {
    try {
      const res = await electionContract.getWinners(election.id);
      winners = (res[0] || []).map(w => Number(w));
    } catch (e) {}
  }

  // Sắp xếp theo số phiếu giảm dần
  const sorted = [...all].sort((a, b) => b.votes - a.votes);

  const tbody = document.getElementById("inlineCandidateElectionTableBody");
  if (tbody) {
    if (sorted.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:20px; color:var(--text-muted);">Kỳ này chưa có ứng viên nào trên blockchain.</td></tr>`;
    } else {
      tbody.innerHTML = sorted.map((cand, idx) => {
        const pct = totalAllVotes > 0 ? ((cand.votes / totalAllVotes) * 100).toFixed(1) : 0;
        const isWinner = winners.includes(cand.id);
        
        let statusHtml = "";
        if (Number(election.status) === STATUS_CONTRACT.CLOSED) {
          statusHtml = isWinner 
            ? `<span class="badge-elected">🏆 Đã Đắc Cử HĐQT</span>` 
            : `<span class="badge-not-elected">❌ Không Đắc Cử</span>`;
        } else if (Number(election.status) === STATUS_CONTRACT.VOTING) {
          statusHtml = `<span class="badge-running">⏳ Đang Tranh Cử (Top ${election.seats})</span>`;
        } else {
          statusHtml = `<span class="badge" style="background:#f1f5f9; color:#475569;">Đang Chuẩn Bị</span>`;
        }

        const isHighlighted = highlightName && cand.name.toLowerCase().includes(highlightName.toLowerCase().trim());
        const rowBg = isHighlighted 
          ? 'background:#f5f3ff; font-weight:600;' 
          : (idx < election.seats && Number(election.status) === STATUS_CONTRACT.CLOSED ? 'background:#f0fdf4;' : '');

        return `
          <tr style="${rowBg}">
            <td data-label="Hạng" style="text-align:center; font-weight:700; color:${idx < election.seats ? '#16a34a' : '#64748b'};">
              ${idx === 0 ? '🥇 1' : (idx === 1 ? '🥈 2' : (idx === 2 ? '🥉 3' : `#${idx + 1}`))}
            </td>
            <td data-label="Ứng viên">
              <div style="font-weight:700; color:#1e293b;">
                ${escapeHtml(cand.name)}
                ${isHighlighted ? '<span class="badge" style="background:#8b5cf6; color:#fff; font-size:10px; margin-left:6px;">Ứng viên đang chọn</span>' : ''}
              </div>
            </td>
            <td data-label="Hồ sơ">
              ${cand.profileCid && cand.profileCid !== "N/A" ? `<a href="https://purple-fashionable-rooster-653.mypinata.cloud/ipfs/${cand.profileCid.replace('ipfs://', '')}" target="_blank" rel="noopener noreferrer" style="font-size:11.5px; color:#2563eb;">📄 Xem hồ sơ IPFS</a>` : '<span style="color:var(--text-muted); font-size:12px;">--</span>'}
            </td>
            <td data-label="Số phiếu" style="text-align:right;">
              <strong style="color:#059669; font-size:14px;">${cand.votes.toLocaleString()}</strong> phiếu
            </td>
            <td data-label="Tỷ lệ" style="text-align:right;">
              <span style="font-weight:600; color:#475569;">${pct}%</span>
            </td>
            <td data-label="Trạng thái" style="text-align:center;">
              ${statusHtml}
            </td>
          </tr>
        `;
      }).join("");
    }
  }

  // Cuộn nhẹ xuống bảng chi tiết kỳ
  card.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function openAddCandidateForPending(name, wallet) {
  if (!currentElectionId && allElections.length > 0) {
    const regElection = allElections.find(e => Number(e.status) === STATUS_CONTRACT.REGISTRATION) || allElections[0];
    currentElectionId = regElection.id;
  }
  openAddCandidateModal();
  document.getElementById("candidateNameInput").value = name;
  const wInput = document.getElementById("candidateWalletInput");
  if (wInput) wInput.value = wallet || "";
  checkCandidateValidity(name, wallet);
}

// ============================================================
// CHUYỂN ĐỔI CHẾ ĐỘ XEM BẢNG / DẠNG THẺ (TABLE vs CARDS VIEW)
// ============================================================
function setTableViewMode(tableKey, mode) {
  const containerId = tableKey === 'wallets' ? 'walletsTableContainer' : 'candidatesTableContainer';
  const container = document.getElementById(containerId);
  const btnTable = document.getElementById(`btnViewTable_${tableKey}`);
  const btnCards = document.getElementById(`btnViewCards_${tableKey}`);
  if (!container) return;

  if (mode === 'cards') {
    container.classList.add('view-cards');
    if (btnCards) btnCards.classList.add('active');
    if (btnTable) btnTable.classList.remove('active');
    try { localStorage.setItem(`tableViewMode_${tableKey}`, 'cards'); } catch (e) {}
  } else {
    container.classList.remove('view-cards');
    if (btnTable) btnTable.classList.add('active');
    if (btnCards) btnCards.classList.remove('active');
    try { localStorage.setItem(`tableViewMode_${tableKey}`, 'table'); } catch (e) {}
  }
}

function initTableViewModes() {
  ['wallets', 'candidates'].forEach(key => {
    let saved = null;
    try { saved = localStorage.getItem(`tableViewMode_${key}`); } catch (e) {}
    // Mặc định: nếu màn hình nhỏ (<= 860px) hoặc đã lưu cards thì bật dạng thẻ
    if (saved === 'cards' || (window.innerWidth <= 860 && !saved)) {
      setTableViewMode(key, 'cards');
    } else {
      setTableViewMode(key, 'table');
    }
  });
}

// ============================================================
// ADMIN SIDEBAR: THU NHỎ & KÉO RÃN ĐỘ RỘNG (RESIZABLE & COLLAPSIBLE)
// ============================================================
function initAdminSidebar() {
  const sidebar = document.getElementById("adminSidebar");
  const resizer = document.getElementById("adminSidebarResizer");
  const toggleBtn = document.getElementById("adminSidebarToggleBtn");
  const toggleIcon = document.getElementById("adminSidebarToggleIcon");
  if (!sidebar) return;

  const svgLeft  = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>`;
  const svgRight = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>`;

  // Khôi phục trạng thái thu nhỏ / độ rộng từ localStorage
  const savedWidth = localStorage.getItem("admin_sidebar_width");
  const isCollapsed = localStorage.getItem("admin_sidebar_collapsed") === "1";

  if (isCollapsed) {
    sidebar.classList.add("collapsed");
    sidebar.style.width = "64px";
    if (toggleIcon) toggleIcon.innerHTML = svgRight;
    if (toggleBtn) toggleBtn.title = "Mở rộng thanh điều hướng";
  } else if (savedWidth && Number(savedWidth) >= 180 && Number(savedWidth) <= 320) {
    sidebar.style.width = `${savedWidth}px`;
    if (toggleIcon) toggleIcon.innerHTML = svgLeft;
  }

  // Khởi động đồng hồ thời gian thực
  const clockEl = document.getElementById("adminLiveClock");
  if (clockEl) {
    const updateClock = () => {
      clockEl.textContent = new Date().toLocaleTimeString("vi-VN");
    };
    updateClock();
    setInterval(updateClock, 1000);
  }

  if (!resizer) return;

  // Xử lý kéo thả chuột thay đổi độ rộng (Drag-to-resize)
  let isResizing = false;
  let startX = 0;
  let startWidth = 256;

  resizer.addEventListener("mousedown", (e) => {
    isResizing = true;
    startX = e.clientX;
    startWidth = sidebar.getBoundingClientRect().width;
    document.body.classList.add("admin-sidebar-resizing");
    e.preventDefault();
  });

  window.addEventListener("mousemove", (e) => {
    if (!isResizing) return;
    const diff = e.clientX - startX;
    let newWidth = startWidth + diff;

    if (newWidth < 140) {
      // Tự động thu nhỏ khi kéo quá hẹp
      sidebar.classList.add("collapsed");
      sidebar.style.width = "60px";
      if (toggleIcon) toggleIcon.innerHTML = svgRight;
      if (toggleBtn) toggleBtn.title = "Mở rộng bảng điều khiển";
      localStorage.setItem("admin_sidebar_collapsed", "1");
    } else {
      // Mở rộng và giới hạn trong khoảng 200px - 520px
      sidebar.classList.remove("collapsed");
      if (newWidth < 200) newWidth = 200;
      if (newWidth > 520) newWidth = 520;
      sidebar.style.width = `${newWidth}px`;
      if (toggleIcon) toggleIcon.innerHTML = svgLeft;
      if (toggleBtn) toggleBtn.title = "Thu nhỏ bảng điều khiển";
      localStorage.setItem("admin_sidebar_collapsed", "0");
      localStorage.setItem("admin_sidebar_width", newWidth);
    }
  });

  window.addEventListener("mouseup", () => {
    if (isResizing) {
      isResizing = false;
      document.body.classList.remove("admin-sidebar-resizing");
    }
  });
}

function toggleAdminSidebar() {
  const sidebar = document.getElementById("adminSidebar");
  const toggleIcon = document.getElementById("adminSidebarToggleIcon");
  const toggleBtn = document.getElementById("adminSidebarToggleBtn");
  if (!sidebar) return;

  const isCollapsed = sidebar.classList.toggle("collapsed");
  const svgLeft  = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>`;
  const svgRight = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>`;

  if (isCollapsed) {
    sidebar.style.width = "64px";
    if (toggleIcon) toggleIcon.innerHTML = svgRight;
    if (toggleBtn) toggleBtn.title = "Mở rộng thanh điều hướng";
    localStorage.setItem("admin_sidebar_collapsed", "1");
  } else {
    const savedWidth = localStorage.getItem("admin_sidebar_width") || "240";
    sidebar.style.width = `${savedWidth}px`;
    if (toggleIcon) toggleIcon.innerHTML = svgLeft;
    if (toggleBtn) toggleBtn.title = "Thu gọn thanh điều hướng";
    localStorage.setItem("admin_sidebar_collapsed", "0");
  }
}

// ============================================================
// VOTER & GUEST SIDEBAR: TOGGLE & RESIZE
// ============================================================
function toggleVoterSidebar() {
  const sidebar = document.getElementById("voterSidebar");
  const toggleIcon = document.getElementById("voterSidebarToggleIcon");
  const toggleBtn = document.getElementById("voterSidebarToggleBtn");
  if (!sidebar) return;

  const isCollapsed = sidebar.classList.toggle("collapsed");
  const svgLeft  = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>`;
  const svgRight = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>`;

  if (isCollapsed) {
    sidebar.style.width = "64px";
    if (toggleIcon) toggleIcon.innerHTML = svgRight;
    if (toggleBtn) toggleBtn.title = "Mở rộng thanh điều hướng";
    localStorage.setItem("voter_sidebar_collapsed", "1");
  } else {
    const savedWidth = localStorage.getItem("voter_sidebar_width") || "240";
    sidebar.style.width = `${savedWidth}px`;
    if (toggleIcon) toggleIcon.innerHTML = svgLeft;
    if (toggleBtn) toggleBtn.title = "Thu gọn thanh điều hướng";
    localStorage.setItem("voter_sidebar_collapsed", "0");
  }
}

function toggleGuestSidebar() {
  const sidebar = document.getElementById("guestSidebar");
  const toggleIcon = document.getElementById("guestSidebarToggleIcon");
  const toggleBtn = document.getElementById("guestSidebarToggleBtn");
  if (!sidebar) return;

  const isCollapsed = sidebar.classList.toggle("collapsed");
  const svgLeft  = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>`;
  const svgRight = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>`;

  if (isCollapsed) {
    sidebar.style.width = "64px";
    if (toggleIcon) toggleIcon.innerHTML = svgRight;
    if (toggleBtn) toggleBtn.title = "Mở rộng thanh điều hướng";
  } else {
    sidebar.style.width = "240px";
    if (toggleIcon) toggleIcon.innerHTML = svgLeft;
    if (toggleBtn) toggleBtn.title = "Thu gọn thanh điều hướng";
  }
}

function initVoterSidebar() {
  const sidebar = document.getElementById("voterSidebar");
  const resizer = document.getElementById("voterSidebarResizer");
  const toggleBtn = document.getElementById("voterSidebarToggleBtn");
  const toggleIcon = document.getElementById("voterSidebarToggleIcon");
  if (!sidebar) return;

  const svgLeft  = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>`;
  const svgRight = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>`;

  const savedWidth = localStorage.getItem("voter_sidebar_width");
  const isCollapsed = localStorage.getItem("voter_sidebar_collapsed") === "1";

  if (isCollapsed) {
    sidebar.classList.add("collapsed");
    sidebar.style.width = "64px";
    if (toggleIcon) toggleIcon.innerHTML = svgRight;
    if (toggleBtn) toggleBtn.title = "Mở rộng thanh điều hướng";
  } else if (savedWidth && Number(savedWidth) >= 180 && Number(savedWidth) <= 320) {
    sidebar.style.width = `${savedWidth}px`;
    if (toggleIcon) toggleIcon.innerHTML = svgLeft;
  }

  const clockEl = document.getElementById("voterLiveClock");
  if (clockEl) {
    const updateClock = () => { clockEl.textContent = new Date().toLocaleTimeString("vi-VN"); };
    updateClock();
    setInterval(updateClock, 1000);
  }

  const guestClockEl = document.getElementById("guestLiveClock");
  if (guestClockEl) {
    const updateClock = () => { guestClockEl.textContent = new Date().toLocaleTimeString("vi-VN"); };
    updateClock();
    setInterval(updateClock, 1000);
  }

  if (!resizer) return;
  let isResizing = false;
  let startX = 0;
  let startWidth = 240;

  resizer.addEventListener("mousedown", (e) => {
    isResizing = true;
    startX = e.clientX;
    startWidth = sidebar.getBoundingClientRect().width;
    document.body.classList.add("admin-sidebar-resizing");
    e.preventDefault();
  });

  window.addEventListener("mousemove", (e) => {
    if (!isResizing) return;
    const diff = e.clientX - startX;
    let newWidth = startWidth + diff;

    if (newWidth < 140) {
      sidebar.classList.add("collapsed");
      sidebar.style.width = "64px";
      if (toggleIcon) toggleIcon.innerHTML = svgRight;
      if (toggleBtn) toggleBtn.title = "Mở rộng thanh điều hướng";
      localStorage.setItem("voter_sidebar_collapsed", "1");
    } else {
      sidebar.classList.remove("collapsed");
      if (newWidth < 200) newWidth = 200;
      if (newWidth > 320) newWidth = 320;
      sidebar.style.width = `${newWidth}px`;
      if (toggleIcon) toggleIcon.innerHTML = svgLeft;
      if (toggleBtn) toggleBtn.title = "Thu gọn thanh điều hướng";
      localStorage.setItem("voter_sidebar_collapsed", "0");
      localStorage.setItem("voter_sidebar_width", newWidth);
    }
  });

  window.addEventListener("mouseup", () => {
    if (isResizing) {
      isResizing = false;
      document.body.classList.remove("admin-sidebar-resizing");
    }
  });
}

// ============================================================
// GHI NHẬT KÝ (LOGS - CHỈ DÀNH CHO ADMIN)
// ============================================================
let lastLogText = "";
let lastLogTime = 0;

function addLog(text) {
  const now = Date.now();
  // Khử trùng lặp: Nếu thông điệp giống hệt thông điệp vừa được ghi trong vòng 1.5 giây thì bỏ qua
  if (text === lastLogText && (now - lastLogTime) < 1500) {
    return;
  }
  lastLogText = text;
  lastLogTime = now;

  const time = new Date().toLocaleTimeString("vi-VN");
  const container = document.getElementById("logsContainer");
  if (!container) return;
  const div = document.createElement("div");
  div.className = "log-entry";
  div.textContent = `[${time}] ${text}`;
  container.insertBefore(div, container.firstChild);
  while (container.children.length > 100) container.removeChild(container.lastChild);
}

function clearLogs() {
  const c = document.getElementById("logsContainer");
  if (c) c.innerHTML = "";
}

// ============================================================
// LOADING & TOAST
// ============================================================
function showLoadingOverlay(text) {
  const o = document.getElementById("roleLoadingOverlay");
  const p = document.getElementById("loadingOverlayText");
  if (p && text) p.textContent = text;
  if (o) o.style.display = "flex";
}
function hideLoadingOverlay() {
  const o = document.getElementById("roleLoadingOverlay");
  if (o) o.style.display = "none";
}

function showToast(msg, type = "primary") {
  const toast = document.getElementById("toast");
  if (!toast) return;
  if (toastTimeout) clearTimeout(toastTimeout);
  toast.textContent = msg;
  toast.style.display = "block";
  toast.style.background =
    type === "success" ? "var(--success)" :
    type === "danger"  ? "var(--danger)"  :
    type === "warning" ? "var(--warning)" :
    "var(--primary)";
  toastTimeout = setTimeout(() => { toast.style.display = "none"; }, 5000);
}

function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

// ============================================================
// QUẢN LÝ DANH SÁCH VÍ NỘI BỘ CÔNG TY (INTERNAL WALLETS MANAGEMENT)
// ============================================================

const DEFAULT_COMPANY_WALLETS = [
  {
    address: "0xeD9D3BE4A094B9cb82f864f793F4F96098323F66",
    name: "Chủ tịch HĐQT / Quản trị viên tối cao",
    title: "Chủ tịch Hội đồng Quản trị",
    role: "admin",
    shares: 0,
    notes: "Quản trị viên tối cao hệ thống (Super Admin)",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-11-17T15:32:52.251Z"
  },
  {
    address: "0x97dDAB73649438b3a6bfE791B184d7F2aE7D31D4",
    name: "Alicu",
    title: "Thành viên công ty",
    role: "voter_candidate",
    isCandidate: true,
    shares: 200,
    notes: "Cổ đông (200 CP) kiêm Ứng viên HĐQT được Admin duyệt",
    createdAt: "2026-11-17T12:36:07.454Z",
    updatedAt: "2026-11-17T23:17:12.357Z"
  },
  {
    address: "0xEC724825a8d91B1C7Fbc39720eaF56D51c28f7Ea",
    name: "Bob",
    title: "Thành viên công ty",
    role: "voter",
    isCandidate: false,
    shares: 0,
    notes: "",
    createdAt: "2026-11-17T15:55:47.023Z",
    updatedAt: "2026-11-17T15:55:47.023Z"
  },
  {
    address: "0x2F57B4651768a844eBa1053316DEA6dE2131C26D",
    name: "Sophia The First",
    title: "Thành viên công ty",
    role: "voter",
    isCandidate: false,
    shares: 50,
    notes: "bố là chủ tịch",
    createdAt: "2026-11-17T16:04:52.782Z",
    updatedAt: "2026-11-17T16:05:16.788Z"
  },
  {
    address: "0xabbC81db44b1B05033C6AEa9321c544A51C7AE19",
    name: "Ungvien",
    title: "Thành viên công ty",
    role: "candidate",
    isCandidate: true,
    shares: 0,
    notes: "Ứng viên HĐQT được Admin phê duyệt",
    createdAt: "2026-11-17T21:21:03.463Z",
    updatedAt: "2026-11-17T21:21:03.463Z"
  }
];

async function fetchCompanyWallets(forceRefresh = false) {
  try {
    const res = await fetch("/api/company-wallets", { cache: "no-cache" });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        companyWallets = data;
        localStorage.setItem("company_wallets_cache", JSON.stringify(companyWallets));
        filterCompanyWallets();
        if (forceRefresh) showToast("Đã đồng bộ danh bạ ví công ty từ Backend thành công!", "success");
        return;
      }
    }
  } catch (err) {
    console.warn("[Company Wallets] Không gọi được API backend, fallback sang LocalStorage:", err.message);
  }

  // Fallback LocalStorage
  const cached = localStorage.getItem("company_wallets_cache");
  if (cached) {
    try {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed) && parsed.length > 0) {
        companyWallets = parsed;
        filterCompanyWallets();
        if (forceRefresh) showToast("Đã tải danh bạ ví từ bộ nhớ cục bộ (Offline)", "primary");
        return;
      }
    } catch (e) {}
  }

  // Fallback mặc định
  companyWallets = [...DEFAULT_COMPANY_WALLETS];
  localStorage.setItem("company_wallets_cache", JSON.stringify(companyWallets));
  filterCompanyWallets();
  if (forceRefresh) showToast("Đã nạp danh bạ ví công ty mặc định", "primary");
}

function filterCompanyWallets() {
  const query = (document.getElementById("walletSearchInput")?.value || "").trim().toLowerCase();
  const roleFilter = document.getElementById("walletRoleFilter")?.value || "";

  companyWalletsFiltered = companyWallets.filter(w => {
    // Không hiển thị ví Admin / Super Admin trong bảng Quản Lý Danh Sách Cổ Đông & Cổ Phần Nội Bộ
    const isSuper = (w.address && typeof SUPER_ADMIN_ADDRESS !== "undefined" && w.address.toLowerCase() === SUPER_ADMIN_ADDRESS.toLowerCase());
    if (w.role === "admin" || isSuper) return false;

    const matchQuery = !query ||
      (w.address && w.address.toLowerCase().includes(query)) ||
      (w.name && w.name.toLowerCase().includes(query)) ||
      (w.title && w.title.toLowerCase().includes(query)) ||
      (w.notes && w.notes.toLowerCase().includes(query));

    let matchRole = true;
    if (roleFilter === "admin") {
      matchRole = (w.role === "admin");
    } else if (roleFilter === "voter_candidate") {
      matchRole = (w.role === "voter_candidate") || (Boolean(w.isCandidate) && w.role !== "admin" && (w.onChainBalance > 0 || Number(w.shares) > 0 || w.role === "voter"));
    } else if (roleFilter === "candidate") {
      matchRole = (w.role === "candidate") || Boolean(w.isCandidate);
    } else if (roleFilter === "voter") {
      matchRole = (w.role === "voter" && !w.isCandidate);
    } else if (roleFilter) {
      matchRole = (w.role === roleFilter);
    }
    return matchQuery && matchRole;
  });

  renderCompanyWalletsTable();
  syncCompanyWalletsOnChainBalances();
}

function getRoleBadgeHtml(role, isCandidate) {
  if (role === "admin") {
    return `<span class="badge badge-role-admin">Quản trị viên (Admin)</span>`;
  }
  const isCand = Boolean(isCandidate || role === "candidate" || role === "voter_candidate");
  if (role === "voter_candidate" || (isCand && role === "voter")) {
    return `<div style="display:flex; flex-direction:column; gap:3px;">
      <span class="badge badge-role-voter-candidate">🎯 Cổ đông &amp; Ứng viên</span>
      <span style="font-size:10px; color:#6b21a8; font-weight:700;">(2 vai trò: Biểu quyết &amp; Ứng cử)</span>
    </div>`;
  }
  if (role === "candidate" || isCand) {
    return `<div style="display:flex; flex-direction:column; gap:3px;">
      <span class="badge badge-role-candidate">🎯 Ứng viên HĐQT</span>
      <span style="font-size:10px; color:#7c3aed; font-weight:600;">(Được Admin duyệt)</span>
    </div>`;
  }
  return `<span class="badge badge-role-voter">Cổ đông biểu quyết</span>`;
}

function copyWalletAddress(addr) {
  navigator.clipboard.writeText(addr).then(() => {
    showToast(`Đã sao chép địa chỉ ví: ${addr}`, "success");
  }).catch(() => {
    prompt("Sao chép địa chỉ ví:", addr);
  });
}

let _isSyncingWallets = false;
async function syncCompanyWalletsOnChainBalances() {
  if (!tokenContract || _isSyncingWallets) return;
  _isSyncingWallets = true;
  try {
    let changed = false;
    for (const w of companyWallets) {
      if (w.address && ethers.isAddress(w.address)) {
        try {
          const bal = await tokenContract.balanceOf(w.address);
          const balNum = Number(bal);
          if (w.onChainBalance !== balNum || w.shares !== balNum) {
            w.onChainBalance = balNum;
            w.shares = balNum;
            changed = true;
          }
        } catch {}
      }
    }
    if (changed) {
      localStorage.setItem("company_wallets_cache", JSON.stringify(companyWallets));
      renderCompanyWalletsTable();
    }
  } finally {
    _isSyncingWallets = false;
  }
}

function renderCompanyWalletsTable() {
  // 1. Cập nhật số liệu thống kê (Admin chỉ quản trị; Cổ đông có quyền biểu quyết chỉ tính những ví có cổ phần > 0)
  const nonAdminWallets = companyWallets.filter(w => w.role !== "admin" && !(w.address && typeof SUPER_ADMIN_ADDRESS !== "undefined" && w.address.toLowerCase() === SUPER_ADMIN_ADDRESS.toLowerCase()));
  const total = nonAdminWallets.length;
  const adminCount = companyWallets.filter(w => w.role === "admin").length;
  const candidateCount = companyWallets.filter(w => (w.isCandidate || w.role === "candidate" || w.role === "voter_candidate") && w.role !== "admin").length;
  const voterWithSharesCount = companyWallets.filter(w => {
    if (w.role === "admin") return false;
    const actualShares = (w.onChainBalance !== undefined) ? w.onChainBalance : (Number(w.shares) || 0);
    return actualShares > 0;
  }).length;
  const totalShares = companyWallets
    .filter(w => w.role !== "admin")
    .reduce((sum, w) => sum + (w.onChainBalance !== undefined ? w.onChainBalance : (Number(w.shares) || 0)), 0);

  setText("statCompanyWalletsTotal", total);
  setText("statCompanyWalletsAdmin", `${adminCount || 1} ví`);
  setText("statCompanyWalletsCandidate", candidateCount);
  setText("statCompanyWalletsVoter", voterWithSharesCount);
  setText("statCompanyWalletsShares", `${totalShares.toLocaleString()} CP`);

  const list = companyWalletsFiltered;

  // 2. Render Admin Table
  const adminTbody = document.getElementById("companyWalletsTableBody");
  if (adminTbody) {
    if (list.length === 0) {
      adminTbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:30px; color:var(--text-muted);">Không tìm thấy ví nào khớp với bộ lọc.</td></tr>`;
    } else {
      adminTbody.innerHTML = list.map((w, idx) => {
        const isSuper = (w.address && w.address.toLowerCase() === SUPER_ADMIN_ADDRESS.toLowerCase());
        const isAdmin = (w.role === "admin");
        const shortAddr = `${w.address.substring(0, 8)}...${w.address.substring(36)}`;
        const etherscanUrl = `${SEPOLIA_EXPLORER_URL}/address/${w.address}`;
        const actualShares = (w.onChainBalance !== undefined) ? w.onChainBalance : (Number(w.shares) || 0);

        return `
          <tr>
            <td data-label="STT" style="font-weight:600; color:var(--text-muted);">${idx + 1}</td>
            <td data-label="Địa chỉ ví">
              <div class="addr-badge-wrapper" title="${w.address}">
                <span class="addr-mono">${shortAddr}</span>
                <button type="button" class="btn-icon-link" onclick="copyWalletAddress('${w.address}')" title="Sao chép địa chỉ">Copy</button>
                <a href="${etherscanUrl}" target="_blank" rel="noopener noreferrer" class="btn-icon-link" title="Xem trên Sepolia Etherscan">↗️</a>
              </div>
              ${isSuper ? '<div style="font-size:10px; color:#d97706; font-weight:700; margin-top:3px;">Admin Duy Nhất</div>' : ''}
            </td>
            <td data-label="Họ tên & Chức danh">
              <div class="wallet-person-name">${escapeHtml(w.name || "Chưa đặt tên")}</div>
              <div class="wallet-person-title">${escapeHtml(w.title || "Nhân sự")}</div>
            </td>
            <td data-label="Vai trò">${getRoleBadgeHtml(w.role, w.isCandidate)}</td>
            <td data-label="Cổ phần">
              ${isAdmin ? `
                <div style="font-size:12.5px; color:var(--text-muted); font-style:italic;">
                  -- (Admin không nhận CP)
                </div>
              ` : (actualShares > 0 ? `
                <div style="display:flex; flex-direction:column; gap:2px;">
                  <div style="display:flex; align-items:center; gap:6px;">
                    <strong style="color:#1d4ed8; font-size:14px;">${actualShares.toLocaleString()} CP</strong>
                    <button type="button" class="btn-icon-link" onclick="checkWalletOnChainBalance('${w.address}')" title="Kiểm tra số dư Smart Contract trực tiếp">Xem</button>
                  </div>
                  <div style="font-size:11px; color:#15803d; font-weight:600;">
                    ✓ On-Chain: ${actualShares.toLocaleString()}
                  </div>
                  <div style="font-size:10.5px; color:#16a34a; font-weight:600;">
                    ✓ Đủ quyền biểu quyết
                  </div>
                </div>
              ` : `
                <div style="display:flex; flex-direction:column; gap:3px;">
                  <div style="display:flex; align-items:center; gap:6px;">
                    <strong style="color:#dc2626; font-size:14px;">0 CP</strong>
                    <button type="button" class="btn-icon-link" onclick="checkWalletOnChainBalance('${w.address}')" title="Kiểm tra số dư Smart Contract trực tiếp">Xem</button>
                  </div>
                  <div style="font-size:11px; color:#b91c1c; font-weight:600; background:#fef2f2; border:1px solid #fee2e2; border-radius:4px; padding:2px 6px; width:fit-content;">
                    ⚠️ Chưa đủ quyền biểu quyết (0 CP)
                  </div>
                  <div style="font-size:11px; color:var(--text-muted);">
                    Cần cấp cổ phần
                  </div>
                </div>
              `)}
            </td>
            <td data-label="Ghi chú" style="font-size:12.5px; color:#475569;">${escapeHtml(w.notes || "--")}</td>
            <td data-label="Thao tác">
              <div class="table-actions" style="justify-content:center;">
                <button type="button" class="btn btn-outline btn-sm" onclick="openEditWalletModal('${w.address}')" title="Chỉnh sửa thông tin">
                  ✏️ Sửa
                </button>
                ${isAdmin ? '' : (w.isCandidate || w.role === "candidate" || w.role === "voter_candidate" ? `
                  <button type="button" class="btn btn-outline btn-sm" onclick="toggleWalletCandidateStatus('${w.address}', false)" style="color:#d97706; border-color:#fcd34d; background:#fffbeb; font-weight:600;" title="Hủy tư cách ứng cử viên">
                    Hủy Ứng Cử
                  </button>
                ` : `
                  <button type="button" class="btn btn-outline btn-sm" onclick="toggleWalletCandidateStatus('${w.address}', true)" style="color:#7c3aed; border-color:#c4b5fd; background:#f5f3ff; font-weight:700;" title="Duyệt cho cổ đông này tham gia ứng cử HĐQT">
                    👑 Cho Ứng Cử
                  </button>
                `)}
                ${isAdmin ? '' : `
                  <button type="button" class="btn btn-success btn-sm" onclick="openQuickMintModal('${w.address}')" title="Phân phối cổ phần từ Treasury">
                    Cấp CP
                  </button>
                  <button type="button" class="btn btn-warning btn-sm" onclick="executeReclaimShares('${w.address}')" title="Thu hồi cổ phần về lại Treasury" style="font-weight:600;">
                    Thu hồi
                  </button>
                `}
                ${isSuper ? '' : `
                  <button type="button" class="btn btn-danger btn-sm" onclick="deleteCompanyWallet('${w.address}')" title="Xóa khỏi danh bạ">
                    Xóa
                  </button>
                `}
              </div>
            </td>
          </tr>
        `;
      }).join("");
    }
  }
}

function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

async function checkWalletOnChainBalance(addr) {
  if (!tokenContract) {
    showToast("Smart contract chưa được khởi tạo để kiểm tra số dư!", "warning");
    return;
  }
  try {
    const bal = await tokenContract.balanceOf(addr);
    const balNum = Number(bal);
    const targetIdx = companyWallets.findIndex(w => w.address.toLowerCase() === addr.toLowerCase());
    if (targetIdx >= 0) {
      companyWallets[targetIdx].shares = balNum;
      companyWallets[targetIdx].onChainBalance = balNum;
      localStorage.setItem("company_wallets_cache", JSON.stringify(companyWallets));
      renderCompanyWalletsTable();
    }
    showToast(`Số dư on-chain của ví ${addr.substring(0, 8)}...: ${balNum} Token CP`, "success");
  } catch (err) {
    showToast("Lỗi kiểm tra số dư: " + parseErrorMessage(err), "danger");
  }
}

// Modal 1: Add / Edit Wallet
function openAddWalletModal() {
  document.getElementById("modalAddEditWalletTitle").textContent = "➕ Thêm Ví Nội Bộ Công Ty Mới";
  document.getElementById("walletFormIsEdit").value = "0";
  const addrEl = document.getElementById("walletFormAddress");
  addrEl.value = "";
  addrEl.disabled = false;
  document.getElementById("walletFormName").value = "";
  document.getElementById("walletFormTitle").value = "";
  document.getElementById("walletFormRole").value = "voter";
  const candCheck = document.getElementById("walletFormIsCandidate");
  if (candCheck) candCheck.checked = false;
  document.getElementById("walletFormNotes").value = "";
  document.getElementById("modalAddEditWallet").style.display = "flex";
}

function openEditWalletModal(address) {
  const w = companyWallets.find(x => x.address.toLowerCase() === address.toLowerCase());
  if (!w) {
    showToast("Không tìm thấy dữ liệu ví!", "danger");
    return;
  }
  document.getElementById("modalAddEditWalletTitle").textContent = "✏️ Chỉnh Sửa Thông Tin Ví Nội Bộ";
  document.getElementById("walletFormIsEdit").value = "1";
  const addrEl = document.getElementById("walletFormAddress");
  addrEl.value = w.address;
  addrEl.disabled = true; // Không cho sửa địa chỉ khi đang edit
  document.getElementById("walletFormName").value = w.name || "";
  document.getElementById("walletFormTitle").value = w.title || "";
  document.getElementById("walletFormRole").value = w.role || "voter";
  const candCheck = document.getElementById("walletFormIsCandidate");
  if (candCheck) {
    candCheck.checked = Boolean(w.isCandidate || w.role === "candidate" || w.role === "voter_candidate");
  }
  document.getElementById("walletFormNotes").value = w.notes || "";
  document.getElementById("modalAddEditWallet").style.display = "flex";
}

function closeAddEditWalletModal() {
  document.getElementById("modalAddEditWallet").style.display = "none";
}

// Xử lý khi Admin thay đổi dropdown vai trò trong Modal
function onWalletRoleSelectChange() {
  const role = document.getElementById("walletFormRole")?.value;
  const candCheck = document.getElementById("walletFormIsCandidate");
  if (!candCheck) return;
  if (role === "voter_candidate" || role === "candidate") {
    candCheck.checked = true;
  } else if (role === "admin" || role === "voter") {
    candCheck.checked = false;
  }
}

// Xử lý khi Admin tích/bỏ tích checkbox duyệt ứng viên
function onWalletCandidateCheckboxChange() {
  const isChecked = document.getElementById("walletFormIsCandidate")?.checked;
  const roleSelect = document.getElementById("walletFormRole");
  if (!roleSelect) return;
  if (isChecked) {
    if (roleSelect.value === "voter") {
      roleSelect.value = "voter_candidate";
    }
  } else {
    if (roleSelect.value === "voter_candidate" || roleSelect.value === "candidate") {
      roleSelect.value = "voter";
    }
  }
}

// Admin trực tiếp bấm nút "Cho Ứng Cử" hoặc "Hủy Ứng Cử" trên bảng ví
async function toggleWalletCandidateStatus(address, makeCandidate) {
  if (!address || !ethers.isAddress(address)) {
    showToast("Địa chỉ ví không hợp lệ!", "danger");
    return;
  }
  const targetWallet = companyWallets.find(w => w.address.toLowerCase() === address.toLowerCase());
  if (!targetWallet) {
    showToast("Không tìm thấy ví trong danh bạ nội bộ công ty!", "danger");
    return;
  }

  const name = targetWallet.name || address;
  const actionText = makeCandidate ? "duyệt làm Ứng viên HĐQT" : "hủy tư cách Ứng viên HĐQT";
  
  showLoadingOverlay(`Đang ${actionText} cho ${name}...`);

  try {
    const isCand = Boolean(makeCandidate);
    let newRole = targetWallet.role || "voter";

    if (isCand) {
      const shares = Number(targetWallet.onChainBalance !== undefined ? targetWallet.onChainBalance : targetWallet.shares) || 0;
      if (shares > 0 || newRole === "voter" || newRole === "voter_candidate") {
        newRole = "voter_candidate"; // 2 VAI TRÒ: VỪA LÀ CỔ ĐÔNG, VỪA LÀ ỨNG VIÊN
      } else {
        newRole = "candidate"; // ỨNG VIÊN HĐQT
      }
    } else {
      newRole = "voter";
    }

    // 1. Gửi API backend
    try {
      await fetch(`/api/company-wallets/${targetWallet.address}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: newRole,
          isCandidate: isCand
        })
      });
    } catch (e) {
      console.warn("Backend API call failed, fallback LocalStorage:", e);
    }

    // 2. Cập nhật local
    targetWallet.isCandidate = isCand;
    targetWallet.role = newRole;
    targetWallet.updatedAt = new Date().toISOString();

    localStorage.setItem("company_wallets_cache", JSON.stringify(companyWallets));
    filterCompanyWallets();
    populateQuickCandidateDropdown();

    const msg = makeCandidate
      ? `👑 Đã duyệt thành công cho "${name}" làm Ứng viên HĐQT (${newRole === "voter_candidate" ? "2 vai trò: Cổ đông & Ứng viên" : "Ứng viên HĐQT"})!`
      : `Đã hủy tư cách Ứng viên của "${name}". Ví trở về vai trò Cổ đông thông thường.`;
    showToast(msg, "success");
    addLog(`Admin ${actionText}: ${name} (${targetWallet.address})`);
  } catch (err) {
    console.error("Lỗi toggle ứng cử:", err);
    showToast("Lỗi cập nhật tư cách ứng cử: " + parseErrorMessage(err), "danger");
  } finally {
    hideLoadingOverlay();
  }
}

async function submitCompanyWalletForm() {
  const isEdit = document.getElementById("walletFormIsEdit").value === "1";
  const rawAddr = document.getElementById("walletFormAddress").value.trim();
  const name = document.getElementById("walletFormName").value.trim();
  const title = document.getElementById("walletFormTitle").value.trim();
  const role = document.getElementById("walletFormRole").value;
  const candCheck = document.getElementById("walletFormIsCandidate");
  const isCandidate = candCheck ? candCheck.checked : Boolean(role === "candidate" || role === "voter_candidate");
  const notes = document.getElementById("walletFormNotes").value.trim();

  if (!rawAddr || !ethers.isAddress(rawAddr)) {
    showToast("Địa chỉ ví Ethereum không hợp lệ!", "danger");
    return;
  }
  const formattedAddr = ethers.getAddress(rawAddr);

  if (!name) {
    showToast("Vui lòng nhập họ và tên nhân sự / cổ đông!", "danger");
    return;
  }

  showLoadingOverlay("Đang lưu thông tin ví vào hệ thống...");

  try {
    // Xác định số cổ phần hiện có trên on-chain hoặc trong cache
    const existingWallet = companyWallets.find(w => w.address.toLowerCase() === formattedAddr.toLowerCase());
    let currentShares = existingWallet ? (Number(existingWallet.shares) || 0) : 0;
    let onChainBal = existingWallet ? existingWallet.onChainBalance : undefined;

    if (tokenContract) {
      try {
        const bal = await tokenContract.balanceOf(formattedAddr);
        currentShares = Number(bal);
        onChainBal = currentShares;
      } catch (err) {
        console.warn("Không thể đọc số dư on-chain khi lưu ví:", err);
      }
    }

    // 1. Gọi backend API
    const url = isEdit ? `/api/company-wallets/${formattedAddr}` : "/api/company-wallets";
    const method = isEdit ? "PUT" : "POST";
    const payload = { address: formattedAddr, name, title, role, isCandidate, shares: currentShares, notes };

    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        console.warn("Backend API response error:", errJson);
      }
    } catch (apiErr) {
      console.warn("Backend API call failed, fallback LocalStorage:", apiErr.message);
    }

    // 2. Cập nhật mảng local & localStorage
    const idx = companyWallets.findIndex(w => w.address.toLowerCase() === formattedAddr.toLowerCase());
    const updatedRecord = {
      address: formattedAddr,
      name,
      title: title || "Nhân sự",
      role,
      isCandidate,
      shares: currentShares,
      onChainBalance: onChainBal,
      notes,
      updatedAt: new Date().toISOString()
    };
    if (idx >= 0) {
      companyWallets[idx] = { ...companyWallets[idx], ...updatedRecord };
    } else {
      companyWallets.push({ ...updatedRecord, createdAt: new Date().toISOString() });
    }
    localStorage.setItem("company_wallets_cache", JSON.stringify(companyWallets));
    filterCompanyWallets();
    populateQuickCandidateDropdown();

    closeAddEditWalletModal();
    showToast(isEdit ? "Cập nhật thông tin ví thành công!" : "Thêm ví vào danh bạ công ty thành công!", "success");
    addLog(`${isEdit ? "Cập nhật" : "Thêm mới"} ví công ty: ${formattedAddr} (${name})`);
  } catch (err) {
    console.error("Lỗi lưu ví:", err);
    showToast("Lỗi lưu thông tin ví: " + parseErrorMessage(err), "danger");
  } finally {
    hideLoadingOverlay();
  }
}

async function deleteCompanyWallet(address) {
  if (address.toLowerCase() === SUPER_ADMIN_ADDRESS.toLowerCase()) {
    showToast("Không thể xóa ví Quản trị viên tối cao mặc định của hệ thống!", "danger");
    return;
  }

  const w = companyWallets.find(x => x.address.toLowerCase() === address.toLowerCase());
  const name = w ? w.name : address;

  if (!confirm(`Bạn có chắc chắn muốn xóa ví "${name}" (${address}) khỏi danh bạ nội bộ công ty?`)) {
    return;
  }

  showLoadingOverlay("Đang xóa ví khỏi hệ thống...");
  try {
    try {
      const res = await fetch(`/api/company-wallets/${address}`, { method: "DELETE" });
      if (!res.ok) {
        console.warn("Backend DELETE API warning:", await res.text());
      }
    } catch (e) {
      console.warn("Backend DELETE failed, deleting from local cache:", e.message);
    }

    companyWallets = companyWallets.filter(x => x.address.toLowerCase() !== address.toLowerCase());
    localStorage.setItem("company_wallets_cache", JSON.stringify(companyWallets));
    filterCompanyWallets();
    showToast(`Đã xóa ví ${name} khỏi danh bạ công ty!`, "success");
    addLog(`Đã xóa ví nội bộ: ${address} (${name})`);
  } catch (err) {
    showToast("Lỗi xóa ví: " + parseErrorMessage(err), "danger");
  } finally {
    hideLoadingOverlay();
  }
}

// Modal 2: Quick Mint
async function openQuickMintModal(prefillAddress = "") {
  if (prefillAddress) {
    const targetW = companyWallets.find(w => w.address.toLowerCase() === prefillAddress.toLowerCase());
    if (targetW && targetW.role === "admin") {
      showToast("Quản trị viên (Admin) không nhận cổ phần biểu quyết!", "warning");
      return;
    }
  }

  const selectEl = document.getElementById("quickMintWalletSelect");
  if (selectEl) {
    const voterWallets = companyWallets.filter(w => w.role !== "admin");
    selectEl.innerHTML = `<option value="">-- Chọn ví cổ đông từ danh bạ --</option>` +
      voterWallets.map(w => `<option value="${w.address}">${escapeHtml(w.name)} (${w.address.substring(0, 6)}... - ${w.onChainBalance !== undefined ? w.onChainBalance : (w.shares || 0)} CP)</option>`).join("");
  }

  const addrInput = document.getElementById("quickMintAddress");
  const amountInput = document.getElementById("quickMintAmount");
  const balanceBox = document.getElementById("quickMintBalanceBox");
  amountInput.value = 50;

  if (prefillAddress) {
    addrInput.value = prefillAddress;
    if (selectEl) selectEl.value = prefillAddress;
    await updateQuickMintBalanceDisplay(prefillAddress);
  } else {
    addrInput.value = "";
    if (balanceBox) balanceBox.style.display = "none";
  }

  document.getElementById("modalQuickMint").style.display = "flex";
}

function closeQuickMintModal() {
  document.getElementById("modalQuickMint").style.display = "none";
}

async function onQuickMintSelectWallet(addr) {
  const addrInput = document.getElementById("quickMintAddress");
  addrInput.value = addr;
  if (addr) {
    await updateQuickMintBalanceDisplay(addr);
  } else {
    document.getElementById("quickMintBalanceBox").style.display = "none";
  }
}

async function updateQuickMintBalanceDisplay(addr) {
  const box = document.getElementById("quickMintBalanceBox");
  const textEl = document.getElementById("quickMintCurrentBalance");
  if (!tokenContract || !ethers.isAddress(addr)) {
    if (box) box.style.display = "none";
    return;
  }
  try {
    box.style.display = "block";
    textEl.textContent = "Đang tra cứu từ Blockchain...";
    const bal = await tokenContract.balanceOf(addr);
    textEl.textContent = `${Number(bal).toLocaleString()} Token Cổ Phần (CP)`;
  } catch (e) {
    textEl.textContent = "Không thể đọc số dư (kiểm tra kết nối mạng)";
  }
}

async function executeQuickMint() {
  const addr = document.getElementById("quickMintAddress").value.trim();
  const amount = Number(document.getElementById("quickMintAmount").value);

  if (!addr || !ethers.isAddress(addr)) {
    showToast("Địa chỉ ví nhận không hợp lệ!", "danger");
    return;
  }
  const targetWallet = companyWallets.find(w => w.address.toLowerCase() === addr.toLowerCase());
  if (targetWallet && targetWallet.role === "admin") {
    showToast("Không thể cấp phát cổ phần cho Quản trị viên (Admin)! Admin chỉ thực hiện quản trị hệ thống.", "danger");
    return;
  }
  if (!amount || amount <= 0) {
    showToast("Số lượng cổ phần phải lớn hơn 0!", "danger");
    return;
  }

  if (!tokenContract) {
    showToast("Smart Contract chưa sẵn sàng!", "danger");
    return;
  }

  showLoadingOverlay(`Đang gửi giao dịch phân phối ${amount} cổ phần từ Treasury cho ${addr.substring(0, 8)}...`);
  try {
    const treasuryAddr = await tokenContract.treasury();
    const treasuryBal = await tokenContract.balanceOf(treasuryAddr);
    if (BigInt(amount) > treasuryBal) {
      hideLoadingOverlay();
      showToast(`Ví Quỹ (Treasury) chỉ còn ${Number(treasuryBal).toLocaleString()} CP, không đủ cấp ${amount} CP! Cần HĐQT duyệt tăng vốn điều lệ trước.`, "danger");
      return;
    }

    const tx = await tokenContract.allocateShares(addr, BigInt(amount));
    addLog(`Đang phân phối ${amount} CP từ Treasury cho ${addr} (Tx: ${tx.hash.substring(0, 10)}...)`);
    await tx.wait(1);
    if (typeof loadTreasuryStats === "function") loadTreasuryStats();
    addLog(`Đã mint thành công ${amount} cổ phần cho ví ${addr}`);
    showToast(`Đã cấp phát thành công ${amount} cổ phần cho ví!`, "success");

    // Tra cứu số dư on-chain mới nhất ngay lập tức để cập nhật giao diện mà không cần tải lại trang
    let newBal = amount;
    try {
      const b = await tokenContract.balanceOf(addr);
      newBal = Number(b);
    } catch (e) {
      console.warn("Lỗi đọc số dư sau mint:", e);
    }

    // Cập nhật số cổ phần trong companyWallets
    const targetIdx = companyWallets.findIndex(w => w.address.toLowerCase() === addr.toLowerCase());
    if (targetIdx >= 0) {
      companyWallets[targetIdx].shares = newBal;
      companyWallets[targetIdx].onChainBalance = newBal;
      localStorage.setItem("company_wallets_cache", JSON.stringify(companyWallets));
      try {
        fetch(`/api/company-wallets/${ethers.getAddress(addr)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...companyWallets[targetIdx], shares: newBal })
        }).catch(() => {});
      } catch {}
      filterCompanyWallets();
    }

    // Cập nhật lại số dư trên Account Card nếu mint cho chính ví đang kết nối
    if (currentAccountInfo && currentAccountInfo.address.toLowerCase() === addr.toLowerCase()) {
      await updateAccountCard();
    }

    closeQuickMintModal();
  } catch (err) {
    console.error("Lỗi mint cổ phần:", err);
    showToast("Lỗi cấp phát cổ phần: " + parseErrorMessage(err), "danger");
  } finally {
    hideLoadingOverlay();
  }
}

// Modal 3: Manage Role
let currentRoleTargetAddress = "";
let currentRoleTargetIsAdmin = false;

async function openManageRoleModal(address) {
  currentRoleTargetAddress = address;
  const w = companyWallets.find(x => x.address.toLowerCase() === address.toLowerCase());
  const name = w ? w.name : "Nhân sự công ty";
  const title = w ? w.title : "";

  document.getElementById("roleManageAddress").value = address;
  document.getElementById("roleManagePersonInfo").textContent = `${name} — ${title}`;

  const statusCard = document.getElementById("roleManageStatusCard");
  const statusEl = document.getElementById("roleManageStatusDisplay");
  const btnGrant = document.getElementById("btnRoleGrant");
  const btnRevoke = document.getElementById("btnRoleRevoke");

  if (statusCard) {
    statusCard.style.background = "#fffbeb";
    statusCard.style.borderColor = "#fde68a";
  }
  statusEl.textContent = "⏳ Đang kiểm tra quyền hạn từ Smart Contract...";

  if (btnGrant) { btnGrant.disabled = true; btnGrant.style.opacity = "0.7"; }
  if (btnRevoke) { btnRevoke.disabled = true; btnRevoke.style.opacity = "0.7"; }

  document.getElementById("modalManageRole").style.display = "flex";

  if (!electionContract) {
    statusEl.textContent = "⚠️ Smart Contract chưa được khởi tạo!";
    return;
  }

  try {
    const ADMIN_ROLE = ethers.id("ELECTION_ADMIN_ROLE");
    const hasAdmin = await electionContract.hasRole(ADMIN_ROLE, address);
    currentRoleTargetIsAdmin = hasAdmin;

    if (hasAdmin) {
      if (statusCard) {
        statusCard.style.background = "#fffbeb";
        statusCard.style.borderColor = "#fde68a";
      }
      statusEl.innerHTML = `
        <div style="font-weight:700; color:#b45309; font-size:14px; margin-bottom:4px;">
          VAI TRÒ HIỆN TẠI: QUẢN TRỊ VIÊN
        </div>
        <div style="font-size:12px; color:#92400e; line-height:1.5;">
          Ví này đang nắm giữ quyền <code>ELECTION_ADMIN_ROLE</code> trên Smart Contract. Theo quy chế quản trị độc lập, Quản trị viên chỉ làm nhiệm vụ tổ chức điều phối và <strong>không được nhận/bầu cổ phần</strong> để tránh xung đột lợi ích.
        </div>
      `;

      if (btnGrant) {
        btnGrant.disabled = true;
        btnGrant.style.opacity = "0.5";
        btnGrant.style.cursor = "not-allowed";
        btnGrant.className = "btn btn-outline";
        btnGrant.innerHTML = "✓ Đang Là Quản Trị Viên (Hiện tại)";
      }
      if (btnRevoke) {
        btnRevoke.disabled = false;
        btnRevoke.style.opacity = "1";
        btnRevoke.style.cursor = "pointer";
        btnRevoke.className = "btn btn-primary";
        btnRevoke.innerHTML = "Chuyển về cổ đông biểu quyết";
      }
    } else {
      if (statusCard) {
        statusCard.style.background = "#f0fdf4";
        statusCard.style.borderColor = "#bbf7d0";
      }
      statusEl.innerHTML = `
        <div style="font-weight:700; color:#15803d; font-size:14px; margin-bottom:4px;">
          VAI TRÒ HIỆN TẠI: CỔ ĐÔNG BIỂU QUYẾT
        </div>
        <div style="font-size:12px; color:#166534; line-height:1.5;">
          Ví này hiện là Cổ đông biểu quyết nội bộ công ty (không nắm quyền Admin Smart Contract). Cổ đông tham gia bỏ phiếu bầu dồn HĐQT độc lập, minh bạch theo tỷ lệ cổ phần sở hữu.
        </div>
      `;

      if (btnGrant) {
        btnGrant.disabled = false;
        btnGrant.style.opacity = "1";
        btnGrant.style.cursor = "pointer";
        btnGrant.className = "btn btn-primary";
        btnGrant.innerHTML = "Cấp quyền quản trị viên";
      }
      if (btnRevoke) {
        btnRevoke.disabled = true;
        btnRevoke.style.opacity = "0.5";
        btnRevoke.style.cursor = "not-allowed";
        btnRevoke.className = "btn btn-outline";
        btnRevoke.innerHTML = "✓ Đang Là Cổ Đông Biểu Quyết (Không cần đổi)";
      }
    }
  } catch (err) {
    statusEl.textContent = "Không thể kiểm tra: " + parseErrorMessage(err);
  }
}

function closeManageRoleModal() {
  document.getElementById("modalManageRole").style.display = "none";
}

async function executeRoleAction(grant = true) {
  const addr = currentRoleTargetAddress;
  if (!addr || !ethers.isAddress(addr)) {
    showToast("Địa chỉ ví không hợp lệ!", "danger");
    return;
  }
  if (!electionContract) {
    showToast("Smart Contract chưa sẵn sàng!", "danger");
    return;
  }

  const w = companyWallets.find(x => x.address.toLowerCase() === addr.toLowerCase());
  const name = w ? w.name : addr;

  // Kiểm tra nếu ví đã có vai trò này rồi thì không cần gọi Smart Contract
  if (grant && currentRoleTargetIsAdmin) {
    showToast(`Ví "${name}" hiện tại đã là Quản trị viên rồi, không cần gửi giao dịch!`, "info");
    return;
  }
  if (!grant && !currentRoleTargetIsAdmin) {
    showToast(`Ví "${name}" hiện tại đã là Cổ đông biểu quyết rồi, không cần thao tác Smart Contract!`, "info");
    return;
  }

  // Không cho phép thu hồi quyền của Genesis Super Admin
  if (!grant && addr.toLowerCase() === SUPER_ADMIN_ADDRESS.toLowerCase()) {
    showToast("Không thể thu hồi quyền Quản trị viên của Genesis Super Admin tối cao!", "danger");
    return;
  }

  // Hộp thoại xác nhận phòng ngừa thao túng & mất quyền biểu quyết
  if (grant) {
    const confirmGrant = confirm(
      `⚠️ CẢNH BÁO NGUY CƠ THAO TÚNG & THU HỒI QUYỀN BIỂU QUYẾT:\n\n` +
      `Bạn đang chuẩn bị nâng cấp ví sau lên QUẢN TRỊ VIÊN (Admin):\n` +
      `Nhân sự: ${name}\n` +
      `Địa chỉ: ${addr}\n\n` +
      `LƯU Ý QUY CHẾ BẦU CỬ QUAN TRỌNG:\n` +
      `1. Quản trị viên có toàn quyền cấu hình, khởi tạo, tạm hoãn hoặc dừng các cuộc bầu cử.\n` +
      `2. Nhằm đảm bảo tính khách quan và phòng chống thao túng phiếu bầu, Quản trị viên KHÔNG ĐƯỢC sở hữu cổ phần hay tham gia bỏ phiếu.\n` +
      `3. Toàn bộ cổ phần của ví này sẽ bị vô hiệu hóa quyền bầu cử trong danh bạ.\n\n` +
      `Bạn có chắc chắn muốn nâng cấp ví này lên Quản trị viên không?`
    );
    if (!confirmGrant) return;
  } else {
    const confirmRevoke = confirm(
      `XÁC NHẬN CHUYỂN VỀ CỔ ĐÔNG BIỂU QUYẾT:\n\n` +
      `Bạn có chắc chắn muốn thu hồi quyền Quản trị viên (revokeRole) của ví:\n` +
      `Nhân sự: ${name}\n` +
      `Địa chỉ: ${addr}\n\n` +
      `Sau khi thu hồi, ví này sẽ trở lại vai trò Cổ đông biểu quyết thông thường và có thể nhận cấp phát cổ phần để bỏ phiếu bầu cử HĐQT.`
    );
    if (!confirmRevoke) return;
  }

  const ADMIN_ROLE = ethers.id("ELECTION_ADMIN_ROLE");
  const actionText = grant ? "cấp quyền Quản trị viên (grantRole)" : "thu hồi quyền Quản trị viên (revokeRole)";
  showLoadingOverlay(`Đang gửi giao dịch ${actionText} cho ví ${addr.substring(0, 8)}...`);

  try {
    const tx = grant
      ? await electionContract.grantRole(ADMIN_ROLE, addr)
      : await electionContract.revokeRole(ADMIN_ROLE, addr);

    addLog(`Đang thực hiện ${actionText} (Tx: ${tx.hash.substring(0, 10)}...)`);
    await tx.wait(1);
    addLog(`Đã hoàn tất ${actionText} cho ${addr}`);
    showToast(`Đã ${grant ? "cấp quyền Quản trị viên" : "chuyển về Cổ đông biểu quyết"} thành công!`, "success");

    // Cập nhật lại vai trò trong companyWallets
    const targetIdx = companyWallets.findIndex(w => w.address.toLowerCase() === addr.toLowerCase());
    if (targetIdx >= 0) {
      companyWallets[targetIdx].role = grant ? "admin" : "voter";
      if (grant) {
        companyWallets[targetIdx].shares = 0;
      }
      localStorage.setItem("company_wallets_cache", JSON.stringify(companyWallets));
      try {
        fetch(`/api/company-wallets/${ethers.getAddress(addr)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(companyWallets[targetIdx])
        }).catch(() => {});
      } catch {}
      filterCompanyWallets();
    }

    await openManageRoleModal(addr);
  } catch (err) {
    console.error("Lỗi phân quyền on-chain:", err);
    showToast("Lỗi phân quyền: " + parseErrorMessage(err), "danger");
  } finally {
    hideLoadingOverlay();
  }
}

// ============================================================
// CHUYỂN NHƯỢNG CỔ PHẦN NỘI BỘ (TRANSFER SHARETOKEN)
// ============================================================
let pendingTransferData = null;

function populateTransferForm() {
  const availEl = document.getElementById("transferAvailableShares");
  const balNum = Number(currentAccountInfo?.balance || 0);
  if (availEl) availEl.textContent = `${balNum.toLocaleString()} CP`;

  const sel = document.getElementById("transferRecipientSelect");
  if (!sel) return;

  const currentAddr = (currentAccountInfo?.address || "").toLowerCase();
  // Lọc chỉ những ví nội bộ công ty (trừ ví của chính mình và ví Admin)
  const recipients = companyWallets.filter(w => {
    if (!w.address) return false;
    const isSelf = w.address.toLowerCase() === currentAddr;
    const isAdmin = (w.role === "admin");
    return !isSelf && !isAdmin;
  });

  if (recipients.length === 0) {
    sel.innerHTML = `<option value="">-- Chưa có cổ đông nội bộ nào khả dụng trong danh bạ --</option>`;
    return;
  }

  sel.innerHTML = `<option value="">-- Chọn thành viên nhận cổ phần (${recipients.length} cổ đông) --</option>` +
    recipients.map(w => {
      const short = `${w.address.substring(0, 6)}...${w.address.substring(38)}`;
      const sh = (w.onChainBalance !== undefined) ? w.onChainBalance : (Number(w.shares) || 0);
      return `<option value="${w.address}">${escapeHtml(w.name || 'Cổ đông')} (${sh} CP) [${short}] - ${escapeHtml(w.title || 'Cổ đông')}</option>`;
    }).join("");

  const infoBox = document.getElementById("transferRecipientInfo");
  if (infoBox) infoBox.style.display = "none";
}

function onTransferRecipientChange(addr) {
  const infoBox = document.getElementById("transferRecipientInfo");
  if (!infoBox) return;
  if (!addr) {
    infoBox.style.display = "none";
    return;
  }
  const w = companyWallets.find(item => item.address && item.address.toLowerCase() === addr.toLowerCase());
  if (w) {
    const shortAddr = (w.address && w.address.length > 14)
      ? `${w.address.substring(0, 8)}...${w.address.substring(w.address.length - 6)}`
      : (w.address || "");
    infoBox.style.display = "block";
    infoBox.innerHTML = `
      <span>✓ <strong>Đã chọn:</strong> ${escapeHtml(w.name)} (${escapeHtml(w.title || 'Cổ đông biểu quyết')})</span><br>
      <span style="font-family:monospace; font-size:11.5px; color:#15803d;" title="${w.address}">Địa chỉ on-chain: <code>${shortAddr}</code></span>
    `;
  } else {
    infoBox.style.display = "none";
  }
}

function setTransferMaxShares() {
  const balNum = Number(currentAccountInfo?.balance || 0);
  const input = document.getElementById("transferAmountInput");
  if (input) input.value = balNum;
}

function openTransferConfirmModal() {
  const recipientAddr = document.getElementById("transferRecipientSelect")?.value;
  const amountVal = Number(document.getElementById("transferAmountInput")?.value || 0);
  const note = (document.getElementById("transferNoteInput")?.value || "").trim();
  const currentBal = Number(currentAccountInfo?.balance || 0);

  if (!recipientAddr) {
    showToast("Vui lòng chọn cổ đông nhận chuyển nhượng từ danh bạ ví nội bộ!", "warning");
    return;
  }

  // Xác thực người nhận phải nằm trong danh bạ ví nội bộ
  const recipient = companyWallets.find(w => w.address && w.address.toLowerCase() === recipientAddr.toLowerCase());
  if (!recipient) {
    showToast("Người nhận không nằm trong danh bạ ví nội bộ công ty! Quy chế chỉ cho phép chuyển nhượng nội bộ.", "danger");
    return;
  }

  if (recipient.role === "admin") {
    showToast("Không thể chuyển nhượng cổ phần cho ví Quản trị viên (Admin không nắm giữ CP)! ", "danger");
    return;
  }

  if (amountVal <= 0) {
    showToast("Số cổ phần chuyển nhượng phải lớn hơn 0!", "warning");
    return;
  }

  if (amountVal > currentBal) {
    showToast(`Số dư không đủ! Bạn chỉ có ${currentBal} CP, không thể chuyển ${amountVal} CP.`, "danger");
    return;
  }

  // Điền dữ liệu vào modal xác nhận
  pendingTransferData = {
    to: recipient.address,
    recipientName: recipient.name || "Cổ đông",
    amount: amountVal,
    note: note,
    remaining: currentBal - amountVal
  };

  const shortSender = currentAccountInfo?.address && currentAccountInfo.address.length > 14
    ? `${currentAccountInfo.address.substring(0, 8)}...${currentAccountInfo.address.substring(currentAccountInfo.address.length - 6)}`
    : (currentAccountInfo?.address || "0x...");
  const shortRecipient = recipient.address && recipient.address.length > 14
    ? `${recipient.address.substring(0, 8)}...${recipient.address.substring(recipient.address.length - 6)}`
    : (recipient.address || "0x...");

  setText("modalTransferSenderName", currentAccountInfo?.name || "Bạn");
  const sEl = document.getElementById("modalTransferSenderAddr");
  if (sEl) { sEl.textContent = shortSender; sEl.title = currentAccountInfo?.address || ""; }
  setText("modalTransferRecipientName", recipient.name || "Cổ đông nội bộ");
  const rEl = document.getElementById("modalTransferRecipientAddr");
  if (rEl) { rEl.textContent = shortRecipient; rEl.title = recipient.address || ""; }
  setText("modalTransferAmount", `${amountVal.toLocaleString()} CP`);
  setText("modalTransferRemaining", `${(currentBal - amountVal).toLocaleString()} CP`);

  const modal = document.getElementById("modalTransferConfirm");
  if (modal) modal.style.display = "flex";
}

function closeTransferConfirmModal() {
  const modal = document.getElementById("modalTransferConfirm");
  if (modal) modal.style.display = "none";
  pendingTransferData = null;
}

async function executeTransferShares() {
  if (!pendingTransferData) return;
  const { to, recipientName, amount } = pendingTransferData;

  const btn = document.getElementById("btnExecuteTransfer");
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = "⏳ Đang gửi giao dịch ký lên Blockchain...";
  }

  try {
    showToast(`Đang ký giao dịch chuyển nhượng ${amount} CP cho ${recipientName}...`, "primary");
    const tx = await tokenContract.transfer(to, amount);
    addLog(`Đang gửi tx chuyển nhượng ${amount} CP tới ${to} (Tx: ${tx.hash})`);

    await tx.wait(1);
    showToast(`✅ Chuyển nhượng thành công ${amount} CP cho ${recipientName}!`, "success");
    addLog(`Giao dịch chuyển nhượng thành công (Tx: ${tx.hash})`);

    // Đồng bộ số dư mới trong cơ sở dữ liệu backend
    const senderAddr = currentAccountInfo.address.toLowerCase();
    const recipientAddr = to.toLowerCase();

    const senderIdx = companyWallets.findIndex(w => w.address && w.address.toLowerCase() === senderAddr);
    if (senderIdx >= 0) {
      companyWallets[senderIdx].shares = Math.max(0, (Number(companyWallets[senderIdx].shares) || 0) - amount);
      companyWallets[senderIdx].onChainBalance = companyWallets[senderIdx].shares;
      try {
        fetch(`/api/company-wallets/${ethers.getAddress(senderAddr)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ shares: companyWallets[senderIdx].shares })
        }).catch(() => {});
      } catch {}
    }

    const recIdx = companyWallets.findIndex(w => w.address && w.address.toLowerCase() === recipientAddr);
    if (recIdx >= 0) {
      companyWallets[recIdx].shares = (Number(companyWallets[recIdx].shares) || 0) + amount;
      companyWallets[recIdx].onChainBalance = companyWallets[recIdx].shares;
      try {
        fetch(`/api/company-wallets/${ethers.getAddress(recipientAddr)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ shares: companyWallets[recIdx].shares })
        }).catch(() => {});
      } catch {}
    }

    localStorage.setItem("company_wallets_cache", JSON.stringify(companyWallets));

    closeTransferConfirmModal();

    // Reset form
    const amtInput = document.getElementById("transferAmountInput");
    if (amtInput) amtInput.value = "";
    const noteInput = document.getElementById("transferNoteInput");
    if (noteInput) noteInput.value = "";

    // Nạp lại thông tin tài khoản và form chuyển nhượng
    currentAccountInfo.balance = Math.max(0, currentAccountInfo.balance - amount);
    await updateAccountCard();
    populateTransferForm();
    await loadAllElections();
  } catch (err) {
    console.error("Lỗi chuyển nhượng cổ phần:", err);
    showToast("Chuyển nhượng thất bại: " + parseErrorMessage(err), "danger");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = "✓ Ký &amp; Chuyển Cổ Phần";
    }
  }
}
