
  function render(){
    const connected = ForgeHub.isConnected();
    const p = ForgeHub.getProfile() || {};
    const stats = connected ? ForgeHub.getLocalStats(ForgeHub.address) : { spent:"0", payments:0, txs:[] };

    // Identity card
    const idCard = document.getElementById("idCard");
    if (idCard){
      if (connected){
        const addr = ForgeHub.shortAddr(ForgeHub.address);
        const playerName = "Player " + addr.slice(2,6).toUpperCase();
        idCard.innerHTML =
          '<div style="display:flex;align-items:center;gap:14px">' +
            '<div class="avatar" style="width:54px;height:54px"><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="20" height="12" rx="4"/><path d="M6 12h4M8 10v4M15 11.5v1a2 2 0 1 0 2 0v-1M15 11.5h2.5"/></svg></div>' +
            '<div>' +
              '<div style="font-size:18px;font-weight:800">' + playerName + '</div>' +
              '<div style="font-family:ui-monospace,monospace;color:var(--mut)">' + addr + '</div>' +
              '<div style="margin-top:6px"><span class="pill acc">Arc Testnet</span></div>' +
            '</div>' +
          '</div>' +
          '<div style="margin-top:14px"><a class="btn ghost sm" href="' + ForgeHub.EXPLORER_URL + '/address/' + ForgeHub.address + '" target="_blank" rel="noopener">View on ArcScan ↗</a></div>';
      } else {
        idCard.innerHTML =
          '<div class="empty"><div class="em"><svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/></svg></div>Connect your wallet to view your full profile.<br><br><button class="btn primary" id="pConnect"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:5px"><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/></svg>Connect Wallet</button></div>';
      }
    }

    if (!connected){
      document.getElementById("statTiles").innerHTML = "";
      document.getElementById("levelBox").innerHTML = '<div class="pt-empty">Connect to see progress.</div>';
      document.getElementById("streakBox").innerHTML = '<div class="pt-empty">—</div>';
      document.getElementById("upgradesBox").innerHTML = '<div class="pt-empty">—</div>';
      document.getElementById("scoresBox").innerHTML = '<div class="pt-empty">—</div>';
      document.getElementById("txBox").innerHTML = '<div class="pt-empty">—</div>';
      document.getElementById("achGrid").innerHTML = "";
      const pc = document.getElementById("pConnect");
      if (pc) pc.addEventListener("click", async () => {
        try { await ForgeHub.connectWallet(); ForgeHub.refreshBalance(); ForgeHub.renderNav(); render(); }
        catch(e){ ForgeHub.notify((e && e.message) || String(e), "error"); }
      });
      return;
    }

    // Connected: render full profile
    const member = await ForgeHub.getMemberStatus(ForgeHub.address).catch(()=>false);

    // Stat tiles
    document.getElementById("statTiles").innerHTML =
      '<div class="stat-tile"><div class="label">Total USDC spent</div><div class="value acc">' + stats.spent + '</div></div>' +
      '<div class="stat-tile"><div class="label">Payments</div><div class="value">' + stats.payments + '</div></div>' +
      '<div class="stat-tile"><div class="label">Games played</div><div class="value">' + (p.gamesPlayed||0) + '</div></div>' +
      '<div class="stat-tile"><div class="label">USDC balance</div><div class="value cy">' + (window.__fhBalCache||"—") + '</div></div>';

    // Level
    const xp = p.xp||0, level = p.level||1;
    document.getElementById("levelBox").innerHTML =
      '<div style="display:flex;justify-content:space-between;font-size:12px;color:var(--mut);margin-bottom:6px"><span>Level ' + level + '</span><span>' + (xp%100) + '/100 XP</span></div>' +
      '<div class="bar"><i style="width:' + Math.min(100, xp%100) + '%"></i></div>' +
      '<div style="margin-top:10px;color:var(--mut);font-size:13px">' + xp + ' total XP earned from on-chain actions.</div>';

    // Streak
    const days = new Set((stats.txs||[]).map(t => new Date(t.t).toDateString()));
    document.getElementById("streakBox").innerHTML =
      '<div style="font-size:30px;font-weight:800" class="grad-text">' + days.size + '</div>' +
      '<div style="color:var(--mut);font-size:13px;margin-top:6px">active day(s) with on-chain activity</div>';

    // Upgrades owned
    const owned = (stats.txs||[]).filter(t=>t.amountUSDC>0).map(t => t.itemId + ' <span style="color:var(--mut2)">· ' + t.gameId + '</span>');
    const uniq = Array.from(new Set(owned));
    document.getElementById("upgradesBox").innerHTML = uniq.length
      ? uniq.map(u => '<div class="pt-row"><span class="k">' + u + '</span><span class="v ok">owned ✓</span></div>').join("")
      : '<div class="pt-empty">No upgrades purchased yet.</div>';

    // Highest scores
    const scores = ForgeHub.getScores().filter(s=>s.addr===ForgeHub.address).sort((a,b)=>b.score-a.score).slice(0,5);
    const NAMES = { "star-catcher":"Star Catcher", "forge-clicker":"Forge Clicker", "tower-archer":"Tower Archer", "derin-sular":"Deep Waters" };
    document.getElementById("scoresBox").innerHTML = scores.length
      ? scores.map(s => '<div class="pt-row"><span class="k">' + (NAMES[s.gameId]||s.gameId) + '</span><span class="v">' + s.score + '</span></div>').join("")
      : '<div class="pt-empty">No scores recorded yet.</div>';

    // TX history
    const txRows = (stats.txs||[]).slice(0,12).map(t => {
      const link = t.txHash ? '<a class="btn ghost sm" style="margin-left:auto" href="' + ForgeHub.EXPLORER_URL + '/tx/' + t.txHash + '" target="_blank" rel="noopener">↗</a>' : "";
      return '<div class="pt-row"><span class="k">' + t.itemId + ' · ' + t.gameId + '</span><span class="v">' + t.amountUSDC + ' USDC</span>' + link + '</div>';
    }).join("");
    document.getElementById("txBox").innerHTML = (stats.txs||[]).length ? txRows : '<div class="pt-empty">No transactions yet.</div>';

    // Achievements
    document.getElementById("achGrid").innerHTML = ForgeHub.getAchievements().map(a =>
      '<div class="ach ' + (a.done?'done':'') + '"><div class="em"><img src="' + a.em + '" alt="' + a.title + '" style="width:100%;height:100%;object-fit:contain"></div><div><h4>' + a.title + (a.done?' <span class="pill ok">unlocked</span>':'') + '</h4><p>' + a.desc + '</p></div></div>'
    ).join("");

    // Member badge refresh
    const mb = document.getElementById("memberBadge");
    if (mb) mb.style.display = member ? "inline-flex" : "none";
  }

  // Initial render — wait for bootForge auto-connect so a pre-connected wallet shows immediately.
  (async () => {
    if (ForgeHub.whenReady) { try { await ForgeHub.whenReady; } catch(e){} }
    render();
  })();
  // re-render after wallet connect (nav auto-renders)
  const _r = ForgeHub.renderNav;
  ForgeHub.renderNav = function(){ _r(); render(); };
  // re-render on any wallet switch / disconnect / connect
  ForgeHub.onWalletChange(() => render());
