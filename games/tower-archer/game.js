/* Tower Archer - Arc Testnet Tower Defense */

class TowerArcherGame {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.running = false;
        this.paused = false;
        this.speed = 1;
        this.lastTime = 0;
        this.stage = 1;
        this.wave = 1;
        this.score = 0;
        this.lives = ARC_CONFIG.gameplay.baseLives;
        this.timeRemaining = ARC_CONFIG.gameplay.baseStageTime;
        this.enemies = [];
        this.arrows = [];
        this.enemyProjectiles = [];
        this.particles = [];
        this.pickups = [];
        this.enemySpawnTimer = 0;
        this.waveEnemiesRemaining = 0;
        this.waveActive = false;
        this.stageActive = false;
        this.arrowsInFlight = 0;
        this.gameOver = false;
        this.stageComplete = false;
        this.enemiesDefeated = 0;
        this.totalEnemiesInStage = 0;
        this.fireRate = ARC_CONFIG.gameplay.baseFireRate;
        this.damage = ARC_CONFIG.gameplay.baseDamage;
        this.arrowCount = ARC_CONFIG.gameplay.baseArrowCount;
        this.pierceCount = 0;
        this.energy = 0;
        this.maxEnergy = 3;
        this.activeAbility = null;
        this.abilityDuration = 0;
        this.upgrades = { speed: 0, power: 0, pierce: 0, multi: 0, extra_arrow: 0, energy: 0, life: 0 };
        this.mouseX = 0;
        this.mouseY = 0;
        this.recoil = 0;
        this.cameraShake = 0;
        this.combo = 0;
        this.comboTimer = 0;
        this.bossWarning = 0;
        
        this.tower = { x: 0, y: 0, width: 120, height: 200 };
        this.player = { x: 0, y: 0, angle: 0 };
        
        this.resize();
        this.setupInput();
        window.addEventListener('resize', () => this.resize());

        // ─── Wallet switch guard ───
        // If the player swaps accounts mid-game, freeze the simulation and show a
        // warning overlay instead of silently continuing with a stale address.
        this._activeAddr = (window.ForgeHub && window.ForgeHub.address) || null;
        if (window.ForgeHub && window.ForgeHub.onWalletChange) {
            window.ForgeHub.onWalletChange((newAddr) => {
                if (!this._activeAddr) { this._activeAddr = newAddr; return; }
                if (newAddr && newAddr.toLowerCase() !== this._activeAddr.toLowerCase() && this.running && !this.gameOver) {
                    this.paused = true;
                    this.showWalletSwitchOverlay(newAddr);
                }
            });
        }
    }

    showWalletSwitchOverlay(newAddr) {
        if (document.getElementById('walletSwitchOverlay')) return;
        const ov = document.createElement('div');
        ov.id = 'walletSwitchOverlay';
        ov.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;background:rgba(5,8,14,.82);backdrop-filter:blur(6px);text-align:center;color:#e8ecff;padding:24px';
        ov.innerHTML = '<div style="max-width:360px"><div style="font-size:40px;margin-bottom:10px">🔄</div>' +
            '<h2 style="margin:0 0 8px">Wallet switched</h2>' +
            '<p style="opacity:.75;font-size:14px;line-height:1.5">Your wallet changed to <code style="color:#7c5cff">' + (newAddr ? window.ForgeHub.shortAddr(newAddr) : 'a different account') + '</code>. ' +
            'Your game is paused to keep your progress safe.</p>' +
            '<button id="switchResume" style="margin-top:16px;padding:11px 22px;border:0;border-radius:12px;background:linear-gradient(90deg,#7c5cff,#b18cff);color:#08110a;font-weight:700;cursor:pointer">Continue with new wallet</button></div>';
        document.body.appendChild(ov);
        ov.querySelector('#switchResume').addEventListener('click', () => {
            this._activeAddr = (window.ForgeHub.address) || newAddr;
            ov.remove();
            this.paused = false;
            this.lastTime = performance.now();
            window.ForgeHub && window.ForgeHub.notify('Resumed with ' + (window.ForgeHub.address ? window.ForgeHub.shortAddr(window.ForgeHub.address) : 'new wallet'), 'info');
        });
    }

    resize() {
        const container = this.canvas.parentElement;
        this.canvas.width = container.clientWidth || 800;
        this.canvas.height = container.clientHeight || 500;
        this.tower.x = 60;
        this.tower.y = this.canvas.height - this.tower.height;
        this.player.x = this.tower.x + 40;
        this.player.y = this.tower.y - 30;
    }

    setupInput() {
        this.canvas.addEventListener('mousemove', (e) => {
            const rect = this.canvas.getBoundingClientRect();
            this.mouseX = e.clientX - rect.left;
            this.mouseY = e.clientY - rect.top;
            this.updatePlayerAngle();
        });
        this.canvas.addEventListener('mousedown', (e) => {
            if (e.button === 0) this.shoot();
        });
        // Spacebar for rapid fire
        window.addEventListener('keydown', (e) => {
            if (e.code === 'Space' && this.running && !this.paused && !this.gameOver) {
                this.shoot();
            }
            // Ability keys 1-4
            if (e.key >= '1' && e.key <= '4' && this.running && !this.paused && !this.gameOver) {
                const idx = parseInt(e.key) - 1;
                this.activateAbility(idx);
            }
        });
        this.canvas.addEventListener('touchmove', (e) => {
            e.preventDefault();
            const rect = this.canvas.getBoundingClientRect();
            const t = e.touches[0];
            this.mouseX = t.clientX - rect.left;
            this.mouseY = t.clientY - rect.top;
            this.updatePlayerAngle();
        }, { passive: false });
        this.canvas.addEventListener('touchstart', (e) => {
            e.preventDefault();
            this.shoot();
        });
    }

    updatePlayerAngle() {
        const dx = this.mouseX - this.player.x;
        const dy = this.mouseY - this.player.y;
        this.player.angle = Math.atan2(dy, dx);
    }

    start() {
        this.running = true;
        this.paused = false;
        this.gameOver = false;
        this.stageComplete = false;
        this.stage = 1;
        this.wave = 1;
        this.score = 0;
        this.lives = ARC_CONFIG.gameplay.baseLives;
        this.upgrades = { speed: 0, power: 0, pierce: 0, multi: 0, extra_arrow: 0, energy: 0, life: 0 };
        this.pierceCount = 0;
        this.energy = 0;
        this.maxEnergy = 3;
        this.activeAbility = null;
        this.abilityDuration = 0;
        this.enemies = [];
        this.arrows = [];
        this.enemyProjectiles = [];
        this.particles = [];
        this.pickups = [];
        this.combo = 0;
        this.lastTime = performance.now();
        this.startStage();
        window.ui.updateSpeedButton && window.ui.updateSpeedButton(1);
        this.loop(performance.now());
    }

    restart() {
        if (this.animationId) cancelAnimationFrame(this.animationId);
        this.start();
    }

    nextStage() {
        this.stage++;
        if (this.animationId) cancelAnimationFrame(this.animationId);
        this.running = true;
        this.paused = false;
        this.stageComplete = false;
        this.enemies = [];
        this.arrows = [];
        this.enemyProjectiles = [];
        this.particles = [];
        this.pickups = [];
        this.combo = 0;
        this.lastTime = performance.now();
        this.startStage();
        this.loop(performance.now());
    }

    startStage() {
        this.stageActive = true;
        this.timeRemaining = Math.max(
            ARC_CONFIG.gameplay.minStageTime,
            ARC_CONFIG.gameplay.baseStageTime - (this.stage - 1) * ARC_CONFIG.gameplay.stageTimeDecrease
        );
        this.wave = 1;
        this.waveActive = true;
        this.waveEnemiesRemaining = this.getWaveEnemyCount();
        this.totalEnemiesInStage = this.waveEnemiesRemaining;
        this.enemies = [];
        this.arrows = [];
        this.enemyProjectiles = [];
        this.particles = [];
        this.pickups = [];
        this.enemySpawnTimer = 0;
        this.arrowsInFlight = 0;
        this.enemiesDefeated = 0;
        this.bossWarning = 0;
        // Boss encounter every 5th stage
        if ((this.stage % 5) === 0) { this.spawnBossWave(); }
        // Cinematic stage announce
        this.announceStage('Stage', String(this.stage), this.stage % 5 === 0 ? 'Boss stage — hold the line!' : 'Defend the tower');
    }

    announceStage(kicker, title, sub) {
        const el = document.getElementById('stage-announce');
        if (!el) return;
        document.getElementById('sa-kicker').textContent = kicker;
        document.getElementById('sa-title').textContent = title;
        document.getElementById('sa-sub').textContent = sub || '';
        el.classList.remove('show');
        void el.offsetWidth;   // restart animation
        el.classList.add('show');
    }

    showPaymentOverlay(label) {
        const el = document.getElementById('payment-overlay');
        if (!el) return;
        const sub = document.getElementById('po-sub');
        if (sub && label) sub.textContent = label;
        el.classList.add('show');
    }
    hidePaymentOverlay() {
        const el = document.getElementById('payment-overlay');
        if (el) el.classList.remove('show');
    }

    triggerFx(kind) {
        const ov = document.getElementById('fx-overlay');
        if (!ov) return;
        const f = document.createElement('div');
        f.className = 'fx-flash ' + kind;
        ov.appendChild(f);
        setTimeout(() => f.remove(), 1300);
    }

    getWaveEnemyCount() {
        const base = 5 + this.stage * 2;
        return base + Math.floor(this.wave * 1.3);
    }

    getEnemyType() {
        const cfg = ARC_CONFIG.enemyTypes;
        const idx = Math.min(this.stage - 1, cfg.length - 1);
        const roll = Math.random();
        // Boss stages handled separately (spawnBossWave); spawn supporting mobs only
        if (this.stage % 5 === 0) {
            if (roll < 0.4) return cfg.find(t => t.sprite === 'runner') || cfg[0];
            if (roll < 0.65) return cfg.find(t => t.sprite === 'drone') || cfg[0];
            if (roll < 0.85) return cfg.find(t => t.sprite === 'wraith') || cfg[0];
            return cfg.find(t => t.sprite === 'hornet') || cfg[0];
        }
        // Stage-gated variety: tougher/newer units appear as stage climbs
        if (this.stage >= 8 && roll < 0.12) return cfg.find(t => t.sprite === 'megasb') || cfg.find(t => t.sprite === 'healer') || cfg[0];
        if (this.stage >= 6 && roll < 0.22) return cfg.find(t => t.sprite === 'bomber') || cfg[0];
        if (this.stage >= 5 && roll < 0.30) return cfg.find(t => t.sprite === 'mage') || cfg[0];
        if (this.stage >= 4 && roll < 0.40) return cfg.find(t => t.sprite === 'healer') || cfg[0];
        if (this.stage >= 3 && roll < 0.52) return cfg.find(t => t.sprite === 'hornet') || cfg[0];
        if (this.stage >= 2 && roll < 0.66) return cfg.find(t => t.sprite === 'swarm') || cfg[0];
        if (roll < 0.45 && idx > 0) return cfg[Math.max(0, idx - 1)];
        if (roll < 0.75 && idx > 1) return cfg[Math.max(0, idx - 2)];
        if (roll < 0.9 && idx > 3) return cfg[Math.max(0, idx - 3)];
        return cfg[0];
    }

    spawnEnemy() {
        const type = this.getEnemyType();
        const cfg = ARC_CONFIG.gameplay;
        const stageMultiplier = 1 + (this.stage - 1) * 0.5;
        const isBoss = type.sprite === 'boss' || type.sprite === 'miniboss' || type.sprite === 'megaboss';
        // Vertical lane: ground enemies walk on the ground line, air enemies fly at varied heights
        let y;
        if (type.lane === 'air') {
            const bandTop = this.tower.y - 150;
            const bandBot = this.tower.y - 40;
            y = bandTop + Math.random() * (bandBot - bandTop);
        } else {
            // Ground enemies stand on the ground line, with slight vertical jitter for depth
            y = this.tower.y + this.tower.height - type.size * 0.55 - Math.random() * 8;
        }
        const enemy = {
            x: this.canvas.width + 40 + Math.random() * 60,
            y: y,
            hp: type.hp * stageMultiplier,
            maxHp: type.hp * stageMultiplier,
            speed: type.speed * (cfg.baseEnemySpeed + (this.stage - 1) * cfg.enemySpeedIncrease),
            score: type.score,
            color: type.color,
            size: type.size + this.stage * 0.6,
            name: type.name,
            sprite: type.sprite,
            lane: type.lane || 'ground',
            frozen: 0,
            angle: 0,
            shield: type.sprite === 'shield' ? Math.min(this.stage, 5) : 0,
            slowed: 0,
            bob: Math.random() * Math.PI * 2,
            wobble: type.lane === 'air' ? (0.6 + Math.random() * 0.8) : 0,
            ranged: !!type.ranged,
            fireTimer: type.ranged ? 1200 + Math.random() * 1200 : 0,
            meleeBurst: !!type.meleeBurst,
            heals: !!type.heals,
            healPulse: 0
        };
        this.enemies.push(enemy);
        this.waveEnemiesRemaining--;
        // Boss waves spawn a supporting mini-boss / extra boss for variety
        if (isBoss) {
            this.bossWarning = Math.max(this.bossWarning, 1200);
            this.triggerFx('boss');
        }
        // Swarm units arrive in a tight cluster for a rush feel
        if (type.sprite === 'swarm') {
            const n = 3 + Math.floor(Math.random() * 3);
            for (let s = 0; s < n; s++) {
                const cl = {
                    x: this.canvas.width + 60 + s * 22,
                    y: this.tower.y + this.tower.height - type.size * 0.55 - Math.random() * 8,
                    hp: type.hp * stageMultiplier, maxHp: type.hp * stageMultiplier,
                    speed: type.speed * (cfg.baseEnemySpeed + (this.stage - 1) * cfg.enemySpeedIncrease),
                    score: type.score, color: type.color, size: type.size, name: type.name,
                    sprite: type.sprite, lane: 'ground', frozen: 0, angle: 0, shield: 0, slowed: 0,
                    bob: Math.random() * Math.PI * 2, wobble: 0, ranged: false, fireTimer: 0,
                    meleeBurst: false, heals: false, healPulse: 0
                };
                this.enemies.push(cl);
            }
        }
    }

    // Spawn a boss during a boss wave (called from startStage / wave logic)
    spawnBossWave() {
        const cfg = ARC_CONFIG.enemyTypes;
        const mega = cfg.find(t => t.sprite === 'megaboss');
        const mini = cfg.find(t => t.sprite === 'miniboss');
        const boss = cfg.find(t => t.sprite === 'boss');
        // Stage 10+ => mega boss; stage 5,15,20,25 => mini + boss mix
        if (this.stage >= 10 && mega) {
            this.spawnSpecific(mega);
            if (mini) this.spawnSpecific(mini);
        } else {
            if (boss) this.spawnSpecific(boss);
            if (mini && Math.random() < 0.6) this.spawnSpecific(mini);
        }
        this.bossWarning = 1600;
        this.triggerFx('boss');
    }

    spawnSpecific(type) {
        const cfg = ARC_CONFIG.gameplay;
        const stageMultiplier = 1 + (this.stage - 1) * 0.5;
        const y = type.lane === 'air'
            ? this.tower.y - 100 - Math.random() * 60
            : this.tower.y + this.tower.height - type.size * 0.55;
        this.enemies.push({
            x: this.canvas.width + 80,
            y: y,
            hp: type.hp * stageMultiplier,
            maxHp: type.hp * stageMultiplier,
            speed: type.speed * (cfg.baseEnemySpeed + (this.stage - 1) * cfg.enemySpeedIncrease),
            score: type.score,
            color: type.color,
            size: type.size + this.stage * 0.6,
            name: type.name,
            sprite: type.sprite,
            lane: type.lane || 'ground',
            frozen: 0, angle: 0,
            shield: type.sprite === 'shield' ? Math.min(this.stage, 5) : 0,
            slowed: 0, bob: Math.random() * Math.PI * 2,
            wobble: type.lane === 'air' ? 0.7 : 0
        });
    }

    shoot() {
        if (!this.running || this.paused || this.gameOver) return;
        const now = performance.now();
        const rate = this.activeAbility === 'rapid' ? this.fireRate * 0.4 : this.fireRate;
        if (now - (this._lastShot || 0) < rate) return;
        this._lastShot = now;
        
        this.recoil = 6;
        this.cameraShake = 2;
        
        const count = this.arrowCount;
        const baseAngle = this.player.angle;
        const spread = Math.PI / 24;
        
        for (let i = 0; i < count; i++) {
            let angle = baseAngle;
            if (count > 1) {
                angle = baseAngle + (i - (count - 1) / 2) * spread;
            }
            const dmg = this.damage;
            const arrow = {
                x: this.player.x + Math.cos(angle) * 20,
                y: this.player.y + Math.sin(angle) * 20,
                vx: Math.cos(angle) * ARC_CONFIG.gameplay.baseArrowSpeed,
                vy: Math.sin(angle) * ARC_CONFIG.gameplay.baseArrowSpeed,
                damage: dmg,
                pierce: this.pierceCount,
                hits: 0,
                angle: angle,
                trail: [],
                life: 0,
                isFire: this.activeAbility === 'fire'
            };
            this.arrows.push(arrow);
        }
        this.arrowsInFlight += count;
        this.spawnParticles(this.player.x + Math.cos(baseAngle) * 30, this.player.y + Math.sin(baseAngle) * 30, ARC_CONFIG.particles.spark);
    }

    activateAbility(index) {
        const abilities = [
            { key: 'rapid', cost: 1, duration: 8000 },
            { key: 'fire', cost: 2, duration: 10000 },
            { key: 'shield', cost: 2, duration: 8000 },
            { key: 'slow', cost: 1, duration: 6000 }
        ];
        const ability = abilities[index];
        if (!ability || this.energy < ability.cost) return;
        this.energy -= ability.cost;
        this.activeAbility = ability.key;
        this.abilityDuration = ability.duration;
        const names = { rapid: 'Rapid Fire', fire: 'Fire Storm', shield: 'Tower Shield', slow: 'Time Slow' };
        window.ui.showNotification(names[ability.key] + ' activated!');
        if (ability.key === 'shield') {
            this.lives = Math.min(ARC_CONFIG.gameplay.maxLives, this.lives + 1);
        }
        if (ability.key === 'slow') {
            for (const e of this.enemies) e.slowed = 4000;
        }
        if (ability.key === 'fire') {
            this.cameraShake = 10;
            for (const e of this.enemies) {
                if (Math.abs(e.x - this.canvas.width / 2) < 250) {
                    e.hp -= 15;
                }
            }
            this.spawnParticles(this.canvas.width / 2, this.canvas.height / 2, ARC_CONFIG.particles.fire);
        }
    }

    spawnParticles(x, y, type) {
        const { count, life, speed, color } = type;
        for (let i = 0; i < count; i++) {
            const angle = Math.random() * Math.PI * 2;
            const spd = speed * (0.5 + Math.random() * 0.8);
            this.particles.push({
                x, y,
                vx: Math.cos(angle) * spd,
                vy: Math.sin(angle) * spd,
                life: life * (0.6 + Math.random() * 0.4),
                maxLife: life,
                color,
                size: 2 + Math.random() * 3
            });
        }
    }

    spawnPickup(x, y) {
        if (Math.random() > ARC_CONFIG.gameplay.bonusDropChance) return;
        const type = Math.random() < 0.75 ? 'coin' : (Math.random() < 0.5 ? 'arrow' : 'energy');
        this.pickups.push({ x, y, type, vy: -1.2, life: 900 });
    }

    checkCollisions() {
        const arrowsToRemove = [];
        const enemiesToRemove = [];
        const hitFlags = new Set();
        
        for (let i = 0; i < this.arrows.length; i++) {
            const a = this.arrows[i];
            let arrowRemoved = false;
            
            for (let j = 0; j < this.enemies.length; j++) {
                if (enemiesToRemove.includes(j) || hitFlags.has(j)) continue;
                const e = this.enemies[j];
                const dx = a.x - e.x;
                const dy = a.y - e.y;
                const dist = Math.sqrt(dx * dx + dy * dy);
                if (dist < e.size + 6) {
                    const dmg = a.damage;
                    let blockedDmg = 0;
                    if (e.shield > 0 && a.angle > Math.PI * 1.2 && a.angle < Math.PI * 1.8) {
                        blockedDmg = Math.floor(dmg * (e.shield / (e.shield + 1)));
                        e.shield--;
                        this.spawnParticles(e.x + 10, e.y - 5, ARC_CONFIG.particles.spark);
                    }
                    e.hp -= (dmg - blockedDmg);
                    a.hits++;
                    
                    if (!arrowRemoved) {
                        this.spawnParticles(a.x, a.y, ARC_CONFIG.particles.blood);
                        // Knockback
                        const kx = (a.x - e.x) / (dist || 1);
                        const ky = (a.y - e.y) / (dist || 1);
                        e.x += kx * 4;
                        e.y += ky * 2;
                    }
                    
                    if (a.pierce > 0 && a.hits > a.pierce) {
                        arrowRemoved = true;
                    }
                    
                    if (e.hp <= 0) {
                        enemiesToRemove.push(j);
                        this.onEnemyKilled(e);
                    }
                    
                    if (arrowRemoved) break;
                    hitFlags.add(j);
                }
            }
            
            if (arrowRemoved) arrowsToRemove.push(i);
        }

        this.arrows = this.arrows.filter((_, i) => !arrowsToRemove.includes(i));
        this.enemies = this.enemies.filter((e, i) => !enemiesToRemove.includes(i));

        for (const e of this.enemies) {
            if (e.x < this.tower.x + e.size) {
                if (this.activeAbility === 'shield') {
                    e.x = this.canvas.width + 50;
                    this.spawnParticles(this.tower.x + 20, this.tower.y + 40, ARC_CONFIG.particles.spark);
                    this.lives = Math.min(ARC_CONFIG.gameplay.maxLives, this.lives - 0);
                } else {
                    const dmg = e.meleeBurst ? 2 : 1;
                    this.lives -= dmg;
                    e.x = this.canvas.width + 50;
                    if (e.meleeBurst) {
                        this.cameraShake = 12;
                        this.spawnParticles(this.tower.x, this.tower.y + this.tower.height / 2, ARC_CONFIG.particles.fire);
                    } else {
                        this.spawnParticles(this.tower.x, this.tower.y + this.tower.height / 2, ARC_CONFIG.particles.blood);
                    }
                    this.cameraShake = Math.max(this.cameraShake, 8);
                    this.combo = 0;
                    this.triggerFx('dmg');
                    if (this.lives <= 0) { this.gameOver = true; if (window.ui && window.ui.showGameOver) window.ui.showGameOver(this.snapshot()); }
                }
            }
        }
    }

    onEnemyKilled(enemy) {
        this.score += enemy.score + Math.floor(this.combo * 2);
        this.enemiesDefeated++;
        this.combo++;
        this.comboTimer = 2000;
        this.spawnParticles(enemy.x, enemy.y, ARC_CONFIG.particles.blood);
        if (enemy.sprite === 'boss' || enemy.sprite === 'miniboss' || enemy.sprite === 'megaboss') {
            this.spawnParticles(enemy.x, enemy.y, ARC_CONFIG.particles.fire);
            this.cameraShake = 8;
        }
        
        // Split enemies on death
        if (enemy.sprite === 'split' && this.stage < 10) {
            for (let s = 0; s < 2; s++) {
                const baby = {
                    x: enemy.x + (s === 0 ? -15 : 15),
                    y: enemy.y,
                    hp: 1,
                    maxHp: 1,
                    speed: enemy.speed * 1.4,
                    score: 5,
                    color: '#555',
                    size: 10,
                    name: 'Baby',
                    sprite: 'scrap',
                    frozen: 0,
                    angle: 0,
                    shield: 0,
                    slowed: 0
                };
                this.enemies.push(baby);
            }
        }
        
        this.spawnPickup(enemy.x, enemy.y);
    }

    updatePickups(dt) {
        for (const p of this.pickups) {
            p.y += p.vy * (dt / 16);
            p.vy += 0.05;
            
            const dx = p.x - this.player.x;
            const dy = p.y - this.player.y;
            if (Math.sqrt(dx * dx + dy * dy) < 40) {
                if (p.type === 'coin') {
                    this.score += 5;
                    this.spawnParticles(p.x, p.y, ARC_CONFIG.particles.coin);
                } else if (p.type === 'arrow') {
                    this.arrowsInFlight = Math.max(0, this.arrowsInFlight - 1);
                    this.spawnParticles(p.x, p.y, ARC_CONFIG.particles.spark);
                } else if (p.type === 'energy') {
                    this.energy = Math.min(this.maxEnergy, this.energy + 1);
                    this.spawnParticles(p.x, p.y, ARC_CONFIG.particles.coin);
                    window.ui && window.ui.showNotification('Energy Orbe +1');
                }
                p.life = 0;
            }
        }
        this.pickups = this.pickups.filter(p => p.life > 0);
    }

    update(dt) {
        if (this.paused || this.gameOver || this.stageComplete) return;
        
        const cfg = ARC_CONFIG.gameplay;
        const effectiveDt = dt * this.speed;

        this.timeRemaining -= effectiveDt / 1000;
        if (this.timeRemaining <= 0) {
            this.timeRemaining = 0;
            this.endStage();
            return;
        }

        this.comboTimer -= effectiveDt;
        if (this.comboTimer <= 0) this.combo = 0;

        this.cameraShake *= 0.9;
        if (this.cameraShake < 0.1) this.cameraShake = 0;
        this.recoil *= 0.85;

        if (this.waveActive || this.waveEnemiesRemaining > 0) {
            this.enemySpawnTimer -= effectiveDt;
            const spawnInterval = Math.max(
                ARC_CONFIG.gameplay.minSpawnInterval,
                cfg.baseEnemySpawnInterval - (this.stage - 1) * ARC_CONFIG.gameplay.spawnIntervalDecrease
            );
            if (this.enemySpawnTimer <= 0 && this.waveEnemiesRemaining > 0) {
                this.spawnEnemy();
                this.enemySpawnTimer = spawnInterval * (0.7 + Math.random() * 0.5);
            }
        }

        for (const e of this.enemies) {
            if (e.frozen > 0) e.frozen -= effectiveDt;
            if (e.slowed > 0) e.slowed -= effectiveDt;
            const effSpeed = (e.slowed > 0 ? e.speed * 0.4 : e.speed) * (e.frozen > 0 ? 0.3 : 1);
            e.x -= effSpeed * (effectiveDt / 16);
            // Air enemies bob/float at their altitude; ground enemies have a subtle walk wobble
            if (e.lane === 'air') {
                e.bob += 0.05;
                e.y += Math.sin(e.bob) * (e.wobble || 0.7) * (effectiveDt / 16);
            } else {
                e.angle = Math.sin(performance.now() / 400 + e.x) * 0.1;
            }
            // Ranged enemies (Arcanist) fire projectiles at the tower
            if (e.ranged) {
                e.fireTimer -= effectiveDt;
                if (e.fireTimer <= 0 && e.x < this.canvas.width - 20) {
                    e.fireTimer = 1600 + Math.random() * 900;
                    const tx = this.player.x, ty = this.player.y;
                    const ang = Math.atan2(ty - e.y, tx - e.x);
                    const ps = 4.5;
                    this.enemyProjectiles.push({ x: e.x, y: e.y, vx: Math.cos(ang) * ps, vy: Math.sin(ang) * ps, life: 240, color: e.color });
                    this.spawnParticles(e.x, e.y, ARC_CONFIG.particles.spark);
                }
            }
            // Healer (Mystic) radiates a heal pulse to nearby enemies
            if (e.heals) {
                e.healPulse += effectiveDt;
                if (e.healPulse > 500) {
                    e.healPulse = 0;
                    for (const o of this.enemies) {
                        if (o === e) continue;
                        const dx = o.x - e.x, dy = o.y - e.y;
                        if (dx * dx + dy * dy < 140 * 140 && o.hp < o.maxHp) {
                            o.hp = Math.min(o.maxHp, o.hp + Math.max(1, o.maxHp * 0.04));
                        }
                    }
                    this.spawnParticles(e.x, e.y - e.size, { count: 2, life: 400, speed: 1, color: '#2ecc71' });
                }
            }
        }

        // Enemy projectiles fly toward the tower; on hit, deal 1 life and an fx
        for (let i = this.enemyProjectiles.length - 1; i >= 0; i--) {
            const p = this.enemyProjectiles[i];
            p.x += p.vx * (effectiveDt / 16);
            p.y += p.vy * (effectiveDt / 16);
            p.life--;
            const dx = p.x - this.player.x, dy = p.y - this.player.y;
            if (dx * dx + dy * dy < 22 * 22) {
                this.enemyProjectiles.splice(i, 1);
                if (this.activeAbility === 'shield') {
                    this.spawnParticles(this.player.x, this.player.y, ARC_CONFIG.particles.spark);
                } else {
                    this.lives = Math.max(0, this.lives - 1);
                    this.cameraShake = 8;
                    this.combo = 0;
                    this.triggerFx('dmg');
                    this.spawnParticles(this.player.x, this.player.y, ARC_CONFIG.particles.blood);
                    if (this.lives <= 0) { this.gameOver = true; if (window.ui) window.ui.showGameOver && window.ui.showGameOver(this.snapshot()); }
                }
                continue;
            }
            if (p.life <= 0 || p.x < -40 || p.x > this.canvas.width + 40 || p.y < -40 || p.y > this.canvas.height + 40) {
                this.enemyProjectiles.splice(i, 1);
            }
        }

        for (const a of this.arrows) {
            a.x += a.vx * (effectiveDt / 16);
            a.y += a.vy * (effectiveDt / 16);
            a.life++;
            a.trail.push({ x: a.x, y: a.y });
            if (a.trail.length > 8) a.trail.shift();
            a.vy += 0.06 * (effectiveDt / 16);
        }
        this.arrowsInFlight = this.arrows.length;
        this.arrows = this.arrows.filter(a => a.x > -50 && a.x < this.canvas.width + 50 && a.y > -50 && a.y < this.canvas.height + 50);

        for (const p of this.particles) {
            p.x += p.vx * (effectiveDt / 16);
            p.y += p.vy * (effectiveDt / 16);
            p.vy += 0.03 * (effectiveDt / 16);
            p.life -= effectiveDt;
        }
        this.particles = this.particles.filter(p => p.life > 0);

        this.updatePickups(effectiveDt);

        if (this.abilityDuration > 0) {
            this.abilityDuration -= effectiveDt;
            if (this.abilityDuration <= 0) {
                const dur = this.abilityDuration;
                window.ui.showNotification(this.activeAbility + ' ended');
                this.activeAbility = null;
                this.abilityDuration = 0;
            }
        }

        if (this.wave % 5 === 0 && this.bossWarning > 0) {
            this.bossWarning -= effectiveDt;
        }

        this.checkCollisions();

        if (this.waveEnemiesRemaining <= 0 && this.enemies.length === 0 && this.waveActive) {
            this.waveActive = false;
            if (this.wave % 5 === 0) {
                this.score += this.stage * 100;
                window.ui.showNotification('Boss Wave Complete! + Stage Bonus!');
            }
            if (this.wave >= 3 + this.stage) {
                this.endStage();
            } else {
                setTimeout(() => {
                    if (this.running && !this.gameOver) {
                        this.wave++;
                        this.waveActive = true;
                        this.waveEnemiesRemaining = this.getWaveEnemyCount();
                        this.enemySpawnTimer = 1200;
                        this.totalEnemiesInStage += this.waveEnemiesRemaining;
                        this.announceStage('Wave', String(this.wave), 'Incoming!');
                    }
                }, 2000 / this.speed);
                this.waveActive = false;
                this.waveEnemiesRemaining = 0;
            }
        }

        if (this.lives <= 0 && !this.gameOver) {
            this.gameOver = true;
            setTimeout(() => {
                window.ui.showGameOver({ score: this.score, stage: this.stage, enemiesDefeated: this.enemiesDefeated });
            }, 800);
        }

        window.ui.updateHUD({
            stage: this.stage,
            wave: this.waveActive ? this.wave : this.wave + ' (cleared)',
            score: this.score,
            lives: this.lives,
            timeRemaining: this.timeRemaining,
            stageTime: Math.max(ARC_CONFIG.gameplay.minStageTime, ARC_CONFIG.gameplay.baseStageTime - (this.stage - 1) * ARC_CONFIG.gameplay.stageTimeDecrease),
            energy: this.energy,
            maxEnergy: this.maxEnergy,
            ability: this.activeAbility,
            abilityTime: this.abilityDuration
        });
    }

    endStage() {
        if (this.stageComplete) return;
        this.stageComplete = true;
        const timeBonus = Math.floor(this.timeRemaining * ARC_CONFIG.gameplay.timeBonusMultiplier);
        this.score += timeBonus;
        const timeLabel = this.timeRemaining > 0 ? ' ⏱️ Time Bonus: +' + timeBonus : '';
        window.ui.showNotification('Stage ' + this.stage + ' Complete!' + timeLabel, 3000);
        setTimeout(() => {
            window.ui.showStageComplete({
                score: this.score,
                enemiesDefeated: this.enemiesDefeated,
                timeBonus: timeBonus,
                stage: this.stage
            });
        }, 1200);
    }

    setSpeed(s) {
        this.speed = s;
    }

    async purchaseUpgrade(type) {
        if (!ForgeHub.address) {
            try { await ForgeHub.connectWallet(); } catch (e) { window.ui.showNotification('Connect a wallet first.'); return false; }
        }
        // Playforge membership is required to play/pay on the platform.
        const member = await ForgeHub.isRegistered();
        if (!member) { window.ui.showNotification('Not a Playforge member yet (1 USDC).'); return false; }

        const cfg = ARC_CONFIG.upgrades;
        const upgrade = cfg[type];
        if (!upgrade) return false;

        const currentLevel = this.upgrades[type] || 0;
        if (currentLevel >= upgrade.maxLevel) {
            window.ui.showNotification('Max level reached!');
            return false;
        }

        const cost = upgrade.cost * (currentLevel + 1);

        if (this._purchaseLocked) {
            window.ui.showNotification('Wait for the previous transaction to finish.');
            return false;
        }

        this._purchaseLocked = true;
        const prevPaused = this.paused;
        this.paused = true;   // freeze gameplay while the wallet confirms the tx
        this.showPaymentOverlay('Approve ' + cost + ' USDC in your wallet to continue.');
        try {
            // Playforge unified transaction flow: opens wallet, waits for confirmation,
            // then applies the upgrade effect (no fake/immediate upgrade).
            const ok = await ForgeHub.txFlow({
                gameId: 'tower-archer', itemId: 'upgrade-' + type, amountUSDC: String(cost), label: 'Upgrade ' + type + ' — ' + cost + ' USDC',
                onConfirmed: () => {
                    this.upgrades[type] = currentLevel + 1;
                    switch (upgrade.effect) {
                        case 'fireRate': this.fireRate += upgrade.value; break;
                        case 'damage': this.damage += upgrade.value; break;
                        case 'pierce': this.pierceCount = Math.min(5, this.pierceCount + upgrade.value); break;
                        case 'arrowCount': this.arrowCount += upgrade.value; break;
                        case 'lives': this.lives = Math.min(ARC_CONFIG.gameplay.maxLives, this.lives + upgrade.value); break;
                        case 'energy': this.maxEnergy += upgrade.value; this.energy = Math.min(this.energy + 1, this.maxEnergy); break;
                    }
                    this.updateUpgradeButtons();
                    window.ui.showNotification('Purchased!');
                }
            });
            return ok;
        } catch (err) {
            const msg = (err && err.message) ? err.message : 'Transaction failed';
            if (String(msg).includes('4001') || String(msg).toLowerCase().includes('user rejected')) {
                window.ui.showNotification('Transaction rejected');
            } else {
                window.ui.showNotification('Error: ' + msg.slice(0, 80));
            }
            return false;
        } finally {
            this._purchaseLocked = false;
            this.hidePaymentOverlay();
            if (!prevPaused) this.paused = false;   // resume only if we paused it for the tx
        }
    }

    // Playforge: Boss Rush Ticket — 0.1 USDC, spawns a boss wave for bonus score.
    async purchaseBossRush() {
        if (this._purchaseLocked) { window.ui.showNotification('Wait for the previous transaction to finish.'); return; }
        if (typeof ForgeHub === 'undefined') { window.ui.showNotification('Wallet not loaded.'); return; }
        this._purchaseLocked = true;
        const prevPaused = this.paused;
        this.paused = true;
        this.showPaymentOverlay('Approve 0.1 USDC in your wallet to continue.');
        try {
            const ok = await ForgeHub.txFlow({
                gameId: 'tower-archer', itemId: 'boss-rush', amountUSDC: '0.1', label: 'Boss Rush — 0.1 USDC',
                onConfirmed: () => {
                    const boss = {
                        x: this.canvas.width + 60, y: this.canvas.height / 2 - 20,
                        hp: 60 * (1 + (this.stage - 1) * 0.5), maxHp: 60 * (1 + (this.stage - 1) * 0.5),
                        speed: 0.6, score: 500, color: '#ff6b6b', size: 46, name: 'Boss',
                        sprite: 'boss', frozen: 0, angle: 0, shield: 0, slowed: 0
                    };
                    this.enemies.push(boss);
                    this.bossWarning = 1600;
                    this.triggerFx('boss');
                    window.ui.showNotification('👑 Boss Rush! A mighty boss appeared (+500 pts)');
                }
            });
            return ok;
        } finally {
            this._purchaseLocked = false;
            this.hidePaymentOverlay();
            if (!prevPaused) this.paused = false;
        }
    }

    // Playforge: Rain of Arrows — 0.2 USDC, clears the screen with a hail of arrows (big score).
    async purchaseRainOfArrows() {
        if (this._purchaseLocked) { window.ui.showNotification('Wait for the previous transaction to finish.'); return; }
        if (typeof ForgeHub === 'undefined') { window.ui.showNotification('Wallet not loaded.'); return; }
        this._purchaseLocked = true;
        const prevPaused = this.paused;
        this.paused = true;
        this.showPaymentOverlay('Approve 0.2 USDC in your wallet to continue.');
        try {
            const ok = await ForgeHub.txFlow({
                gameId: 'tower-archer', itemId: 'rain-of-arrows', amountUSDC: '0.2', label: 'Rain of Arrows — 0.2 USDC',
                onConfirmed: () => {
                    let killed = 0;
                    for (const e of this.enemies) {
                        if (e.sprite === 'boss') continue;
                        killed++;
                        this.score += (e.score || 10);
                        if (typeof this.spawnParticles === 'function') this.spawnParticles(e.x, e.y, 8);
                    }
                    this.enemies = this.enemies.filter(e => e.sprite === 'boss');
                    window.ui.showNotification('🏹 Rain of Arrows! ' + killed + ' enemies cleared (+' + (killed * 10) + ' pts)');
                }
            });
            return ok;
        } finally {
            this._purchaseLocked = false;
            this.hidePaymentOverlay();
            if (!prevPaused) this.paused = false;
        }
    }

    updateUpgradeButtons() {
        const types = ['speed', 'power', 'pierce', 'multi', 'extra_arrow', 'energy', 'life'];
        types.forEach(type => {
            const suffix = type === 'extra_arrow' ? 'extra-arrow' : type;
            const btn = document.getElementById('upgrade-' + suffix + '-btn');
            if (!btn) return;
            const cfg = ARC_CONFIG.upgrades[type];
            const level = this.upgrades[type] || 0;
            const cost = cfg.cost * (level + 1);
            btn.querySelector('.upgrade-cost').textContent = (level >= cfg.maxLevel ? 'MAX' : cost + ' USDC');
            if (level >= cfg.maxLevel) btn.disabled = true;
        });
    }

    destroy() {
        this.running = false;
        this.paused = false;
        this.activeAbility = null;
        this.abilityDuration = 0;
        if (this.animationId) cancelAnimationFrame(this.animationId);
    }

    loop(timestamp) {
        if (!this.running) return;
        const dt = Math.min(timestamp - this.lastTime, 100);
        this.lastTime = timestamp;
        this.update(dt);
        this.draw();
        this.animationId = requestAnimationFrame((t) => this.loop(t));
    }

    draw() {
        const ctx = this.ctx;
        const w = this.canvas.width;
        const h = this.canvas.height;

        ctx.clearRect(0, 0, w, h);
        this.drawBackground(ctx, w, h);

        let shakeX = 0, shakeY = 0;
        if (this.cameraShake > 0.5) {
            shakeX = (Math.random() - 0.5) * this.cameraShake * 2;
            shakeY = (Math.random() - 0.5) * this.cameraShake * 2;
        }
        ctx.save();
        ctx.translate(shakeX, shakeY);

        this.drawTower(ctx);
        this.drawPlayer(ctx);
        for (const e of this.enemies) this.drawEnemy(ctx, e);
        for (const a of this.arrows) this.drawArrow(ctx, a);
        for (const p of this.enemyProjectiles) this.drawEnemyProjectile(ctx, p);
        for (const p of this.pickups) this.drawPickup(ctx, p);
        for (const p of this.particles) this.drawParticle(ctx, p);

        ctx.restore();

        // Combo (uses DOM popup for impact)
        if (this.combo > 1 && this._lastComboShown !== this.combo) {
            this._lastComboShown = this.combo;
            const pop = document.getElementById('combo-pop');
            if (pop) { pop.textContent = this.combo + 'x COMBO'; pop.classList.remove('show'); void pop.offsetWidth; pop.classList.add('show'); }
        }

        // Boss wave banner
        if (this.wave % 5 === 0 && this.waveActive && this.bossWarning > 0) {
            ctx.save();
            const pulse = 0.5 + 0.5 * Math.abs(Math.sin(performance.now() / 200));
            ctx.globalAlpha = pulse;
            ctx.fillStyle = '#ff4d4d';
            ctx.font = '700 26px "Press Start 2P", monospace';
            ctx.textAlign = 'center';
            ctx.fillText('⚡ BOSS WAVE ⚡', w / 2, h / 2 - 10);
            ctx.font = '600 15px Inter';
            ctx.fillStyle = '#fff';
            ctx.fillText('Survive the boss!', w / 2, h / 2 + 24);
            ctx.restore();
        }

        // Active ability badge
        if (this.activeAbility) {
            const map = { rapid: ['⚡', '#f5a623'], fire: ['🔥', '#ff6b35'], shield: ['🛡', '#4a9eff'], slow: ['❄', '#22d3ee'] };
            const [ic, col] = map[this.activeAbility] || ['⚡', '#f5a623'];
            ctx.save();
            ctx.fillStyle = col;
            ctx.shadowColor = col; ctx.shadowBlur = 14;
            ctx.font = '700 16px Inter';
            ctx.textAlign = 'left';
            const secs = Math.ceil(this.abilityDuration / 1000);
            ctx.fillText(ic + ' ' + this.activeAbility.toUpperCase() + ' ' + secs + 's', 14, 30);
            ctx.restore();
        }

        // Energy bar (bottom-left, themed)
        const ew = 120, eh = 8, ex = 14, ey = h - 26;
        ctx.fillStyle = 'rgba(10,17,32,0.8)';
        ctx.fillRect(ex - 2, ey - 2, ew + 4, eh + 4);
        ctx.fillStyle = '#0a1120';
        ctx.fillRect(ex, ey, ew, eh);
        const ePct = this.energy / this.maxEnergy;
        const eg = ctx.createLinearGradient(ex, 0, ex + ew, 0);
        eg.addColorStop(0, '#6ad7ff'); eg.addColorStop(1, '#7c5cff');
        ctx.fillStyle = eg;
        ctx.fillRect(ex, ey, ew * ePct, eh);
        ctx.fillStyle = '#8294ad';
        ctx.font = '600 10px Inter';
        ctx.textAlign = 'center';
        ctx.fillText('ENERGY (1-4)  ' + this.energy + '/' + this.maxEnergy, ex + ew / 2, ey - 6);
    }

    drawBackground(ctx, w, h) {
        const t = performance.now();
        // Deep space gradient
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#0c1322');
        g.addColorStop(0.55, '#0a0f1c');
        g.addColorStop(1, '#060912');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);

        // Nebula glow
        const ng = ctx.createRadialGradient(w * 0.75, h * 0.25, 0, w * 0.75, h * 0.25, Math.max(w, h) * 0.6);
        ng.addColorStop(0, 'rgba(124,92,255,0.12)');
        ng.addColorStop(0.5, 'rgba(106,215,255,0.05)');
        ng.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = ng;
        ctx.fillRect(0, 0, w, h);

        // Stars (parallax twinkle)
        ctx.fillStyle = '#fff';
        for (let i = 0; i < 60; i++) {
            const sx = (i * 137.5 + 7) % w;
            const sy = (i * 61.3 + 13) % (h * 0.62);
            const tw = 0.25 + 0.75 * Math.abs(Math.sin(t / 700 + i * 1.7));
            ctx.globalAlpha = tw * 0.8;
            ctx.beginPath(); ctx.arc(sx, sy, i % 7 === 0 ? 1.6 : 0.9, 0, Math.PI * 2); ctx.fill();
        }
        ctx.globalAlpha = 1;

        const groundY = this.tower.y + this.tower.height - 2;

        // Far mountains (parallax silhouette)
        ctx.fillStyle = '#0d1526';
        ctx.beginPath();
        ctx.moveTo(0, groundY);
        for (let x = 0; x <= w; x += 40) {
            const peak = groundY - 60 - 40 * Math.abs(Math.sin(x * 0.012 + 1.3));
            ctx.lineTo(x, peak);
        }
        ctx.lineTo(w, groundY); ctx.closePath(); ctx.fill();

        // Mid ruined city skyline (parallax, darker)
        ctx.fillStyle = '#0a1120';
        for (let x = -20; x < w; x += 54) {
            const bh = 40 + 30 * Math.abs(Math.sin(x * 0.03 + 0.7));
            ctx.fillRect(x, groundY - bh, 34, bh);
            // window lights
            ctx.fillStyle = 'rgba(245,158,11,0.18)';
            for (let wy = groundY - bh + 6; wy < groundY - 6; wy += 10) {
                if ((x + wy) % 17 === 0) ctx.fillRect(x + 6, wy, 4, 4);
            }
            ctx.fillStyle = '#0a1120';
        }

        // Ground
        const gg = ctx.createLinearGradient(0, groundY, 0, h);
        gg.addColorStop(0, '#0e1626');
        gg.addColorStop(1, '#05080f');
        ctx.fillStyle = gg;
        ctx.fillRect(0, groundY, w, h - groundY);

        // Ground perspective grid (subtle)
        ctx.strokeStyle = 'rgba(106,215,255,0.10)';
        ctx.lineWidth = 1;
        for (let gx = 0; gx <= w; gx += 48) {
            ctx.beginPath(); ctx.moveTo(gx, groundY); ctx.lineTo(gx + (gx - w/2) * 0.25, h); ctx.stroke();
        }
        ctx.beginPath(); ctx.moveTo(0, groundY); ctx.lineTo(w, groundY); ctx.stroke();
        ctx.strokeStyle = 'rgba(106,215,255,0.4)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(0, groundY); ctx.lineTo(w, groundY); ctx.stroke();
    }

    drawTower(ctx) {
        const t = this.tower;
        const now = performance.now();
        // Base shadow
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        ctx.fillRect(t.x - 14, t.y + t.height - 4, t.width + 28, 8);

        // Body gradient (obsidian + neon edge)
        const bg = ctx.createLinearGradient(t.x, 0, t.x + t.width, 0);
        bg.addColorStop(0, '#1a2233');
        bg.addColorStop(0.5, '#27364f');
        bg.addColorStop(1, '#141c2b');
        ctx.fillStyle = bg;
        ctx.fillRect(t.x, t.y, t.width, t.height);

        // Neon outline
        ctx.strokeStyle = 'rgba(106,215,255,0.5)';
        ctx.lineWidth = 2;
        ctx.strokeRect(t.x + 0.5, t.y + 0.5, t.width - 1, t.height - 1);

        // Brick lines
        ctx.strokeStyle = 'rgba(0,0,0,0.35)';
        ctx.lineWidth = 1;
        for (let row = 0; row < 9; row++) {
            const y = t.y + row * (t.height / 9);
            ctx.beginPath(); ctx.moveTo(t.x, y); ctx.lineTo(t.x + t.width, y); ctx.stroke();
            const off = (row % 2) * 22;
            for (let col = 0; col < 5; col++) {
                const x = t.x + off + col * 44;
                if (x > t.x + 8 && x < t.x + t.width - 8) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + t.height / 9); ctx.stroke(); }
            }
        }

        // Crenellations
        ctx.fillStyle = '#2a3852';
        for (let i = 0; i < 5; i++) ctx.fillRect(t.x + i * 26, t.y - 12, 18, 12);

        // Flag with glow
        const flagY = t.y - 30;
        ctx.strokeStyle = '#aeb9c9'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(t.x + 12, t.y); ctx.lineTo(t.x + 12, flagY); ctx.stroke();
        const wave = Math.sin(now / 300) * 3;
        ctx.fillStyle = '#f5a623';
        ctx.shadowColor = '#f5a623'; ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.moveTo(t.x + 12, flagY);
        ctx.quadraticCurveTo(t.x + 28, flagY + 4 + wave, t.x + 42, flagY + 8);
        ctx.lineTo(t.x + 42, flagY + 18);
        ctx.quadraticCurveTo(t.x + 28, flagY + 14 + wave, t.x + 12, flagY + 12);
        ctx.closePath(); ctx.fill();
        ctx.shadowBlur = 0;

        // Low-life warning flicker
        if (this.lives <= 2) {
            ctx.strokeStyle = 'rgba(255,77,77,' + (0.4 + 0.4 * Math.abs(Math.sin(now / 250))) + ')';
            ctx.lineWidth = 3;
            ctx.strokeRect(t.x - 4, t.y - 16, t.width + 8, t.height + 20);
        }

        // Shield dome
        if (this.activeAbility === 'shield') {
            ctx.strokeStyle = 'rgba(74,158,255,0.7)';
            ctx.lineWidth = 3; ctx.shadowColor = '#4a9eff'; ctx.shadowBlur = 14;
            ctx.beginPath(); ctx.arc(this.player.x, this.player.y + 6, 34, Math.PI, 0); ctx.stroke();
            ctx.shadowBlur = 0;
        }
    }

    drawPlayer(ctx) {
        const p = this.player;
        const now = performance.now();

        // Shadow
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.beginPath();
        ctx.ellipse(p.x, this.tower.y + this.tower.height - 6, 18, 4, 0, 0, Math.PI * 2);
        ctx.fill();

        // Shield glow
        if (this.activeAbility === 'shield') {
            ctx.save();
            ctx.shadowColor = '#4a9eff'; ctx.shadowBlur = 16;
        }

        // Body (armored archer)
        const bodyGrad = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, 16);
        bodyGrad.addColorStop(0, '#2a3a55');
        bodyGrad.addColorStop(1, '#141d2e');
        ctx.fillStyle = bodyGrad;
        ctx.beginPath(); ctx.arc(p.x, p.y, 13, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#f5a623'; ctx.lineWidth = 2; ctx.stroke();
        if (this.activeAbility === 'shield') ctx.shadowBlur = 0;

        // Head
        ctx.fillStyle = '#f4c29a';
        ctx.beginPath(); ctx.arc(p.x, p.y - 11, 8, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#2a2018'; ctx.lineWidth = 1; ctx.stroke();

        // Eyes look toward target
        const eyeOffX = Math.cos(p.angle) * 2;
        const eyeOffY = Math.sin(p.angle) * 2;
        ctx.fillStyle = '#10131a';
        ctx.beginPath();
        ctx.arc(p.x - 3 + eyeOffX, p.y - 11 + eyeOffY, 1.5, 0, Math.PI * 2);
        ctx.arc(p.x + 3 + eyeOffX, p.y - 11 + eyeOffY, 1.5, 0, Math.PI * 2);
        ctx.fill();

        // Bow + arrow aim
        const recoilX = -Math.cos(p.angle) * this.recoil;
        const recoilY = -Math.sin(p.angle) * this.recoil;
        const baseX = p.x + recoilX;
        const baseY = p.y - 4 + recoilY;
        const bowLen = 30 + (this.recoil > 2 ? -this.recoil : 0);
        const perpX = -Math.sin(p.angle) * 13;
        const perpY = Math.cos(p.angle) * 13;
        const tipX = baseX + Math.cos(p.angle) * bowLen;
        const tipY = baseY + Math.sin(p.angle) * bowLen;

        // Bow limb
        ctx.strokeStyle = this.activeAbility === 'fire' ? '#ff6b35' : '#d4a373';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(baseX + perpX, baseY + perpY);
        ctx.quadraticCurveTo(tipX, tipY, baseX - perpX, baseY - perpY);
        ctx.stroke();

        // Bowstring + nocked arrow
        ctx.strokeStyle = this.activeAbility === 'fire' ? 'rgba(255,107,53,0.9)' : 'rgba(255,255,255,0.7)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(baseX + perpX, baseY + perpY);
        ctx.lineTo(baseX + Math.cos(p.angle) * 6, baseY + Math.sin(p.angle) * 6);
        ctx.lineTo(baseX - perpX, baseY - perpY);
        ctx.stroke();

        // Charge glow when rapid/fire
        if (this.activeAbility === 'fire' && this.activeAbility) {
            ctx.fillStyle = 'rgba(255,107,53,' + (0.3 + 0.3 * Math.abs(Math.sin(now / 120))) + ')';
            ctx.beginPath(); ctx.arc(tipX, tipY, 5, 0, Math.PI * 2); ctx.fill();
        }
    }

    drawArrow(ctx, a) {
        // Glowing trail
        if (a.trail.length > 1) {
            ctx.strokeStyle = a.isFire ? 'rgba(255,107,53,0.55)' : 'rgba(106,215,255,0.4)';
            ctx.lineWidth = a.isFire ? 2.5 : 1.8;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(a.trail[0].x, a.trail[0].y);
            for (let i = 1; i < a.trail.length; i++) ctx.lineTo(a.trail[i].x, a.trail[i].y);
            ctx.stroke();
        }

        const headX = a.x + Math.cos(a.angle) * 9;
        const headY = a.y + Math.sin(a.angle) * 9;
        const tailX = a.x - Math.cos(a.angle) * 7;
        const tailY = a.y - Math.sin(a.angle) * 7;

        // Glow
        ctx.save();
        ctx.shadowColor = a.isFire ? '#ff6b35' : '#6ad7ff';
        ctx.shadowBlur = a.isFire ? 12 : 8;
        ctx.strokeStyle = a.isFire ? '#ffcc02' : '#e8f4ff';
        ctx.lineWidth = a.isFire ? 3.2 : 2.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(headX, headY);
        ctx.stroke();
        ctx.restore();

        // Arrowhead
        ctx.fillStyle = a.isFire ? '#ff6b35' : '#bfe9ff';
        ctx.beginPath();
        ctx.moveTo(headX, headY);
        ctx.lineTo(headX - Math.cos(a.angle - 0.35) * 7, headY - Math.sin(a.angle - 0.35) * 7);
        ctx.lineTo(headX - Math.cos(a.angle + 0.35) * 7, headY - Math.sin(a.angle + 0.35) * 7);
        ctx.closePath();
        ctx.fill();
    }

    drawEnemy(ctx, e) {
        const t = performance.now();
        ctx.save();
        ctx.translate(e.x, e.y);
        ctx.rotate(e.angle || 0);

        // Shadow
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.beginPath(); ctx.ellipse(0, e.size * 0.85, e.size * 0.7, 4, 0, 0, Math.PI * 2); ctx.fill();

        // Slowed aura
        if (e.slowed > 0) {
            ctx.save();
            ctx.globalAlpha = 0.5; ctx.fillStyle = '#22d3ee';
            ctx.beginPath(); ctx.arc(0, 0, e.size + 5, 0, Math.PI * 2); ctx.fill();
            ctx.restore();
        }

        ctx.fillStyle = e.color;
        ctx.strokeStyle = 'rgba(0,0,0,0.55)';
        ctx.lineWidth = 1.5;
        ctx.shadowColor = e.color; ctx.shadowBlur = 8;

        const r = e.size / 2;
        switch (e.sprite) {
            case 'scrap':
                ctx.fillRect(-r, -r, e.size, e.size); ctx.fill();
                ctx.shadowBlur = 0; ctx.strokeRect(-r, -r, e.size, e.size);
                ctx.strokeStyle = e.color; ctx.lineWidth = 2;
                ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(0, -r * 1.4); ctx.stroke();
                ctx.fillStyle = '#ff5a5a'; ctx.beginPath(); ctx.arc(0, -r * 1.4, 2.5, 0, Math.PI * 2); ctx.fill();
                break;
            case 'rusty':
                ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
                ctx.shadowBlur = 0; ctx.stroke();
                ctx.fillStyle = '#ff5a5a'; ctx.beginPath(); ctx.arc(2, -2, 3, 0, Math.PI * 2); ctx.fill();
                break;
            case 'cog':
                ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
                ctx.shadowBlur = 0; ctx.stroke();
                ctx.fillStyle = '#111';
                ctx.beginPath(); ctx.arc(0, 0, r / 2, 0, Math.PI * 2); ctx.fill();
                ctx.fillStyle = e.color;
                for (let i = 0; i < 6; i++) {
                    const ang = (i / 6) * Math.PI * 2 + t / 600;
                    ctx.fillRect(Math.cos(ang) * r * 0.7 - 2, Math.sin(ang) * r * 0.7 - 2, 4, 4);
                }
                break;
            case 'drone':
                ctx.beginPath(); ctx.ellipse(0, 0, r, r * 0.66, 0, 0, Math.PI * 2); ctx.fill();
                ctx.shadowBlur = 0; ctx.stroke();
                ctx.fillStyle = '#00ffaa';
                ctx.beginPath(); ctx.arc(-4, 0, 2, 0, Math.PI * 2); ctx.arc(4, 0, 2, 0, Math.PI * 2); ctx.fill();
                break;
            case 'boss': {
                const pulse = 1 + Math.sin(t / 150) * 0.06;
                ctx.save(); ctx.scale(pulse, pulse);
                ctx.fillStyle = e.color; ctx.shadowColor = '#ff3b30'; ctx.shadowBlur = 18;
                ctx.beginPath(); ctx.ellipse(0, 2, r, r * 0.66, 0, 0, Math.PI * 2); ctx.fill();
                ctx.shadowBlur = 0; ctx.stroke();
                // spikes
                ctx.fillStyle = e.color;
                for (let i = 0; i < 8; i++) {
                    const a = (i / 8) * Math.PI * 2 + t / 500;
                    const rx = Math.cos(a) * r, ry = Math.sin(a) * r * 0.66;
                    ctx.beginPath(); ctx.moveTo(rx, ry);
                    ctx.lineTo(rx + Math.cos(a) * 9, ry + Math.sin(a) * 6);
                    ctx.lineTo(rx - Math.cos(a) * 3, ry - Math.sin(a) * 3); ctx.fill();
                }
                ctx.fillStyle = '#ff2200'; ctx.beginPath(); ctx.arc(0, -2, 6, 0, Math.PI * 2); ctx.fill();
                ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(0, -2, 2.5, 0, Math.PI * 2); ctx.fill();
                ctx.restore();
                break; }
            case 'split':
                ctx.beginPath();
                ctx.moveTo(0, -e.size); ctx.lineTo(r * 0.7, 0);
                ctx.lineTo(0, e.size); ctx.lineTo(-r * 0.7, 0); ctx.closePath();
                ctx.fill(); ctx.shadowBlur = 0; ctx.stroke();
                if (e.hp < e.maxHp) {
                    ctx.fillStyle = '#ff5a5a';
                    ctx.beginPath(); ctx.arc(r * 0.35, -r * 0.3, 2.5, 0, Math.PI * 2);
                    ctx.arc(-r * 0.35, -r * 0.3, 2.5, 0, Math.PI * 2); ctx.fill();
                }
                break;
            case 'tank':
                ctx.fillStyle = '#2c5f2a';
                ctx.fillRect(-r * 1.2, -r * 1.4, e.size * 1.2, e.size * 1.4); ctx.shadowBlur = 0;
                ctx.strokeRect(-r * 1.2, -r * 1.4, e.size * 1.2, e.size * 1.4);
                ctx.fillStyle = '#000';
                ctx.fillRect(-r, -r * 0.2, r * 0.8, r * 0.4);
                ctx.fillRect(r * 0.2, r * 0.6, r * 1.8, r * 0.1);
                break;
            case 'runner':
                ctx.fillStyle = '#c97c2a';
                ctx.beginPath(); ctx.moveTo(e.size, 0); ctx.lineTo(-r * 0.4, r * 0.6);
                ctx.lineTo(-r * 0.5, 0); ctx.lineTo(-r * 0.4, -r * 0.6); ctx.closePath();
                ctx.fill(); ctx.shadowBlur = 0; ctx.stroke();
                ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(0, -2, 2.5, 0, Math.PI * 2); ctx.fill();
                break;
            case 'shield':
                if (e.shield > 0) {
                    ctx.fillStyle = 'rgba(74,158,255,0.55)';
                    ctx.beginPath(); ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2); ctx.fill();
                    ctx.strokeStyle = '#4a9eff'; ctx.lineWidth = 2.5; ctx.stroke();
                }
                ctx.fillStyle = e.color; ctx.shadowColor = e.color; ctx.shadowBlur = 8;
                ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0; ctx.stroke();
                break;
            case 'wraith': {
                // Ghostly floating air unit
                const fl = 0.6 + 0.4 * Math.abs(Math.sin(t / 200));
                ctx.globalAlpha = fl;
                ctx.fillStyle = e.color; ctx.shadowColor = e.color; ctx.shadowBlur = 14;
                ctx.beginPath();
                ctx.moveTo(0, -r);
                ctx.quadraticCurveTo(r, -r * 0.4, r * 0.7, r * 0.6);
                ctx.lineTo(-r * 0.7, r * 0.6);
                ctx.quadraticCurveTo(-r, -r * 0.4, 0, -r);
                ctx.fill();
                ctx.shadowBlur = 0; ctx.globalAlpha = 1;
                ctx.fillStyle = '#fff';
                ctx.beginPath(); ctx.arc(-r * 0.3, -r * 0.1, 3, 0, Math.PI * 2); ctx.arc(r * 0.3, -r * 0.1, 3, 0, Math.PI * 2); ctx.fill();
                break; }
            case 'miniboss':
            case 'megaboss': {
                // Large armored boss with rotating spikes + glowing core
                const pulse = 1 + Math.sin(t / 160) * 0.05;
                ctx.save(); ctx.scale(pulse, pulse);
                ctx.fillStyle = e.color; ctx.shadowColor = e.color; ctx.shadowBlur = 20;
                ctx.beginPath(); ctx.ellipse(0, 2, r, r * 0.72, 0, 0, Math.PI * 2); ctx.fill();
                ctx.shadowBlur = 0; ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 3; ctx.stroke();
                // Armor plates
                ctx.fillStyle = 'rgba(0,0,0,0.35)';
                for (let i = 0; i < 6; i++) {
                    const a = (i / 6) * Math.PI * 2 + t / 900;
                    ctx.beginPath();
                    ctx.ellipse(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.4, r * 0.22, r * 0.14, a, 0, Math.PI * 2);
                    ctx.fill();
                }
                // Rotating spikes
                ctx.fillStyle = e.color;
                const spikes = e.sprite === 'megaboss' ? 12 : 9;
                for (let i = 0; i < spikes; i++) {
                    const a = (i / spikes) * Math.PI * 2 + t / 400;
                    const rx = Math.cos(a) * r, ry = Math.sin(a) * r * 0.72;
                    ctx.beginPath(); ctx.moveTo(rx * 0.8, ry * 0.8);
                    ctx.lineTo(rx * 1.25, ry * 1.25); ctx.lineTo(rx * 0.55, ry * 0.55); ctx.fill();
                }
                // Core eye
                ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(0, -2, r * 0.18, 0, Math.PI * 2); ctx.fill();
                ctx.fillStyle = e.sprite === 'megaboss' ? '#ff1744' : '#ff2200';
                ctx.beginPath(); ctx.arc(0, -2, r * 0.09, 0, Math.PI * 2); ctx.fill();
                ctx.restore();
                break; }
            case 'healer': {
                // Mystic: green robed healer with a pulsing cross/plus
                ctx.fillStyle = e.color; ctx.shadowColor = e.color; ctx.shadowBlur = 14;
                ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
                ctx.shadowBlur = 0; ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 2; ctx.stroke();
                const pulse = 0.7 + 0.3 * Math.abs(Math.sin(t / 300));
                ctx.fillStyle = '#eafff0';
                ctx.fillRect(-2.5 * pulse, -r * 0.45, 5 * pulse, r * 0.9);
                ctx.fillRect(-r * 0.45, -2.5 * pulse, r * 0.9, 5 * pulse);
                break; }
            case 'mage': {
                // Arcanist: floating caster with a glowing orb
                ctx.fillStyle = e.color; ctx.shadowColor = e.color; ctx.shadowBlur = 14;
                ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(r * 0.8, r * 0.6); ctx.lineTo(-r * 0.8, r * 0.6); ctx.closePath(); ctx.fill();
                ctx.shadowBlur = 0; ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1.5; ctx.stroke();
                const op = 0.6 + 0.4 * Math.abs(Math.sin(t / 250));
                ctx.fillStyle = '#aaffe9'; ctx.globalAlpha = op;
                ctx.beginPath(); ctx.arc(0, -r * 0.1, r * 0.35, 0, Math.PI * 2); ctx.fill();
                ctx.globalAlpha = 1;
                break; }
            case 'bomber': {
                // Bombardier: round body with a lit fuse + warning ring
                ctx.fillStyle = e.color; ctx.shadowColor = '#ff6b35'; ctx.shadowBlur = 12;
                ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
                ctx.shadowBlur = 0; ctx.strokeStyle = '#3a2310'; ctx.lineWidth = 2; ctx.stroke();
                ctx.strokeStyle = 'rgba(255,107,53,' + (0.4 + 0.4 * Math.abs(Math.sin(t / 150))) + ')';
                ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, r + 4, 0, Math.PI * 2); ctx.stroke();
                ctx.fillStyle = '#ff3b30'; ctx.beginPath(); ctx.arc(0, -r * 0.8, 3, 0, Math.PI * 2); ctx.fill();
                break; }
            case 'hornet': {
                // Hornet: fast air striker with wings
                ctx.fillStyle = e.color; ctx.shadowColor = e.color; ctx.shadowBlur = 12;
                const wf = Math.sin(t / 60) * r * 0.4;
                ctx.fillStyle = 'rgba(255,255,255,0.5)';
                ctx.beginPath(); ctx.ellipse(-r * 0.9, -wf, r * 0.5, r * 0.25, -0.6, 0, Math.PI * 2); ctx.fill();
                ctx.beginPath(); ctx.ellipse(r * 0.9, wf, r * 0.5, r * 0.25, 0.6, 0, Math.PI * 2); ctx.fill();
                ctx.fillStyle = e.color; ctx.shadowColor = e.color;
                ctx.beginPath(); ctx.ellipse(0, 0, r * 0.7, r, 0, 0, Math.PI * 2); ctx.fill();
                ctx.shadowBlur = 0;
                ctx.fillStyle = '#1a0010'; ctx.fillRect(-1, -r * 0.6, 2, r * 1.2);
                ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(-2, -r * 0.4, 1.5, 0, Math.PI * 2); ctx.arc(2, -r * 0.4, 1.5, 0, Math.PI * 2); ctx.fill();
                break; }
            case 'swarm': {
                // Swarmling: tiny fast critter
                ctx.fillStyle = e.color; ctx.shadowColor = e.color; ctx.shadowBlur = 8;
                // little legs
                ctx.strokeStyle = e.color; ctx.lineWidth = 1.5;
                for (let l = -1; l <= 1; l += 2) { ctx.beginPath(); ctx.moveTo(l * r * 0.5, r * 0.4); ctx.lineTo(l * r * 0.8, r * 0.9); ctx.stroke(); }
                ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
                ctx.shadowBlur = 0;
                ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(0, -r * 0.2, r * 0.35, 0, Math.PI * 2); ctx.fill();
                break; }
            default:
                ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0; ctx.stroke();
        }
        ctx.restore();

        // HP bar (screen-space, above enemy) — always for large/boss units, otherwise only when damaged
        if (e.size > 40 || e.hp < e.maxHp || (e.shield && e.sprite === 'shield')) {
            const barW = e.size, barH = 4, barX = e.x - barW / 2, barY = e.y - e.size - 10;
            ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(barX - 1, barY - 1, barW + 2, barH + 2);
            ctx.fillStyle = '#1a2330'; ctx.fillRect(barX, barY, barW, barH);
            const pct = Math.max(0, e.hp / e.maxHp);
            const hg = ctx.createLinearGradient(barX, 0, barX + barW, 0);
            hg.addColorStop(0, '#ff4d4d'); hg.addColorStop(1, '#ff9f0a');
            ctx.fillStyle = e.shield > 0 ? '#4a9eff' : hg;
            ctx.fillRect(barX, barY, barW * pct, barH);
        }
    }

    drawPickup(ctx, p) {
        const scale = 1 + Math.abs(Math.sin(performance.now() / 300)) * 0.2;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.scale(scale, scale);
        if (p.type === 'coin') {
            ctx.shadowColor = '#ffd700'; ctx.shadowBlur = 10;
            ctx.fillStyle = '#ffd700';
            ctx.beginPath(); ctx.arc(0, 0, 8, 0, Math.PI * 2); ctx.fill();
            ctx.shadowBlur = 0; ctx.strokeStyle = '#b8860b'; ctx.lineWidth = 1.5; ctx.stroke();
            ctx.fillStyle = '#b8860b'; ctx.font = 'bold 11px Inter'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText('$', 0, 0);
        } else if (p.type === 'arrow') {
            ctx.shadowColor = '#ff6b35'; ctx.shadowBlur = 8;
            ctx.fillStyle = '#ff6b35';
            ctx.beginPath();
            for (let i = 0; i < 5; i++) {
                const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
                const a2 = a + Math.PI / 5;
                ctx.lineTo(Math.cos(a) * 9, Math.sin(a) * 9);
                ctx.lineTo(Math.cos(a2) * 4.5, Math.sin(a2) * 4.5);
            }
            ctx.closePath(); ctx.fill();
        } else if (p.type === 'energy') {
            ctx.shadowColor = '#6ad7ff'; ctx.shadowBlur = 12;
            ctx.fillStyle = '#3b82f6';
            ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fill();
            ctx.shadowBlur = 0; ctx.fillStyle = '#fff'; ctx.font = 'bold 11px Inter';
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('⚡', 0, 0);
        }
        ctx.restore();
    }

    drawEnemyProjectile(ctx, p) {
        const ang = Math.atan2(p.vy, p.vx);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(ang);
        ctx.shadowColor = p.color; ctx.shadowBlur = 10;
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.ellipse(0, 0, 7, 4, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.beginPath(); ctx.arc(3, 0, 1.8, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
    }

    drawParticle(ctx, p) {
        const alpha = Math.max(0, p.life / p.maxLife);
        ctx.globalAlpha = alpha;
        if (p.color && p.color.charAt(0) === '#') {
            ctx.shadowColor = p.color; ctx.shadowBlur = 6;
        }
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(1, p.size * alpha), 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0; ctx.globalAlpha = 1;
    }
}
