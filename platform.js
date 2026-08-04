/* ForgeHub — shared platform chrome for every game page.
   Loads AFTER forge.js. Injects a top bar (brand, network, balance, back-to-hub)
   so all games feel like one platform. Games keep their own internals. */
(function () {
  "use strict";
  if (typeof ForgeHub === "undefined") return;

  const ACCENT = "#f59e0b";
  const bar = document.createElement("div");
  bar.id = "fh-bar";
  bar.innerHTML = `
    <div class="fh-inner">
      <a class="fh-brand" href="../index.html" title="Back to ForgeHub">
        <span class="fh-mark">⚒</span><span>ForgeHub</span>
      </a>
      <div class="fh-meta">
        <span class="fh-net">Arc Testnet</span>
        <span class="fh-bal" id="fhBal">— USDC</span>
        <button class="fh-wallet" id="fhWallet">Connect</button>
      </div>
    </div>`;
  bar.style.cssText = `
    position:sticky;top:0;z-index:9000;backdrop-filter:blur(10px);
    background:rgba(7,11,20,.82);border-bottom:1px solid #243049;
    font-family:system-ui,Segoe UI,Roboto,sans-serif;`;
  const style = document.createElement("style");
  style.textContent = `
    #fh-bar{animation:fhSlide .4s ease both;}
    @keyframes fhSlide{from{opacity:0;transform:translateY(-12px);}to{opacity:1;transform:translateY(0);}}
    #fh-bar .fh-inner{max-width:1100px;margin:0 auto;padding:10px 18px;display:flex;align-items:center;justify-content:space-between;}
    #fh-bar .fh-brand{display:flex;align-items:center;gap:9px;text-decoration:none;color:#e8eefc;font-weight:800;font-size:16px;letter-spacing:.3px;transition:filter .15s;}
    #fh-bar .fh-brand:hover{filter:brightness(1.15);}
    #fh-bar .fh-mark{width:28px;height:28px;border-radius:8px;background:linear-gradient(135deg,#f59e0b,#ff8a5c 55%,#6ad7ff);display:grid;place-items:center;font-size:15px;color:#1a1206;box-shadow:0 3px 12px rgba(245,158,11,.3);}
    #fh-bar .fh-meta{display:flex;align-items:center;gap:10px;}
    #fh-bar .fh-net{font-size:11px;color:#8aa0c4;border:1px solid #243049;padding:3px 9px;border-radius:999px;}
    #fh-bar .fh-bal{font-size:13px;color:#e8eefc;font-family:ui-monospace,monospace;}
    #fh-bar .fh-wallet{font:inherit;cursor:pointer;border:1px solid #243049;background:#111a2e;color:#e8eefc;padding:7px 14px;border-radius:9px;font-weight:600;font-size:13px;transition:.15s;}
    #fh-bar .fh-wallet:hover{border-color:#f59e0b;transform:translateY(-1px);}
    #fh-bar .fh-wallet.on{color:#34d399;border-color:#34d399;}
    body{padding-top:0;}
    @media(prefers-reduced-motion:reduce){#fh-bar{animation:none;}}
  `;
  document.head.appendChild(style);
  document.body.insertBefore(bar, document.body.firstChild);

  const walletBtn = bar.querySelector("#fhWallet");
  const balEl = bar.querySelector("#fhBal");

  async function refresh() {
    if (!ForgeHub.address) {
      walletBtn.textContent = "Connect";
      walletBtn.classList.remove("on");
      balEl.textContent = "— USDC";
      return;
    }
    walletBtn.textContent = ForgeHub.shortAddr(ForgeHub.address);
    walletBtn.classList.add("on");
    try { balEl.textContent = (await ForgeHub.getUSDCBalance()) + " USDC"; } catch (e) {}
  }

  walletBtn.onclick = async () => {
    try {
      if (!ForgeHub.address) await ForgeHub.connectWallet();
      else { localStorage.clear(); location.reload(); }
      refresh();
    } catch (e) { ForgeHub.notify(e.message || String(e), "error"); }
  };

  // auto-connect if previously authorized
  if (window.ethereum) {
    window.ethereum.request({ method: "eth_accounts" })
      .then((accs) => { if (accs && accs.length) return ForgeHub.connectWallet(); })
      .then(refresh).catch(() => {});
  }
})();
