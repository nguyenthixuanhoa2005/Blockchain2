// Script triển khai chuyên dụng cho mạng Ethereum Sepolia Testnet
// Chạy: node scripts/deploy-sepolia.js [PRIVATE_KEY]
// Hoặc: npm run deploy:sepolia
import { ethers } from "ethers";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 1. Tự động nạp biến môi trường từ .env
function loadEnv() {
  const envCandidates = [
    path.join(__dirname, "..", ".env"),
    path.join(__dirname, ".env"),
    path.join(process.cwd(), ".env"),
    path.join(process.cwd(), "..", ".env"),
    path.join(__dirname, "..", "He_Thong_Bau_HDQT", ".env"),
    path.join(process.cwd(), "He_Thong_Bau_HDQT", ".env")
  ];
  for (const envFile of envCandidates) {
    if (fs.existsSync(envFile)) {
      try {
        const content = fs.readFileSync(envFile, "utf8");
        content.split(/\r?\n/).forEach((line) => {
          const trimmed = line.trim();
          if (trimmed && !trimmed.startsWith("#") && trimmed.includes("=")) {
            const eqIndex = trimmed.indexOf("=");
            const key = trimmed.slice(0, eqIndex).trim();
            const val = trimmed.slice(eqIndex + 1).trim().replace(/^["']|["']$/g, "");
            if (!process.env[key]) {
              process.env[key] = val;
            }
          }
        });
        console.log(`[Config] Đã nạp biến môi trường từ: ${envFile}`);
        break;
      } catch (err) {
        console.warn(`[Config] Không thể đọc file .env (${envFile}):`, err.message);
      }
    }
  }
}
loadEnv();

// Địa chỉ ví Super Admin thụ hưởng toàn quyền
const SUPER_ADMIN_ADDRESS = "0xeD9D3BE4A094B9cb82f864f793F4F96098323F66";
// Tổng cung cổ phần khởi tạo đúc vào ví Quỹ (Treasury): 1.000.000 CP
const INITIAL_SUPPLY = 1_000_000n;

// Cấu hình mạng Sepolia mặc định
const SEPOLIA_RPC_FALLBACKS = [
  process.env.SEPOLIA_RPC_URL,
  "https://ethereum-sepolia-rpc.publicnode.com",
  "https://rpc.sepolia.org",
  "https://sepolia.gateway.tenderly.co",
  "https://1rpc.io/sepolia"
].filter(Boolean);

async function main() {
  console.log("=".repeat(70));
  console.log("🚀 TRIỂN KHAI HỆ THỐNG BẦU HỘI ĐỒNG QUẢN TRỊ LÊN MẠNG SEPOLIA TESTNET");
  console.log("=".repeat(70));
  console.log(`👑 Địa chỉ Super Admin: ${SUPER_ADMIN_ADDRESS}`);
  console.log(`🏦 Ví Quỹ (Treasury)  : ${SUPER_ADMIN_ADDRESS}`);
  console.log(`💎 Tổng cung cổ phần   : ${INITIAL_SUPPLY.toLocaleString()} CP`);

  // Lấy private key từ CLI argument hoặc biến môi trường
  let rawPrivateKey = process.argv[2] || process.env.SEPOLIA_PRIVATE_KEY || process.env.PRIVATE_KEY;

  if (!rawPrivateKey || rawPrivateKey === "your_sepolia_wallet_private_key_without_0x_prefix") {
    console.error("\n❌ LỖI: Chưa cấu hình khóa bí mật (SEPOLIA_PRIVATE_KEY) của ví triển khai!");
    console.log("\n👉 HƯỚNG DẪN:");
    console.log("   Cách 1: Thêm vào file .env:");
    console.log("           SEPOLIA_PRIVATE_KEY=0x_khoa_bi_mat_cua_ban");
    console.log("   Cách 2: Chạy trực tiếp kèm tham số:");
    console.log("           node scripts/deploy-sepolia.js <PRIVATE_KEY_SEPOLIA>");
    process.exit(1);
  }

  if (!rawPrivateKey.startsWith("0x")) {
    rawPrivateKey = "0x" + rawPrivateKey;
  }

  // Kết nối tới mạng Sepolia RPC
  let provider = null;
  let activeRpcUrl = "";
  for (const rpc of SEPOLIA_RPC_FALLBACKS) {
    try {
      console.log(`📡 Đang thử kết nối RPC: ${rpc}...`);
      const testProvider = new ethers.JsonRpcProvider(rpc);
      const network = await testProvider.getNetwork();
      if (network.chainId === 11155111n) {
        provider = testProvider;
        activeRpcUrl = rpc;
        console.log(`   ✅ Kết nối thành công mạng Sepolia (Chain ID: 11155111) qua RPC: ${rpc}`);
        break;
      }
    } catch (e) {
      console.warn(`   ❌ RPC ${rpc} không phản hồi:`, e.message);
    }
  }

  if (!provider) {
    throw new Error("Không thể kết nối tới bất kỳ RPC Sepolia nào! Vui lòng kiểm tra lại mạng hoặc SEPOLIA_RPC_URL.");
  }

  const deployerWallet = new ethers.Wallet(rawPrivateKey, provider);
  const deployerAddress = await deployerWallet.getAddress();
  const balance = await provider.getBalance(deployerAddress);

  console.log(`\n💼 Ví thực hiện deploy: ${deployerAddress}`);
  console.log(`💰 Số dư ví deploy   : ${ethers.formatEther(balance)} SepoliaETH`);

  if (balance === 0n) {
    console.error("\n❌ LỖI: Số dư ví deploy bằng 0 SepoliaETH! Không đủ phí gas để triển khai smart contract.");
    process.exit(1);
  }

  // Đọc ABI & Bytecode từ artifacts
  const tokenArtifactPath = path.join(process.cwd(), "artifacts/contracts/ShareToken.sol/ShareToken.json");
  const electionArtifactPath = path.join(process.cwd(), "artifacts/contracts/BoardElection.sol/BoardElection.json");

  if (!fs.existsSync(tokenArtifactPath) || !fs.existsSync(electionArtifactPath)) {
    throw new Error("Không tìm thấy artifacts của contract! Vui lòng chạy 'npx hardhat build' trước.");
  }

  const tokenArtifact = JSON.parse(fs.readFileSync(tokenArtifactPath, "utf8"));
  const electionArtifact = JSON.parse(fs.readFileSync(electionArtifactPath, "utf8"));

  // 1. Triển khai ShareToken với cơ chế Treasury (Super Admin quản lý ví Quỹ)
  console.log("\n------------------------------------------------------------");
  console.log("[1/3] Đang triển khai ShareToken (Treasury Model)...");
  console.log(`      Khởi tạo với admin: ${SUPER_ADMIN_ADDRESS}`);
  console.log(`      Ví Quỹ Treasury   : ${SUPER_ADMIN_ADDRESS}`);
  console.log(`      Tổng cung đúc sẵn : ${INITIAL_SUPPLY} CP`);
  const tokenFactory = new ethers.ContractFactory(tokenArtifact.abi, tokenArtifact.bytecode, deployerWallet);
  const tokenContract = await tokenFactory.deploy(SUPER_ADMIN_ADDRESS, SUPER_ADMIN_ADDRESS, INITIAL_SUPPLY);
  const tokenDeployTx = tokenContract.deploymentTransaction();
  console.log(`      Tx Hash: ${tokenDeployTx.hash}`);
  console.log("      Đang chờ xác nhận khối trên mạng Sepolia...");
  await tokenContract.waitForDeployment();
  const tokenAddress = await tokenContract.getAddress();
  console.log(`   ✅ ShareToken đã triển khai thành công tại: ${tokenAddress}`);
  console.log(`   🔗 Etherscan: https://sepolia.etherscan.io/address/${tokenAddress}`);

  // 2. Triển khai BoardElection kết nối với ShareToken & Super Admin
  console.log("\n------------------------------------------------------------");
  console.log("[2/3] Đang triển khai BoardElection...");
  console.log(`      ShareToken tham chiếu: ${tokenAddress}`);
  console.log(`      Khởi tạo với admin   : ${SUPER_ADMIN_ADDRESS}`);
  const electionFactory = new ethers.ContractFactory(electionArtifact.abi, electionArtifact.bytecode, deployerWallet);
  const electionContract = await electionFactory.deploy(tokenAddress, SUPER_ADMIN_ADDRESS);
  const electionDeployTx = electionContract.deploymentTransaction();
  console.log(`      Tx Hash: ${electionDeployTx.hash}`);
  console.log("      Đang chờ xác nhận khối trên mạng Sepolia...");
  await electionContract.waitForDeployment();
  const electionAddress = await electionContract.getAddress();
  console.log(`   ✅ BoardElection đã triển khai thành công tại: ${electionAddress}`);
  console.log(`   🔗 Etherscan: https://sepolia.etherscan.io/address/${electionAddress}`);

  // 3. Kết nối ShareToken với BoardElection (để hỗ trợ biểu quyết tăng vốn Governance)
  console.log("\n------------------------------------------------------------");
  console.log("[3/3] Kết nối liên kết Smart Contract & Phân quyền...");
  if (deployerAddress.toLowerCase() === SUPER_ADMIN_ADDRESS.toLowerCase()) {
    console.log("   ⚙️ Đang gọi setBoardElection trên ShareToken...");
    const tx = await tokenContract.setBoardElection(electionAddress);
    await tx.wait(1);
    console.log("   ✅ Đã liên kết BoardElection vào ShareToken thành công!");
  } else {
    console.log("   ⚠️ Lưu ý: Deployer không phải Super Admin. Vui lòng dùng Super Admin gọi tokenContract.setBoardElection(electionAddress).");
  }

  // 4. Cập nhật và lưu cấu hình triển khai
  const deploymentSummary = {
    network: "sepolia",
    chainId: 11155111,
    chainIdHex: "0xaa36a7",
    rpcUrl: activeRpcUrl,
    deployedAt: new Date().toISOString(),
    deployer: deployerAddress,
    superAdmin: SUPER_ADMIN_ADDRESS,
    treasury: SUPER_ADMIN_ADDRESS,
    initialSupply: INITIAL_SUPPLY.toString(),
    contracts: {
      shareToken: {
        address: tokenAddress,
        explorerUrl: `https://sepolia.etherscan.io/address/${tokenAddress}`
      },
      boardElection: {
        address: electionAddress,
        explorerUrl: `https://sepolia.etherscan.io/address/${electionAddress}`
      }
    }
  };

  const deploymentLogPath = path.join(process.cwd(), "frontend", "sepolia-deployment.json");
  fs.writeFileSync(deploymentLogPath, JSON.stringify(deploymentSummary, null, 2), "utf8");
  console.log(`\n💾 Đã lưu thông tin triển khai vào: frontend/sepolia-deployment.json`);

  // Cập nhật frontend/config.js
  const configJsPath = path.join(process.cwd(), "frontend", "config.js");
  if (fs.existsSync(configJsPath)) {
    try {
      let configContent = fs.readFileSync(configJsPath, "utf8");
      configContent = configContent.replace(
        /"tokenAddress":\s*"0x[a-fA-F0-9]{40}"/,
        `"tokenAddress": "${tokenAddress}"`
      );
      configContent = configContent.replace(
        /"electionAddress":\s*"0x[a-fA-F0-9]{40}"/,
        `"electionAddress": "${electionAddress}"`
      );
      fs.writeFileSync(configJsPath, configContent, "utf8");
      console.log("🔄 Đã tự động cập nhật địa chỉ contract mới vào frontend/config.js");
    } catch (e) {
      console.warn("Lỗi cập nhật frontend/config.js:", e.message);
    }
  }

  console.log("\n" + "=".repeat(70));
  console.log("🎉 TRIỂN KHAI HOÀN TẤT VÀ SẴN SÀNG SỬ DỤNG!");
  console.log("=".repeat(70));
}

main().catch(err => {
  console.error("❌ Lỗi khi triển khai:", err);
  process.exit(1);
});
