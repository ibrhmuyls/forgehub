/* ============================================================
   Playforge — shared core (production overhaul)
   - Navigation injection (consistent across all pages)
   - Wallet state + dropdown (connected / balance / switch / disconnect)
   - Unified transaction flow with explicit states:
     idle → pending(wallet) → confirming(on-chain) → success/error
   - Local ledger + profile + achievements (fed ONLY by real confirmed txs)
   - Robust error handling (rejected / mismatch / rpc / balance / disconnected)
   - All on-chain actions are REAL (approve → register/pay → receipt)
   ============================================================ */

// ─── Config ────────────────────────────────────────────────
const USDC_ADDRESS = "0x3600000000000000000000000000000000000000";
const CHAIN_ID = 5042002;
const CHAIN_ID_HEX = "0x4CEF52";
const RPC_URL = "https://rpc.testnet.arc.io";
const EXPLORER_URL = "https://explorer.testnet.arc.io";
// Arc: native gas IS USDC. Native view = 18 decimals (gas / msg.value only); the ERC-20 view
// at USDC_ADDRESS = 6 decimals (all balances, approvals, payments and display).
const NATIVE_DECIMALS = 18;
const USDC_DECIMALS = 6;
const IS_LOCAL = ["localhost","127.0.0.1",""].includes(location.hostname);
const TEST_WALLET = IS_LOCAL && location.search.includes("testwallet=1");
const MEMBERSHIP_FEE = 1000000n;
const CONTRACT_ADDRESS = "0x0AAe869a1F1c9CF1350a7C3f60e488f886feC4D2";

const FORGE_ABI = [
  "function register()",
  "function pay(string gameId, string itemId)",
  "function hasPaid(address player, string gameId, string itemId) view returns (bool)",
  "function paidTimes(address player, string gameId, string itemId) view returns (uint256)",
  "function priceOf(string gameId, string itemId) view returns (uint256)",
  "function exists(string gameId, string itemId) view returns (bool)",
  "function repeatable(string gameId, string itemId) view returns (bool)",
  "function isMember(address player) view returns (bool)",
  "function membershipFee() view returns (uint256)",
  "function setPrice(string gameId, string itemId, uint256 priceUsdc, bool repeatable)",
  "function removePrice(string gameId, string itemId)",
  "function transferOwnership(address newOwner)",
  "function acceptOwnership()",
  "function pendingOwner() view returns (address)",
  "event Registered(address indexed player)",
  "event Payment(address indexed player, string gameId, string itemId, uint256 amount, uint256 count, uint256 time)",
  "event OwnershipTransferred(address previous, address next)",
  "event OwnershipTransferStarted(address previous, address pending)"
];
// ─── On-chain price registry (single source of truth for UI labels AND admin setup) ───
// amountUSDC is ONLY used for the UI label; the contract enforces the real price on-chain.
// Repeatable items (consumables/subscriptions) use paidCount; one-time unlocks use paid.
const PRICES = {
  "forge-clicker": { "hammer-v2": { usdc: 0.1, repeatable: false },
                     "power-gem":  { usdc: 0.1, repeatable: false },
                     "crit-forge": { usdc: 0.2, repeatable: false },
                     "auto-forge": { usdc: 0.5, repeatable: false } },
  "star-catcher": { "supernova":    { usdc: 2.0, repeatable: false },
                    "shield-boost": { usdc: 0.1, repeatable: false } },
  "tower-archer": { "upgrade-speed":      { usdc: 0.01, repeatable: true },
                    "upgrade-power":     { usdc: 0.01, repeatable: true },
                    "upgrade-pierce":    { usdc: 0.02, repeatable: true },
                    "upgrade-multi":     { usdc: 0.02, repeatable: true },
                    "upgrade-extra_arrow":{ usdc: 0.01, repeatable: true },
                    "upgrade-energy":    { usdc: 0.02, repeatable: true },
                    "upgrade-life":      { usdc: 0.01, repeatable: true },
                    "boss-rush":         { usdc: 0.1,  repeatable: false },
                    "rain-of-arrows":    { usdc: 0.2,  repeatable: false } },
};
// Helper: 6-decimal base units from a USDC float.
function usdcUnits(n){ return ethers.parseUnits(String(n), USDC_DECIMALS); }
// Admin: push every PRICES entry + forge-clicker upgrade costs to the contract via setPrice.
// Costs the live contract's price table to match PRICES. Safe to call repeatedly.
async function syncAllPrices(extra){
  if (!isConnected()) await connectWallet();
  const c = new ethers.Contract(CONTRACT_ADDRESS, FORGE_ABI, signer);
  const entries = [];
  for (const [g, items] of Object.entries(PRICES)){
    for (const [it, v] of Object.entries(items)){
      entries.push([g, it, usdcUnits(v.usdc), v.repeatable]);
    }
  }
  if (extra) for (const [g, items] of Object.entries(extra)){
    for (const [it, v] of Object.entries(items)) entries.push([g, it, usdcUnits(v.usdc), !!v.repeatable]);
  }
  for (const [g, it, price, rep] of entries){
    const tx = await c.setPrice(g, it, price, rep);
    await tx.wait();
  }
  notify("All on-chain prices synced.", "success");
}
const ERC20_ABI = [
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function balanceOf(address account) view returns (uint256)"
];

// Nav definition (single source of truth). Relative hrefs so links work from any subfolder (root or /games/X/).
// Icons are inline SVG (no emoji) — sci-fi / pixel-art feel, inherit currentColor.
const FH_PAGES = [
  { id: "home",   label: "Home",        href: "index.html",
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11.5 12 4l9 7.5"/><path d="M5 10v9h14v-9"/><path d="M10 19v-5h4v5"/></svg>' },
  { id: "games",  label: "Games",       href: "games.html",
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="18" height="11" rx="5"/><line x1="8" y1="12" x2="8" y2="12.01"/><line x1="11" y1="12" x2="11" y2="12.01"/><circle cx="16.5" cy="11" r="1"/><path d="M15 14.5h3"/></svg>' },
  { id: "leaderboard", label: "Leaderboard", href: "leaderboard.html",
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 20V10M12 20V4M19 20v-7"/><path d="M3 20h18"/><path d="M8 7l4-3 4 3"/></svg>' },
  { id: "achievements", label: "Achievements", href: "achievements.html",
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="9" r="5"/><path d="M9 13l-1.5 7L12 18l4.5 2L15 13"/><path d="M12 4.5l1 2 2 .3-1.5 1.5.4 2-1.9-1-1.9 1 .4-2L9 6.8l2-.3z" fill="currentColor" stroke="none"/></svg>' }
];
// Account-only pages — shown inside the wallet/account dropdown, not the main nav.
const FH_ACCOUNT_PAGES = [
  { id: "profile", label: "Profile",    href: "profile.html",
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8.5" r="4"/><path d="M4.5 20c.8-4 4-6 7.5-6s6.7 2 7.5 6"/></svg>' },
  { id: "settings", label: "Settings",  href: "settings.html",
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M21.5 12h-3M5.5 12h-3M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1M18.7 18.7l-2.1-2.1M7.4 7.4 5.3 5.3"/></svg>' }
];

// Forge logo mark (anvil) — svg with gradient stroke, inherits Playforge palette
const FH_LOGO_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="url(#pfLogoGrad)" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><defs><linearGradient id="pfLogoGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7c5cff"/><stop offset="1" stop-color="#3ddc97"/></linearGradient></defs><path d="M4 8h16l-2 4H6L4 8z"/><path d="M6 12h12l-1 3H7L6 12z"/><path d="M10 15v4M14 15v4"/></svg>';

// Resolve a nav href correctly whether we are at root or inside /games/X/
function fhHref(href) {
  const inGame = location.pathname.includes("/games/");
  return inGame ? "../" + href : href;
}

// ─── State ─────────────────────────────────────────────────
let provider = null, signer = null, userAddress = null;
let NETWORK_OK = true;
let FH_LEDGER = loadLedger();

// ─── Local storage: ledger / profile / achievements ────────
// This is the platform's source of truth for spend/score/profile.
// It is ONLY written after a real on-chain transaction is CONFIRMED.
const LS = {
  ledger: "forgehub.ledger.v1",
  profile: "forgehub.profile.v1",
  scores: "forgehub.scores.v1"
};
function loadLedger(){
  try { return JSON.parse(localStorage.getItem(LS.ledger) || "{}"); }
  catch { return {}; }
}
function saveLedger(){ localStorage.setItem(LS.ledger, JSON.stringify(FH_LEDGER)); }
function getProfile(){
  try { return JSON.parse(localStorage.getItem(LS.profile) || "{}"); }
  catch { return {}; }
}
function saveProfile(p){ localStorage.setItem(LS.profile, JSON.stringify(p)); }
function saveScores(s){ localStorage.setItem(LS.scores, JSON.stringify(s.slice(0,200))); }

// Record a REAL confirmed action into the local ledger + profile + achievements.
function recordTx({ kind, gameId, itemId, amountUSDC, txHash }){
  const addr = userAddress || "anon";
  FH_LEDGER[addr] = FH_LEDGER[addr] || { spent: 0, payments: 0, txs: [] };
  const L = FH_LEDGER[addr];
  L.spent = (+L.spent + (+amountUSDC || 0)).toFixed(2);
  L.payments = (L.payments || 0) + (amountUSDC > 0 ? 1 : 0);
  L.txs.unshift({ kind, gameId, itemId, amountUSDC, txHash, t: Date.now() });
  L.txs = L.txs.slice(0, 40);
  saveLedger();

  const p = getProfile();
  p.addr = addr;
  p.gamesPlayed = (p.gamesPlayed || 0);
  p.totalSpent = (+(p.totalSpent || 0) + (+amountUSDC || 0)).toFixed(2);
  p.xp = (p.xp || 0) + (amountUSDC > 0 ? Math.round(+amountUSDC * 10) : 1);
  p.level = Math.floor((p.xp || 0) / 100) + 1;
  saveProfile(p);
  checkAchievements();
  return L;
}

// ─── Achievements (real, state-based) ──────────────────────
const FH_ACHIEVEMENTS = [
  { id: "first-play", em: "First_Steps_icon.png", title: "First Steps", desc: "Play your first game." },
  { id: "spender",    em: "moneyspender_icon.png", title: "Spender",      desc: "Spend 1 USDC on-chain." },
  { id: "whale",      em: "whale_icon.png", title: "Whale",        desc: "Spend 5 USDC on-chain." },
  { id: "member",     em: "forgemember_icon.png", title: "Forge Member", desc: "Register as a Playforge member." },
  { id: "gamer",      em: "gamer_icon.png", title: "Gamer",        desc: "Play 3 different games." },
  { id: "scorer",     em: "high_scorer_icon.png", title: "High Scorer",  desc: "Reach 1000 points in any game." }
];
function getAchievements(){
  const p = getProfile();
  const done = p.achievements || {};
  return FH_ACHIEVEMENTS.map(a => ({ ...a, done: !!done[a.id] }));
}
function checkAchievements(){
  const p = getProfile();
  p.achievements = p.achievements || {};
  const addr = userAddress || "anon";
  const L = FH_LEDGER[addr] || { spent: 0, payments: 0, txs: [] };
  const games = new Set((L.txs || []).map(t => t.gameId).filter(Boolean));
  const scores = getScores();
  const maxScore = scores.length ? Math.max(...scores.map(s => s.score)) : 0;
  const grant = (id) => { if (!p.achievements[id]) { p.achievements[id] = Date.now(); } };
  if ((L.txs || []).some(t => t.kind === "register")) grant("member");
  if ((p.gamesPlayed || 0) > 0 || (L.txs || []).some(t => t.kind === "pay")) grant("first-play");
  if (+L.spent >= 1) grant("spender");
  if (+L.spent >= 5) grant("whale");
  if (games.size >= 3) grant("gamer");
  if (maxScore >= 1000) grant("scorer");
  saveProfile(p);
}

// ─── Toast / notifications ──────────────────────────────────
function notify(message, kind = "info", opts = {}){
  let host = document.getElementById("forge-toasts");
  if (!host){
    host = document.createElement("div");
    host.id = "forge-toasts";
    host.className = "forge-toasts";
    document.body.appendChild(host);
  }
  const el = document.createElement("div");
  el.className = "toast " + ({success:"ok",error:"err"}[kind] || kind || "info");
  const ICONS = {
    success: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.8"/></svg>',
    error:   '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg>',
    warn:    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l10 18H2L12 3z"/><path d="M12 10v5M12 18.5v.01"/></svg>',
    info:    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.01"/></svg>'
  };
  const ic = ICONS[kind] || ICONS.info;
  el.setAttribute("role", kind === "error" ? "alert" : "status");
  el.innerHTML = `<span class="ic">${ic}</span><div style="flex:1">${escapeHtml(message)}${opts.txHash ? `<div class="tx"><a href="${EXPLORER_URL}/tx/${escapeHtml(opts.txHash)}" target="_blank" rel="noopener noreferrer">View on Arc Explorer ↗</a></div>` : ""}</div>`;
  host.appendChild(el);
  setTimeout(() => { el.style.opacity = "0"; el.style.transform = "translateX(20px)"; setTimeout(() => el.remove(), 250); }, opts.ttl || 4800);
}
function escapeHtml(s){ return String(s).replace(/[&<>"]/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;" }[c])); }

// Turn a raw wallet/contract error into a clean, user-facing message.
function friendlyError(e){
  const raw = (e && (e.shortMessage || e.message || e.reason || (e.error && (e.error.message || e.error.reason)) || String(e))) || "Unknown error";
  const s = String(raw);
  if (/4001|user rejected|user denied|rejected action|rejected the request|denied transaction/i.test(s)) return "Action cancelled in wallet.";
  if (/already (a )?member|already registered/i.test(s)) return "You're already a Playforge member.";
  if (/insufficient (usdc )?balance|erc20: transfer amount exceeds|exceeds balance/i.test(s)) return "Insufficient USDC balance to complete this.";
  if (/allowance|approval/i.test(s) && /exceeds/i.test(s)) return "USDC approval failed — check your balance.";
  if (/wrong network|chainid|unrecognized chain|switch to/i.test(s)) return "Wrong network — please switch to Arc Testnet.";
  if (/AlreadyPaid/i.test(s)) return "You already own this item.";
  if (/ItemNotPriced/i.test(s)) return "This item is not available right now.";
  if (/ContractPaused/i.test(s)) return "Payments are paused for maintenance.";
  if (/NotMember/i.test(s)) return "Playforge membership required (1 USDC).";
  if (/not a member|requires membership|not registered/i.test(s)) return "Playforge membership required (1 USDC).";
  if (/user disconnected|disconnected/i.test(s)) return "Wallet disconnected.";
  if (/network|rpc|timeout|failed to fetch|502|503/i.test(s)) return "Network error — please try again.";
  const cleaned = s.replace(/\{[\s\S]*\}/g, "").replace(/\s+/g, " ").trim();
  return (cleaned.length > 4 && cleaned.length <= 120) ? cleaned : "Transaction failed. Please try again.";
}

// ─── Wallet ────────────────────────────────────────────────
async function connectWallet(opts = {}){
  if (TEST_WALLET){ userAddress = "0xABCDEF0000000000000000000000000000000001"; return userAddress; }
  const eth = window.ethereum || window.rabby || window.web3?.currentProvider;
  if (!eth) throw new Error("No browser wallet found. Install MetaMask or Rabby.");
  await eth.request({ method: "eth_requestAccounts" });
  provider = new ethers.BrowserProvider(eth);
  signer = await provider.getSigner();
  userAddress = await signer.getAddress();
  const net = await provider.getNetwork();
  NETWORK_OK = (Number(net.chainId) === CHAIN_ID);
  if (!NETWORK_OK && !opts.noSwitch){
    try {
      await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN_ID_HEX }] });
    } catch (e){
      if (e && (e.code === 4902 || /unrecognized chain|not added|add.*chain/i.test(String(e.message || "")))){
        try {
          await eth.request({ method: "wallet_addEthereumChain", params: [{
            chainId: CHAIN_ID_HEX, chainName: "Arc Testnet",
            rpcUrls: [RPC_URL], nativeCurrency: { name: "USDC", symbol: "USDC", decimals: NATIVE_DECIMALS },
            blockExplorerUrls: [EXPLORER_URL]
          }]});
        } catch (e2){ /* user declined */ }
      }
    }
    provider = new ethers.BrowserProvider(eth);
    signer = await provider.getSigner();
    userAddress = await signer.getAddress();
    NETWORK_OK = (Number((await provider.getNetwork()).chainId) === CHAIN_ID);
  }
  return userAddress;
}
function shortAddr(a){ return a ? a.slice(0,6) + "…" + a.slice(-4) : ""; }
function isConnected(){ return !!userAddress; }
// Fully reset wallet state (used on disconnect / account-removed).
function disconnectWallet(){
  userAddress = null; provider = null; signer = null; NETWORK_OK = false;
  window.__fhBalCache = null;
  // Tell the injected wallet (Rabby/MetaMask) to forget this dapp's connection if supported.
  try { window.ethereum?.request?.({ method: "wallet_revokePermissions", params: [{ eth_accounts: {} }] }).catch(()=>{}); } catch(e){}
}

// ─── Reads ─────────────────────────────────────────────────
async function isRegistered(addr){
  if (TEST_WALLET) return true;
  if (!provider) return false;
  try { const c = new ethers.Contract(CONTRACT_ADDRESS, FORGE_ABI, provider); return await c.isMember(addr ?? userAddress); }
  catch { return false; }
}
async function hasPaid(addr, gameId, itemId){
  if (!provider) return false;
  try { const c = new ethers.Contract(CONTRACT_ADDRESS, FORGE_ABI, provider); return await c.hasPaid(addr ?? userAddress, gameId, itemId); }
  catch { return false; }
}
async function getUSDCBalance(addr){
  const a = addr ?? userAddress; if (!a || !provider) return "0.00";
  try { const usdc = new ethers.Contract(USDC_ADDRESS, ERC20_ABI, provider); const bal = await usdc.balanceOf(a); return (Number(bal)/1e6).toFixed(2); }
  catch { return "0.00"; }
}
// member flag from BOTH on-chain (if reachable) and local ledger (confirmed)
async function getMemberStatus(addr){
  const a = addr ?? userAddress; if (!a) return false;
  const onchain = await isRegistered(a);
  if (onchain) return true;
  const L = FH_LEDGER[a];
  return !!(L && (L.payments > 0 || L.spent > 0));
}
function getLocalStats(addr){
  const a = (addr ?? userAddress) || "anon";
  const L = FH_LEDGER[a] || { spent: 0, payments: 0, txs: [] };
  return { spent: (+L.spent || 0).toFixed(2), payments: L.payments || 0, txs: L.txs || [] };
}

// ─── On-chain actions (REAL) ───────────────────────────────
async function ensureAllowance(needed){
  const need = (typeof needed === "bigint" && needed > 0n) ? needed : MEMBERSHIP_FEE;
  const usdc = new ethers.Contract(USDC_ADDRESS, ERC20_ABI, signer);
  const cur = await usdc.allowance(userAddress, CONTRACT_ADDRESS);
  if (cur < need){
    // Standing allowance to the Playforge contract only (it forwards every payment straight to
    // the treasury and never holds funds). Revoke any time from your wallet.
    const tx = await usdc.approve(CONTRACT_ADDRESS, ethers.MaxUint256);
    await tx.wait();
  }
}
async function priceOfItem(gameId, itemId){
  const c = new ethers.Contract(CONTRACT_ADDRESS, FORGE_ABI, provider || signer);
  return await c.priceOf(gameId, itemId);
}
async function register(){
  await ensureAllowance(MEMBERSHIP_FEE);
  const c = new ethers.Contract(CONTRACT_ADDRESS, FORGE_ABI, signer);
  const tx = await c.register(); await tx.wait();
  recordTx({ kind: "register", gameId: "", itemId: "membership", amountUSDC: Number(MEMBERSHIP_FEE) / 1e6, txHash: tx.hash });
}
async function ensureMember(){
  const m = await isRegistered(userAddress);
  if (!m) await register();
}
// UI entry point: connect (if needed) + register on-chain (1 USDC).
// onState(stage) lets callers drive button spinners/labels.
// Stages: 'connect' | 'approve' | 'register' | 'confirm' | 'done' | 'error' | 'member'
async function registerMember(onState){
  const set = (s) => { try { onState && onState(s); } catch(e){} };
  try {
    if (!isConnected()){ set('connect'); await connectWallet(); }
    if (!isConnected()){ set('error'); return false; }
    // Already a member? short-circuit with a friendly notice.
    if (await isRegistered(userAddress)){ set('member'); return 'member'; }
    set('approve');
    await ensureAllowance(MEMBERSHIP_FEE);
    const c = new ethers.Contract(CONTRACT_ADDRESS, FORGE_ABI, signer);
    set('register');
    notify("Registering on Playforge — confirm 1 USDC in your wallet…", "info", { ttl: 6000 });
    const tx = await c.register();
    set('confirm');
    await tx.wait();
    recordTx({ kind: "register", gameId: "", itemId: "membership", amountUSDC: Number(MEMBERSHIP_FEE) / 1e6, txHash: tx.hash });
    notify("Welcome to Playforge! Membership active.", "success", { txHash: tx.hash });
    renderNav(); emitWalletChange();
    set('done');
    return true;
  } catch (e) {
    set('error');
    notify(friendlyError(e), "error");
    return false;
  }
}
// REAL pay: ensure member → ensure allowance → pay on-chain at the CONTRACT'S price.
// The new ForgeArcade.pay(gameId,itemId) charges exactly priceOf(gameId,itemId) on-chain,
// so the caller cannot underpay. `amountUSDC` is only used for the UI/log label here.
async function pay(gameId, itemId, amountUSDC){
  if (!(await isRegistered(userAddress))) throw new Error("NotMember");
  const price = await priceOfItem(gameId, itemId);   // the contract charges exactly this
  if (price === 0n) throw new Error("This item is not available right now.");
  await ensureAllowance(price);
  const c = new ethers.Contract(CONTRACT_ADDRESS, FORGE_ABI, signer);
  const tx = await c.pay(gameId, itemId);
  await tx.wait();
  return tx;
}

// ─── Confirm modal (accessible, replaces window.confirm) ───
function confirmModal({ title, body, confirmLabel = "Continue", cancelLabel = "Cancel" }){
  return new Promise((resolve) => {
    const back = document.createElement("div");
    back.className = "fh-modal-back open";
    back.innerHTML = `<div class="fh-modal" role="dialog" aria-modal="true" aria-labelledby="fhMTitle">
      <h3 id="fhMTitle">${escapeHtml(title)}</h3>
      <p class="m-sub">${escapeHtml(body)}</p>
      <div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap">
        <button class="btn ghost" data-act="no">${escapeHtml(cancelLabel)}</button>
        <button class="btn primary" data-act="yes">${escapeHtml(confirmLabel)}</button>
      </div></div>`;
    const done = (v) => { document.removeEventListener("keydown", onKey); back.remove(); resolve(v); };
    const onKey = (e) => { if (e.key === "Escape") done(false); };
    back.addEventListener("click", (e) => { if (e.target === back) done(false); const a = e.target.closest("[data-act]"); if (a) done(a.dataset.act === "yes"); });
    document.addEventListener("keydown", onKey);
    document.body.appendChild(back);
    back.querySelector('[data-act="yes"]').focus();
  });
}

// ─── Unified transaction flow (UI states) ──────────────────
// opts: { gameId, itemId, amountUSDC, label, onConfirmed(tx) }
// Returns true on success. Drives all loading/pending/confirming/success/error UI.
async function txFlow(opts){
  const { gameId, itemId, amountUSDC, label = "Transaction", onConfirmed } = opts;
  try {
    if (!isConnected()){
      notify("Connect your wallet first.", "warn");
      await connectWallet();
      renderNav();
    }
    if (!NETWORK_OK){ notify("Wrong network. Switch your wallet to Arc Testnet.", "error"); return false; }

    // Joining costs a separate 1 USDC — never charge it silently on top of an item purchase.
    if (!(await isRegistered(userAddress))){
      const join = await confirmModal({
        title: "Join Playforge first",
        body: "In-game purchases need a one-time Playforge membership (1 USDC). It is a separate payment from this item. Join now?",
        confirmLabel: "Join for 1 USDC", cancelLabel: "Not now"
      });
      if (!join) return false;
      notify("Confirm the 1 USDC membership in your wallet…", "info", { ttl: 6000 });
      await register();
      notify("Membership active.", "success");
      renderNav(); emitWalletChange();
    }
    notify(label + " — confirm in wallet…", "info", { ttl: 6000 });
    const tx = await pay(gameId, itemId, amountUSDC);             // wallet opens + signs; we WAIT for receipt
    notify(label + " confirmed.", "success", { txHash: tx.hash });
    recordTx({ kind: "pay", gameId, itemId, amountUSDC: +amountUSDC || 0, txHash: tx.hash });
    if (onConfirmed) await onConfirmed(tx);
    renderNav();
    return true;
  } catch (e){
    const msg = friendlyError(e);
    notify(msg, /cancelled/i.test(msg) ? "warn" : "error");
    return false;
  }
}

// ─── Game access rules ──────────────────────────────────────
// Platform model (see ForgeArcade.sol): players register once (1 USDC) to become a
// member, then all in-game payments require membership. Arcy is the free, no-account
// showcase game; every other title requires an active membership.
const FREE_GAMES = new Set(["arcy-neon-runner", "arcy"]);
const GAME_IDS = {
  "tower-archer": "tower-archer",
  "forge-clicker": "forge-clicker",
  "star-catcher": "star-catcher",
  "arcy-neon-runner": "arcy-neon-runner"
};
function resolveGameId(raw){
  if (!raw) return "";
  return GAME_IDS[raw] || raw;
}
// Central access gate. Returns true if the connected wallet may play `gameId`.
// Free games (Arcy) always allowed. Everything else requires an active membership —
// but we do NOT auto-register; the player must explicitly join Playforge first.
async function playAllowed(gameId){
  const gid = resolveGameId(gameId);
  if (FREE_GAMES.has(gid)) return true;
  if (!isConnected()){
    try { await connectWallet(); renderNav(); }
    catch(e){ notify(friendlyError(e), "error"); return false; }
  }
  try {
    const m = await isRegistered(userAddress);
    if (m) return true;
    notify("This game requires Playforge membership (1 USDC). Connect a wallet and register to play.", "warn");
    return false;   // block — no automatic registration
  } catch(e){
    notify(friendlyError(e), "error");
    return false;
  }
}
// Backwards-compatible alias used by older game entry points.
async function requireMember(gameId){
  return playAllowed(gameId || "");
}

// Watch for wallet/account switches during gameplay. Calls cb(newAddr) whenever the
// active account changes (or disconnects). Games use this to pause + warn instead of
// silently continuing with a stale address.
function watchWalletSwitch(cb){
  if (typeof cb !== "function") return () => {};
  return onWalletChange((addr) => { try { cb(addr); } catch(e){} });
}

// ─── Record a free score (no chain) — used by games for leaderboard ----------
// Weekly season window (resets every Monday 00:00 UTC). Used for timed/competitive leaderboards.
function seasonWeekStart(t = Date.now()){
  const d = new Date(t); d.setUTCHours(0,0,0,0);
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  d.setUTCDate(d.getUTCDate() - day);
  return d.getTime();
}
function recordScore(gameId, score, meta = {}){
  const addr = userAddress || "anon";
  const scores = getScores();
  scores.push({ gameId, score: Math.round(score), addr, name: "Player " + shortAddr(addr).slice(2,6).toUpperCase(), t: Date.now(), season: seasonWeekStart(), meta });
  saveScores(scores);
  const p = getProfile(); p.gamesPlayed = (p.gamesPlayed||0)+1; saveProfile(p);
  checkAchievements();
}
// Get scores, optionally filtered to the current weekly season (for timed boards).
function getScores(season = false){
  try {
    const all = JSON.parse(localStorage.getItem(LS.scores) || "[]");
    if (!season) return all;
    const ws = seasonWeekStart();
    return all.filter(s => s.season === ws);
  } catch { return []; }
}
function seasonInfo(){
  const start = seasonWeekStart();
  const end = start + 7*24*3600*1000;
  return { start, end, label: "Week of " + new Date(start).toUTCString().slice(5,16) };
}

// ─── Navigation injection (single consistent shell) ────────
function currentPageId(){
  const f = location.pathname.split("/").pop() || "index.html";
  if (f === "index.html") return "home";
  if (f.startsWith("games")) return "games";
  if (f.startsWith("leaderboard")) return "leaderboard";
  if (f.startsWith("achievements")) return "achievements";
  if (f.startsWith("profile")) return "profile";
  if (f.startsWith("settings")) return "settings";
  return "";
}
function buildNav(){
  const page = currentPageId();
  const nav = document.createElement("nav");
  nav.className = "fh-nav";
  nav.setAttribute("aria-label", "Primary");
  nav.innerHTML = `
    <div class="nav-inner">
      <a class="fh-brand" href="${fhHref("index.html")}"><span class="mark"><img src="${fhHref("PlayForgeMain_icon.png")}" alt="" /></span> Playforge</a>
      <button class="nav-burger" aria-label="Menu" aria-expanded="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
      <div class="nav-links" id="fhNavLinks">
        ${FH_PAGES.map(p => `<a href="${fhHref(p.href)}" class="${p.id === page ? "active" : ""}" aria-current="${p.id === page ? "page" : "false"}"><span class="nav-ic" aria-hidden="true">${p.icon}</span> <span class="nav-txt">${p.label}</span></a>`).join("")}
      </div>
      <div class="nav-right" id="fhNavRight"></div>
    </div>
    <div class="fh-wmenu" id="fhWmenu" role="menu" aria-label="Wallet"></div>`;
  document.body.insertBefore(nav, document.body.firstChild);
  // burger
  const burger = nav.querySelector(".nav-burger");
  burger.addEventListener("click", () => {
    const links = nav.querySelector("#fhNavLinks");
    const open = links.classList.toggle("open");
    burger.setAttribute("aria-expanded", open ? "true" : "false");
  });
  // wallet area + menu
  renderNav();
  // close menu on outside click
  document.addEventListener("click", (e) => {
    const m = nav.querySelector("#fhWmenu");
    if (m && m.classList.contains("open") && !m.contains(e.target) && !nav.querySelector("#fhNavRight").contains(e.target)){
      m.classList.remove("open");
    }
  });
}
async function renderNav(){
  const right = document.getElementById("fhNavRight");
  if (!right) return;
  if (isConnected()){
    const bal = window.__fhBalCache || "—";
    const member = await getMemberStatus(userAddress).catch(()=>false);
    right.innerHTML = `
      <span class="fh-bal" title="USDC balance (ERC-20 view, 6 decimals)"><span class="bal">${bal}</span> USDC</span>
      <span class="fh-member-pill ${member ? "is-member" : ""}" title="Playforge membership">${member ? "Member" : "Not a member"}</span>
      <div class="fh-wallet" id="fhWallet" role="button" tabindex="0" aria-haspopup="true" aria-label="Account menu">
        <span class="dot ${member ? "ok" : ""}" title="${member ? "Member" : "Connected"}"></span>
        <span class="addr">${shortAddr(userAddress)}</span>
        <svg class="wchev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>
      </div>`;
    const w = right.querySelector("#fhWallet");
    w.addEventListener("click", toggleWalletMenu);
    w.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleWalletMenu(); } });
    refreshWalletMenu();
  } else {
    right.innerHTML = `<button class="btn primary sm" id="fhConnect">Connect Wallet</button>
      <a class="btn ghost sm" href="${fhHref("games.html")}">Browse Games</a>`;
    right.querySelector("#fhConnect").addEventListener("click", async () => {
      try { await connectWallet(); renderNav(); await refreshBalance(); }
      catch(e){ notify(friendlyError(e), "error"); }
    });
  }
  // Hero CTA — single clear action. Nav already holds Connect Wallet, so the hero never duplicates it.
  const explore = document.querySelector(".hero .cta a.btn.primary");
  if (explore){
    explore.textContent = "Explore Games";
    explore.href = "games.html";
  }
}
async function refreshBalance(){
  if (!isConnected()) return;
  const bal = await getUSDCBalance();
  window.__fhBalCache = bal;
  document.querySelectorAll("#fhNavRight .bal, #fhWmenu .bal").forEach(el => { el.textContent = bal; });
}
function refreshWalletMenu(){
  const m = document.getElementById("fhWmenu");
  if (!m || !isConnected()) return;
  m.innerHTML = `
    <div class="wm-head">
      <span class="dot"></span>
      <span class="addr">${shortAddr(userAddress)}</span>
    </div>
    <div class="wm-sub">Arc Testnet · <span class="bal">${window.__fhBalCache||"—"}</span> USDC</div>
    <hr style="border:0;border-top:1px solid var(--line);margin:8px 0;">
    ${FH_ACCOUNT_PAGES.map(p => `<a class="mi" href="${fhHref(p.href)}">${p.icon}<span>${p.label}</span></a>`).join("")}
    <hr style="border:0;border-top:1px solid var(--line);margin:8px 0;">
    <a class="mi" href="${EXPLORER_URL}/address/${userAddress}" target="_blank" rel="noopener noreferrer"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5H5V6h5"/></svg><span>View on explorer</span></a>
    <button class="mi" id="fhSwitch"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg><span>Switch wallet</span></button>
    <button class="mi danger" id="fhDisconnect"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4H5v16h4M16 8l4 4-4 4M20 12H9"/></svg><span>Disconnect</span></button>`;
  m.querySelector("#fhSwitch").addEventListener("click", async () => {
    try { await window.ethereum.request({ method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] }); } catch(e){}
    m.classList.remove("open");
  });
  m.querySelector("#fhDisconnect").addEventListener("click", () => {
    disconnectWallet();
    notify("Disconnected.", "info");
    renderNav();
    emitWalletChange();
  });
}
function toggleWalletMenu(){
  const m = document.getElementById("fhWmenu");
  if (!m) return;
  const open = m.classList.toggle("open");
  if (open) refreshWalletMenu();
}

// ─── Boot ──────────────────────────────────────────────────
function ensureStyles(){
  if (!document.getElementById("forge-ui-css")){
    const inGame = location.pathname.includes("/games/");
    // pages in /games/X/ need ../../ ; pages in /games/X.html need ../ ; root needs ""
    const prefix = !inGame ? "" : (location.pathname.split("/games/")[1] || "").includes("/") ? "../../" : "../";
    const l = document.createElement("link");
    l.id = "forge-ui-css"; l.rel = "stylesheet";
    l.href = prefix + "forge-ui.css";
    document.head.appendChild(l);
  }
  if (!document.getElementById("forge-fonts")){
    const f = document.createElement("link");
    f.id = "forge-fonts"; f.rel = "stylesheet";
    f.href = "https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap";
    document.head.appendChild(f);
  }
}
function ensureBackButton(){
  const inGame = location.pathname.includes("/games/");
  if (inGame && !document.getElementById("fhBack")){
    const a = document.createElement("a");
    a.id = "fhBack"; a.className = "fh-back"; a.href = fhHref("index.html");
    a.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg> Playforge';
    document.body.appendChild(a);
  }
}
// Smooth SPA-style transitions for internal navigation (no jarring white flash).
let fhTransitioning = false;
function resolveHref(href){
  // Resolve any href to an absolute-ish "/..." form using current location, so comparison & navigation are correct from any subfolder.
  if (!href || href.startsWith("/") || href.startsWith("http") || href.startsWith("#")) return href;
  const base = location.pathname.replace(/\/[^/]*$/, "/");
  let parts = (base + href).split("/");
  const out = [];
  for (const p of parts){
    if (p === "" || p === ".") continue;
    if (p === "..") out.pop();
    else out.push(p);
  }
  return "/" + out.join("/");
}
function enablePageTransitions(){
  document.addEventListener("click", (e) => {
    if (fhTransitioning || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest("a");
    if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
    const href = a.getAttribute("href");
    if (!href || href.startsWith("#") || href.startsWith("http") || href.startsWith("//") || href.startsWith("mailto:")) return;
    if (href.includes("arcscan.app") || href.includes("testnet.arcscan")) return;
    const from = resolveHref("");      // current page absolute path
    const to = resolveHref(href);       // target absolute path
    // same page (including hash anchors) → let browser handle
    if (to === from || to.startsWith(from + "#")) return;
    e.preventDefault();
    fhTransitioning = true;
    document.body.classList.add("fh-leaving");
    // Match the CSS transition duration (280ms) before navigating so the fade-out completes smoothly.
    setTimeout(() => { window.location.href = to; }, 280);
  }, true);
  // fade-in on arrival — keep it subtle (translate only) so there is no opacity flash
  document.body.classList.add("fh-entering");
  requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove("fh-entering")));
  // reset guard if navigation was cancelled/blocked or user hits browser Back/Forward
  window.addEventListener("pageshow", () => { fhTransitioning = false; document.body.classList.remove("fh-leaving"); });
  window.addEventListener("popstate", () => { fhTransitioning = false; document.body.classList.remove("fh-leaving", "fh-entering"); });
  window.addEventListener("hashchange", () => { fhTransitioning = false; });
}
function bootForge(){
  ensureStyles();
  buildNav();
  ensureBackButton();
  enablePageTransitions();
  // Swallow stray rejections (e.g. user closing wallet popup) so they never surface as phantom errors.
  window.addEventListener("unhandledrejection", (e) => {
    const m = friendlyError(e && e.reason ? e.reason : e);
    // Only log non-user-initiated cancellations; never show raw dumps to the user.
    if (!/cancelled|disconnected|user rejected|denied/i.test(m)) console.warn("Playforge unhandled:", m);
    e.preventDefault && e.preventDefault();
  });
  const eth = window.ethereum || window.rabby || window.web3?.currentProvider;
  if (eth){
    eth.request({ method: "eth_accounts" })
      .then(accs => { if (accs && accs.length) return connectWallet({ noSwitch: true }).then(refreshBalance).then(renderNav); })
      .catch(()=>{})
      .finally(() => { _forgeReadyResolve && _forgeReadyResolve(); });
    // Account switched in wallet (e.g. Rabby) → fully re-sync and broadcast.
    eth.on?.("accountsChanged", async (accs) => {
      try {
        if (!accs || !accs.length){ disconnectWallet(); }
        else { await connectWallet(); await refreshBalance(); }
      } catch(e){ disconnectWallet(); }
      renderNav();
      emitWalletChange();
    });
    eth.on?.("disconnect", () => { disconnectWallet(); renderNav(); emitWalletChange(); });
    eth.on?.("chainChanged", () => { connectWallet({ noSwitch: true }).then(refreshBalance).then(renderNav).then(emitWalletChange).catch(()=>{}); });
  }
  if (!eth) _forgeReadyResolve && _forgeReadyResolve();
}

// ─── Wallet change pub/sub (so pages re-render on connect/switch/disconnect) ──
const _walletListeners = new Set();
function onWalletChange(cb){ if (typeof cb === "function") _walletListeners.add(cb); return () => _walletListeners.delete(cb); }
function emitWalletChange(){ _walletListeners.forEach(cb => { try { cb(userAddress); } catch(e){} }); }
// Resolves once bootForge has finished its initial wallet auto-connect attempt,
// so pages can safely render after the connected state is known.
let _forgeReadyResolve; const whenReady = new Promise(r => { _forgeReadyResolve = r; });
window.Playforge = window.ForgeHub = {
  USDC_ADDRESS, CONTRACT_ADDRESS, CHAIN_ID, RPC_URL, EXPLORER_URL, MEMBERSHIP_FEE,
  FORGE_ABI, ERC20_ABI,
  connectWallet, isConnected, shortAddr, isRegistered, hasPaid, getUSDCBalance,
  getMemberStatus, getLocalStats, pay, notify, requireMember, playAllowed, txFlow,
  registerMember, priceOfItem, confirmModal, watchWalletSwitch, friendlyError, recordScore, getProfile, getAchievements, getScores, seasonInfo, refreshBalance, renderNav, bootForge, whenReady, syncAllPrices, PRICES,
  disconnectWallet, onWalletChange, emitWalletChange,
  get address(){ return userAddress; }
};

// Auto-boot when DOM ready (games call bootForge themselves if needed)
if (document.readyState !== "loading") bootForge();
else document.addEventListener("DOMContentLoaded", bootForge);
