/* ForgeHub — shared wallet + on-chain payment helpers (browser-only, no build step).
 * Loaded by both the hub (index.html) and every game HTML via <script src="../forge.js">.
 * Uses ethers v6 UMD from a CDN; the user connects with their own browser wallet (e.g. MetaMask).
 * No private keys, no backend, no npm.
 */

// ─── Network + contract configuration ───────────────────────────────────────
// USDC's ERC-20 interface on Arc Testnet (6 decimals). NOT the native/gas USDC.
const USDC_ADDRESS = "0x3600000000000000000000000000000000000000";
const CHAIN_ID = 5042002;                  // Arc Testnet
const CHAIN_ID_HEX = "0x4CEF52";
const RPC_URL = "https://rpc.testnet.arc.network";
const EXPLORER_URL = "https://testnet.arcscan.app";
const MEMBERSHIP_FEE = 1000000n;           // 1 USDC (6 decimals)

// Deployed on Arc Testnet — block 54040198. Verify on https://testnet.arcscan.app
const CONTRACT_ADDRESS = "0x7796Ca82c176845f4b89e251B832DbB41752C53C";

// Minimal ABI — only what the frontend calls.
const FORGE_ABI = [
  "function register()",
  "function pay(string gameId, string itemId, uint256 amount)",
  "function hasPaid(address player, string gameId, string itemId) view returns (bool)",
  "function isMember(address player) view returns (bool)",
  "function membershipFee() view returns (uint256)",
  "event Registered(address indexed player)",
  "event Payment(address indexed player, string gameId, string itemId, uint256 amount, uint256 time)"
];
const ERC20_ABI = [
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function balanceOf(address account) view returns (uint256)"
];

// ─── State ─────────────────────────────────────────────────────────────────
let provider = null;
let signer = null;
let userAddress = null;

// ─── Toast / notify (works on any page that includes this script) ──────────
function notify(message, kind = "info") {
  let host = document.getElementById("forge-toasts");
  if (!host) {
    host = document.createElement("div");
    host.id = "forge-toasts";
    host.style.cssText =
      "position:fixed;top:16px;right:16px;z-index:9999;display:flex;flex-direction:column;gap:8px;max-width:320px;";
    document.body.appendChild(host);
  }
  const el = document.createElement("div");
  const bg = kind === "error" ? "#7f1d1d" : kind === "success" ? "#14532d" : "#1e293b";
  el.style.cssText = `background:${bg};color:#e2e8f0;padding:10px 14px;border-radius:10px;font:13px/1.4 system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.4);`;
  el.textContent = message;
  host.appendChild(el);
  setTimeout(() => el.remove(), 4500);
}

// ─── Wallet ─────────────────────────────────────────────────────────────────
async function connectWallet() {
  if (!window.ethereum) {
    throw new Error("Tarayıcı cüzdanı bulunamadı. MetaMask gibi bir uzantı yükleyin.");
  }
  await window.ethereum.request({ method: "eth_requestAccounts" });
  provider = new ethers.BrowserProvider(window.ethereum);
  signer = await provider.getSigner();
  userAddress = await signer.getAddress();

  const net = await provider.getNetwork();
  if (Number(net.chainId) !== CHAIN_ID) {
    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: CHAIN_ID_HEX }]
      });
    } catch {
      await window.ethereum.request({
        method: "wallet_addEthereumChain",
        params: [{
          chainId: CHAIN_ID_HEX,
          chainName: "Arc Testnet",
          rpcUrls: [RPC_URL],
          nativeCurrency: { name: "USDC", symbol: "USDC", decimals: 6 },
          blockExplorerUrls: [EXPLORER_URL]
        }]
      });
    }
    // re-fetch signer after a possible network switch
    provider = new ethers.BrowserProvider(window.ethereum);
    signer = await provider.getSigner();
    userAddress = await signer.getAddress();
  }
  return userAddress;
}

function shortAddr(a) {
  return a ? a.slice(0, 6) + "…" + a.slice(-4) : "";
}

// ─── Reads ──────────────────────────────────────────────────────────────────
async function isRegistered(addr) {
  const c = new ethers.Contract(CONTRACT_ADDRESS, FORGE_ABI, provider);
  return c.isMember(addr ?? userAddress);
}
async function hasPaid(addr, gameId, itemId) {
  const c = new ethers.Contract(CONTRACT_ADDRESS, FORGE_ABI, provider);
  return c.hasPaid(addr ?? userAddress, gameId, itemId);
}

// Player on-chain stats: membership only (event logs disabled — Arc testnet RPC rejects eth_getLogs)
async function getPlayerStats(addr) {
  const a = addr ?? userAddress;
  if (!a) return { member: false, spent: "0", payments: 0 };
  try {
    const c = new ethers.Contract(CONTRACT_ADDRESS, FORGE_ABI, provider);
    const member = await c.isMember(a);
    return { member, spent: "0", payments: 0 };
  } catch (e) {
    console.error("[ForgeHub] getPlayerStats failed:", e);
    return { member: false, spent: "0", payments: 0 };
  }
}

async function getUSDCBalance(addr) {
  const a = addr ?? userAddress;
  if (!a) return "0.00";
  try {
    const usdc = new ethers.Contract(USDC_ADDRESS, ERC20_ABI, provider);
    const bal = await usdc.balanceOf(a);
    return (Number(bal) / 1e6).toFixed(2);
  } catch (e) {
    return "0.00";
  }
}

// ─── Approve-then-act (Tower Archer dersi: receipt beklenir, yarış önlenir) ──
// One-time UNLIMITED approval so every later USDC payment/register just works
// (single wallet confirmation, no per-action approve rejections).
async function ensureAllowance() {
  const usdc = new ethers.Contract(USDC_ADDRESS, ERC20_ABI, signer);
  const MAX = ethers.MaxUint256;
  const current = await usdc.allowance(userAddress, CONTRACT_ADDRESS);
  if (current < MEMBERSHIP_FEE) {            // not yet approved enough
    const tx = await usdc.approve(CONTRACT_ADDRESS, MAX);
    await tx.wait();
  }
}

async function register() {
  await ensureAllowance();
  const c = new ethers.Contract(CONTRACT_ADDRESS, FORGE_ABI, signer);
  const tx = await c.register();
  await tx.wait();
}

// Soft gate: if not a member yet, silently register first, then proceed.
// This lets a freshly-connected player pay/play without a separate "become member" wall.
async function ensureMember() {
  const c = new ethers.Contract(CONTRACT_ADDRESS, FORGE_ABI, provider);
  const member = await c.isMember(userAddress);
  if (!member) await register();
}

// amountUSDC is a human string like "0.1"
async function pay(gameId, itemId, amountUSDC) {
  const amount = ethers.parseUnits(amountUSDC, 6);
  await ensureMember();        // auto-register if not a member yet
  await ensureAllowance();
  const c = new ethers.Contract(CONTRACT_ADDRESS, FORGE_ABI, signer);
  const tx = await c.pay(gameId, itemId, amount);
  await tx.wait();
  return tx;
}

// ─── Membership gate (call at the top of every game page) ───────────────────
// Soft gate: a connected player can always play. If not yet a member, we just
// show a hint — membership is auto-handled the first time they spend USDC.
// Returns true so the game proceeds either way.
async function requireMember() {
  if (!userAddress) {
    try { await connectWallet(); } catch (e) { notify(e.message || String(e), "error"); return false; }
  }
  const member = await isRegistered();
  if (!member) {
    notify("Tip: your first USDC purchase also unlocks ForgeHub membership.", "info");
  }
  const gate = document.getElementById("forge-gate");
  if (gate) gate.style.display = "none";
  return true;
}

// Expose for games/hub
window.ForgeHub = {
  USDC_ADDRESS, CONTRACT_ADDRESS, CHAIN_ID, RPC_URL, EXPLORER_URL, MEMBERSHIP_FEE,
  connectWallet, isRegistered, hasPaid, register, pay, notify, shortAddr, requireMember, ensureMember, getPlayerStats, getUSDCBalance,
  get address() { return userAddress; }
};
