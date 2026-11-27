import fs from 'fs';
import vm from 'vm';

const abiData = JSON.parse(fs.readFileSync('frontend/contracts-abi.json', 'utf8'));
let cfg = fs.readFileSync('frontend/config.js', 'utf8');

// Run in VM to safely extract window.APP_CONFIG even with comments
const sandbox = { window: {} };
vm.createContext(sandbox);
vm.runInContext(cfg, sandbox);

sandbox.window.APP_CONFIG.tokenAbi = abiData.ShareToken;
sandbox.window.APP_CONFIG.electionAbi = abiData.BoardElection;

const newContent = '// File cấu hình kết nối Smart Contract và Mạng Blockchain cho Frontend dApp\nwindow.APP_CONFIG = ' + JSON.stringify(sandbox.window.APP_CONFIG, null, 2) + ';\n';
fs.writeFileSync('frontend/config.js', newContent, 'utf8');
console.log('Updated frontend/config.js successfully with VM!');
