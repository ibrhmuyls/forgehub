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
const RPC_URL = "https://rpc.testnet.arc.network";
const EXPLORER_URL = "https://testnet.arcscan.app";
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
  "deep-waters": { "golden-lure":   { usdc: 0.1, repeatable: false },
                   "mystery-crate": { usdc: 0.2, repeatable: false },
                   "gear-rod":      { usdc: 0.1, repeatable: false },
                   "gear-reel":     { usdc: 0.1, repeatable: false },
                   "gear-boat":     { usdc: 0.1, repeatable: false } },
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
                    "rain-of-arrows":    { usdc: 0.2,  repeatable: false } }, true);
  // fade-in on arrival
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
    if (!/cancelled|disconnected/i.test(m)) console.warn("Playforge unhandled:", m);
    e.preventDefault && e.preventDefault();
  });
  const eth = window.ethereum || window.rabby || window.web3?.currentProvider;
  if (eth){
    eth.request({ method: "eth_accounts" })
      .then(accs => { if (accs && accs.length) return connectWallet().then(refreshBalance).then(renderNav); })
      .catch(()=>{});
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
    eth.on?.("chainChanged", () => { connectWallet().then(refreshBalance).then(renderNav).then(emitWalletChange).catch(()=>{}); });
  }
  _forgeReadyResolve && _forgeReadyResolve();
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
  registerMember, watchWalletSwitch, friendlyError, recordScore, getProfile, getAchievements, getScores, seasonInfo, refreshBalance, renderNav, bootForge, whenReady, syncAllPrices, PRICES,
  disconnectWallet, onWalletChange, emitWalletChange,
  get address(){ return userAddress; }
};

// Auto-boot when DOM ready (games call bootForge themselves if needed)
if (document.readyState !== "loading") bootForge();
else document.addEventListener("DOMContentLoaded", bootForge);
