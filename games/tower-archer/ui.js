// Tower Archer - UI Controller
class GameUI {
    constructor() {
        this.screens = {
            start: document.getElementById('start-screen'),
            howToPlay: document.getElementById('how-to-play-screen'),
            game: document.getElementById('game-screen'),
            stageComplete: document.getElementById('stage-complete-screen'),
            gameOver: document.getElementById('gameover-screen')
        };
        this.overlays = {
            pause: document.getElementById('pause-overlay')
        };
        this.speedLevels = [1, 2, 3];
        this.currentSpeedIndex = 0;
        this.init();
    }

    init() {
        // Navigation
        document.getElementById('start-game-btn').addEventListener('click', async () => {
            const ok = await this.gateMember();
            if (ok) this.startGame();
        });
        document.getElementById('how-to-play-btn').addEventListener('click', () => this.showScreen('howToPlay'));
        document.getElementById('back-from-howto-btn').addEventListener('click', () => this.showScreen('start'));
        document.getElementById('pause-btn').addEventListener('click', () => this.togglePause());
        document.getElementById('resume-btn').addEventListener('click', () => this.togglePause());
        document.getElementById('quit-btn').addEventListener('click', () => this.quitToMenu());
        document.getElementById('next-stage-btn').addEventListener('click', () => this.nextStage());
        document.getElementById('menu-btn').addEventListener('click', () => this.quitToMenu());
        document.getElementById('retry-btn').addEventListener('click', () => this.retry());
        document.getElementById('menu-from-gameover-btn').addEventListener('click', () => this.quitToMenu());
        this.setupSpeedButton();
        this.renderMemberStatus();
    }

    renderMemberStatus() {
        const el = document.getElementById('member-status');
        if (!el) return;
        if (typeof ForgeHub === 'undefined' || !ForgeHub.isConnected()) {
            el.className = 'member-status warn';
            el.textContent = '🔌 Connect a wallet to save scores on-chain';
        } else {
            el.className = 'member-status ok';
            el.textContent = '✓ Connected as ' + ForgeHub.shortAddr(ForgeHub.address);
        }
    }

    showScreen(name) {
        Object.values(this.screens).forEach(s => s.classList.remove('active'));
        this.screens[name].classList.add('active');
    }

    togglePause() {
        const willPause = this.overlays.pause.classList.contains('hidden');
        if (willPause) {
            this.overlays.pause.classList.remove('hidden');
            const meta = document.getElementById('pause-meta');
            if (meta && window.game) meta.textContent = 'Stage ' + window.game.stage + ' · Score ' + window.game.score;
            if (window.game) window.game.paused = true;   // freeze the simulation
        } else {
            this.overlays.pause.classList.add('hidden');
            if (window.game) window.game.paused = false;  // resume the simulation
        }
        return willPause;
    }

    quitToMenu() {
        this.overlays.pause.classList.add('hidden');
        this.showScreen('start');
        this.renderMemberStatus();
        if (window.game) window.game.destroy();
    }

    retry() {
        this.overlays.pause.classList.add('hidden');
        this.showScreen('game');
        if (window.game) window.game.restart();
    }

    nextStage() {
        this.overlays.pause.classList.add('hidden');
        this.showScreen('game');
        if (window.game) window.game.nextStage();
    }

    setupSpeedButton() {
        const btn = document.getElementById('speed-btn');
        btn.addEventListener('click', () => {
            this.currentSpeedIndex = (this.currentSpeedIndex + 1) % this.speedLevels.length;
            btn.textContent = this.speedLevels[this.currentSpeedIndex] + 'x';
            if (window.game) window.game.setSpeed(this.speedLevels[this.currentSpeedIndex]);
        });
    }

    updateHUD(data) {
        document.getElementById('stage-number').textContent = data.stage;
        document.getElementById('wave-number').textContent = data.wave;
        document.getElementById('score-value').textContent = data.score;
        document.getElementById('lives-value').textContent = '❤️ ' + data.lives;
        this.updateTimer(data.timeRemaining, data.stageTime);
    }

    updateTimer(remaining, total) {
        const fill = document.getElementById('timer-fill');
        const text = document.getElementById('timer-text');
        const pct = Math.max(0, (remaining / total) * 100);
        fill.style.width = pct + '%';
        const mins = Math.floor(Math.max(0, remaining) / 60);
        const secs = Math.floor(Math.max(0, remaining) % 60);
        text.textContent = mins + ':' + (secs < 10 ? '0' : '') + secs;
        // Color: green > yellow > red
        if (pct > 50) fill.className = 'timer-fill';
        else if (pct > 25) fill.className = 'timer-fill timer-warning';
        else fill.className = 'timer-fill timer-danger';
    }

    showStageComplete(data) {
        document.getElementById('final-score').textContent = data.score;
        document.getElementById('enemies-defeated').textContent = data.enemiesDefeated;
        document.getElementById('time-bonus').textContent = data.timeBonus;
        document.getElementById('completed-stage').textContent = data.stage;
        this.showScreen('stageComplete');
    }

    showGameOver(data) {
        document.getElementById('gameover-score').textContent = data.score;
        document.getElementById('gameover-stage').textContent = data.stage;
        document.getElementById('gameover-enemies').textContent = data.enemiesDefeated;
        this.showScreen('gameOver');
    }

    showNotification(text, duration = 2500) {
        const el = document.getElementById('notification');
        document.getElementById('notification-text').textContent = text;
        el.classList.remove('hidden');
        setTimeout(() => el.classList.add('hidden'), duration);
    }

    startGame() {
        this.showScreen('game');
        if (!window.game) {
            window.game = new TowerArcherGame(document.getElementById('game-canvas'));
        }
        // The game screen is now visible; recompute canvas size so it fills the container.
        if (window.game.resize) window.game.resize();
        window.game.start();
    }

    async gateMember() {
        if (typeof ForgeHub === 'undefined') return true;
        try {
            return await ForgeHub.playAllowed('tower-archer');
        } catch (e) {
            ForgeHub.notify(e.message || String(e), "error");
            return false;
        }
    }
}

// Upgrade buttons
function initApp() {
    window.ui = new GameUI();
    setupUpgradeButtons();
    enforceAccessGate();
}

// Block entry for non-members (Arcy is the only free game).
async function enforceAccessGate() {
    if (typeof ForgeHub === 'undefined') return;
    try {
        const allowed = await ForgeHub.playAllowed('tower-archer');
        if (allowed) return;
        const start = document.getElementById('start-screen');
        const wrap = document.getElementById('app');
        if (start) start.innerHTML =
            '<div style="text-align:center;padding:40px;color:#e8ecff">' +
            '<h2>Join Playforge to play</h2>' +
            '<p style="opacity:0.7">Tower Archer is a members-only game. Register once (1 USDC) to unlock all games.</p>' +
            '<button id="gateRegister" style="display:inline-block;margin-top:14px;padding:12px 24px;border:0;border-radius:999px;background:linear-gradient(90deg,#7c5cff,#b18cff);color:#08110a;font-weight:600;cursor:pointer">Register · 1 USDC</button>' +
            '</div>';
        const rb = document.getElementById('gateRegister');
        if (rb) rb.addEventListener('click', async () => {
          if (rb.disabled) return;
          rb.disabled = true;
          const orig = rb.textContent;
          try {
            const ok = await ForgeHub.registerMember((stage) => {
              const map = { connect:'Connecting…', approve:'Approving…', register:'Confirm in wallet…', confirm:'Registering…', done:'✓ Member!', member:'✓ Already a member', error:orig };
              if (map[stage]) rb.textContent = (stage==='done'||stage==='member') ? map[stage] : '⏳ ' + map[stage];
            });
            if (ok === 'member'){ ForgeHub.notify("You're already a Playforge member — go play!", "info"); rb.disabled = false; rb.textContent = orig; }
            else if (ok){ location.reload(); }
            else { rb.disabled = false; rb.textContent = orig; }
          } catch(e){ ForgeHub.notify(e.message || String(e), 'error'); rb.disabled = false; rb.textContent = orig; }
        });
    } catch (e) { /* fall through; start button will gate again */ }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
} else {
    initApp();
}

function setupUpgradeButtons() {
    const types = ['speed', 'power', 'pierce', 'multi', 'extra_arrow', 'energy', 'life'];
    types.forEach(type => {
        const suffix = type === 'extra_arrow' ? 'extra-arrow' : type;
        const btn = document.getElementById('upgrade-' + suffix + '-btn');
        if (!btn) return;
        // Sync the displayed price with ARC_CONFIG (single source of truth)
        const cfg = (window.ARC_CONFIG && window.ARC_CONFIG.upgrades) ? window.ARC_CONFIG.upgrades[type] : null;
        if (cfg) {
            const costText = (cfg.cost * 1).toFixed(cfg.cost < 1 ? 2 : 0) + ' USDC';
            btn.setAttribute('data-cost', String(cfg.cost));
            const costEl = btn.querySelector('.upgrade-cost');
            if (costEl) costEl.textContent = costText;
        }
        btn.addEventListener('click', () => {
            if (!window.game) return;
            const success = window.game.purchaseUpgrade(type);
            if (success) {
                window.ui.showNotification('Upgrade purchased!');
            } else {
                window.ui.showNotification('Not enough USDC or max level!');
            }
        });
    });
    const bossBtn = document.getElementById('boss-rush-btn');
    if (bossBtn) bossBtn.addEventListener('click', () => {
        if (!window.game) return;
        window.game.purchaseBossRush();
    });
    const rainBtn = document.getElementById('rain-arrows-btn');
    if (rainBtn) rainBtn.addEventListener('click', () => {
        if (!window.game) return;
        window.game.purchaseRainOfArrows();
    });
}
