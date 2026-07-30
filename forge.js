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

// Player on-chain stats: membership + total USDC spent (from Payment events)
async function getPlayerStats(addr) {
  const a = addr ?? userAddress;
  if (!a) return { member: false, spent: "0", payments: 0 };
  try {
    const c = new ethers.Contract(CONTRACT_ADDRESS, FORGE_ABI, provider);
    const member = await c.isMember(a);
    try {
      const filter = c.filters.Payment(a);
      const logs = await c.queryFilter(filter, 0, "latest");
      let spentWei = 0n;
      for (const l of logs) spentWei += (l.args && l.args.amount) ? BigInt(l.args.amount) : 0n;
      const spent = (Number(spentWei) / 1e6).toFixed(2);
      return { member, spent, payments: logs.length };
    } catch (e) {
      // fallback: Payment event read failed, return member status only
      return { member, spent: "0", payments: 0 };
    }
  } catch (e) {
    // contract call failed entirely — return safe defaults
    console.error("[ForgeHub] getPlayerStats failed:", e);
    notify("Kontrat okunamadı: " + (e.message || "").slice(0, 60), "error");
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
async function ensureAllowance(amount) {
  const usdc = new ethers.Contract(USDC_ADDRESS, ERC20_ABI, signer);
  const current = await usdc.allowance(userAddress, CONTRACT_ADDRESS);
  if (current < amount) {
    const tx = await usdc.approve(CONTRACT_ADDRESS, amount);
    await tx.wait(); // ← receipt beklenir, sonraki tx'e geçilmez
  }
}

async function register() {
  await ensureAllowance(MEMBERSHIP_FEE);
  const c = new ethers.Contract(CONTRACT_ADDRESS, FORGE_ABI, signer);
  const tx = await c.register();
  await tx.wait();
}

// amountUSDC is a human string like "0.1"
async function pay(gameId, itemId, amountUSDC) {
  const amount = ethers.parseUnits(amountUSDC, 6);
  await ensureAllowance(amount);
  const c = new ethers.Contract(CONTRACT_ADDRESS, FORGE_ABI, signer);
  const tx = await c.pay(gameId, itemId, amount);
  await tx.wait();
}

// ─── Membership gate (call at the top of every game page) ───────────────────
// Ensures the player is connected AND a registered ForgeHub member before play.
// If not, shows a blocker with a link back to the hub to register.
// Returns true if allowed to play.
async function requireMember() {
  if (!userAddress) {
    try { await connectWallet(); } catch (e) { notify(e.message || String(e), "error"); return false; }
  }
  const member = await isRegistered();
  if (!member) {
    notify("ForgeHub üyesi değilsin. Önce üye olman gerekiyor.", "error");
    // Show a blocker overlay if the page provides one, else redirect.
    const gate = document.getElementById("forge-gate");
    if (gate) gate.style.display = "flex";
    else if (window.location.pathname.indexOf("index.html") === -1) {
      setTimeout(() => { window.location.href = "../index.html"; }, 1800);
    }
    return false;
  }
  const gate = document.getElementById("forge-gate");
  if (gate) gate.style.display = "none";
  return true;
}

// Expose for games/hub
window.ForgeHub = {
  USDC_ADDRESS, CONTRACT_ADDRESS, CHAIN_ID, RPC_URL, EXPLORER_URL, MEMBERSHIP_FEE,
  connectWallet, isRegistered, hasPaid, register, pay, notify, shortAddr, requireMember, getPlayerStats, getUSDCBalance,
  get address() { return userAddress; }
};
