const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const startOverlay = document.getElementById('start-overlay');
const startBtn = document.getElementById('startBtn');

const W = canvas.width;
const H = canvas.height;
const GROUND_Y = H - 120;

// ===== Preload sprites =====
const sprites = [];
let loadedCount = 0;
const TOTAL_FRAMES = 60;

function preloadSprites() {
  for (let i = 1; i <= TOTAL_FRAMES; i++) {
    const img = new Image();
    img.src = `assets/sprites/${String(i).padStart(2, '0')}.png`;
    img.onload = img.onerror = () => {
      loadedCount++;
      if (loadedCount === TOTAL_FRAMES) startBtn.disabled = false;
    };
    sprites.push(img);
  }
}
preloadSprites();
startBtn.disabled = true;

// Item PNG'leri
const heartImg = new Image();
heartImg.src = 'assets/heart.png';
const energyImg = new Image();
energyImg.src = 'assets/energy.png';
const capsuleImg = new Image();
capsuleImg.src = 'assets/energy_capsule.png';
const magneticImg = new Image();
magneticImg.src = 'assets/magnetic.png';
const shieldImg = new Image();
shieldImg.src = 'assets/shield.png';

// Görünmezlik (blue diamond) güçü
const blueDiamondImg = new Image();
blueDiamondImg.src = 'assets/invisibility.png';

// Hız kaskı (speed boost) gücü
const speedHelmetImg = new Image();
speedHelmetImg.src = 'assets/speed_helmet.png';

// Roket engel görselleri
const rocketImg = new Image();
rocketImg.src = 'assets/rocket.png';
const iceRocketImg = new Image();
iceRocketImg.src = 'assets/ice rocket.png';

// Engel PNG'leri (GPT üretimi)
const spikeImg = new Image();
spikeImg.src = 'assets/spike.png';
const rockImg = new Image();
rockImg.src = 'assets/rock.png';

// GPT üretimi arka planlar (synthwave/outrun) — seviye bazlı
const bgImg = new Image();
bgImg.src = 'assets/background.png';   // Seviye 1
const bgImg2 = new Image();
bgImg2.src = 'assets/background2.png'; // Seviye 2
const bgImg3 = new Image();
bgImg3.src = 'assets/background3.png'; // Seviye 3
const bgImg4 = new Image();
bgImg4.src = 'assets/background4.png'; // Seviye 4
const bgImg5 = new Image();
bgImg5.src = 'assets/background5.png'; // Seviye 5+

// ===== Game state =====
const character = {
  x: W * 0.10,
  y: GROUND_Y,
  width: 120,
  height: 180,
  vy: 0,
  frame: 0,
  frameTimer: 0,
  onGround: true,
  speed: 7,
  hitTimer: 0,        // çarpışma efekti süresi (frame)
  hitRot: 0,          // dönme açısı (efekt için)
  invuln: 0,          // kısa dokunulmazlık (efekt sonrası)
  jumpPower: 0,
  jumpBuffer: 0,      // Space basılınca set edilir, yere inince hemen zıplatır (gecikme yok)
  coyoteTimer: 0      // yere indikten sonra kısa süre "yere yakın" sayılır
};

let gameRunning = false;
let gameOver = false;
let jumpKeyHeld = false;
let scrollX = 0;

const ARCY_GAME_ID = "arcy-neon-runner";

// Submit the run's score to the on-chain leaderboard (local ledger).
// Called when the run ends (lives hit 0). Safe if wallet/not connected.
function submitArcyScore(){
  try {
    if (window.ForgeHub && typeof ForgeHub.recordScore === "function"){
      const score = Math.round(gold + (level - 1) * 100); // gold + level bonus
      ForgeHub.recordScore(ARCY_GAME_ID, score, { level: level, gold: Math.round(gold) });
    }
  } catch(e){ /* non-fatal: leaderboard offline, run still ends */ }
}

let gold = 0;
let energy = 1000;
let energyMax = 1000;
let lives = 3;
let level = 1;
const MAX_LEVEL = 10;
let goldTarget = 100;
let levelComplete = false;

// Power-up states
let magneticTimer = 0;       // frame sayacı, 0 değilse aktif
const MAGNETIC_DURATION = 360; // ~6 sn @60fps
let shieldActive = false;    // true iken ROCK çarpışmasını engeller
let shieldTimer = 0;         // frame sayacı, 0 değilse aktif (süreli)
const SHIELD_DURATION = 480; // ~8 sn @60fps
let speedBoostTimer = 0;      // frame sayacı, 0 değilse karakter hızlı
const SPEED_BOOST_DURATION = 600; // ~10 sn @60fps
const SPEED_BOOST_MULT = 1.6; // karakter hız çarpanı (enerji drain DEĞİŞMEZ)
let hitStop = 0;             // çarpışma anı duraksama (frame) — oyun kısa donar

// Obstacles (engeller)
// Tipler: SPIKE (zeminde atlanır), ROCK (yuvarlanan kaya),
//         SAW (karaktere doğru gelen yatay testere), DRONE (havada gelen),
//         ROCKET / ICEROCKET (karaktere doğru fırlatılan)
const obstacles = [];
let obstacleState = { lastType: null, cooldown: 0, nextX: 0, rocketTimer: 0 };

// World items & floating texts
const items = [];
const floats = [];
const particles = [];

// Patlama efekti: verilen noktada renkli parçacıklar fırlat
function spawnExplosion(x, y, baseColor, count = 18) {
  for (let i = 0; i < count; i++) {
    const ang = Math.random() * Math.PI * 2;
    const spd = 2 + Math.random() * 6;
    particles.push({
      x, y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd - 2,
      life: 24 + Math.random() * 16,
      maxLife: 40,
      size: 3 + Math.random() * 5,
      color: baseColor
    });
  }
}

function makeObstacle(type, x, level) {
  if (type === 'SPIKE') {
    const w = 60, h = 60;
    return { type, x, y: GROUND_Y - h, w, h, vx: 0, vy: 0, passed: false };
  }
  if (type === 'ROCK') {
    // Karaktere doğru yuvarlanan kaya (zeminde, zıplayla geçilir)
    const r = 44 + Math.random() * 14; // yarıçap benzeri boyut
    const w = r * 2, h = r * 2;
    return { type, x, y: GROUND_Y - h, w, h, vx: -(3.5 + level * 0.35), vy: 0, passed: false, spin: 0 };
  }
  if (type === 'SAW') {
    // Karaktere doğru gelen yatay testere (ileri seviye)
    const w = 54, h = 54;
    const y = GROUND_Y - h - (level >= 4 ? Math.random() * 40 : 0);
    return { type, x, y, w, h, vx: -(2 + level * 0.25), vy: 0, passed: false, spin: 0 };
  }
  if (type === 'DRONE') {
    // Havada uçan, karaktere doğru gelen (ileri seviye, shield tetikler)
    const w = 50, h = 36;
    const y = GROUND_Y - 220 - Math.random() * 90;
    return { type, x, y, w, h, vx: -(3 + level * 0.3), vy: 0, passed: false, bob: Math.random() * Math.PI * 2 };
  }
  if (type === 'ROCKET') {
    // Karaktere doğru fırlatılan roket (PNG ile çizilir)
    const w = 64, h = 44;
    const y = GROUND_Y - 120 - Math.random() * 160;  // zeminin üstünde, değişken yükseklik
    return { type, x, y, w, h, vx: -(6 + level * 0.6), vy: 0, passed: false, spin: 0 };
  }
  if (type === 'ICEROCKET') {
    // Buz roketi — daha hızlı, daha yüksekten
    const w = 64, h = 38;
    const y = GROUND_Y - 140 - Math.random() * 180;
    return { type, x, y, w, h, vx: -(7 + level * 0.7), vy: 0, passed: false, spin: 0 };
  }
  return null;
}

// Seviyeye göre engel tipi seçimi (ağırlıklı, anti-repeat)
function pickObstacleType(level) {
  const types = ['SPIKE', 'ROCK', 'SAW', 'DRONE', 'ROCKET', 'ICEROCKET'];
  const weights = {
    SPIKE: 3,
    ROCK: 2 + level * 0.2,
    SAW:   level >= 4 ? 1 + (level - 3) * 0.4 : 0,
    DRONE: level >= 6 ? 1 + (level - 5) * 0.4 : 0,
    ROCKET:   level >= 2 ? 0.8 + (level - 1) * 0.3 : 0,
    ICEROCKET: level >= 4 ? 0.5 + (level - 3) * 0.3 : 0
  };
  const pool = [];
  for (const t of types) {
    let w = weights[t];
    if (t === obstacleState.lastType && obstacleState.cooldown > 0) w = 0;
    const reps = Math.max(0, Math.round(w * 10));
    for (let k = 0; k < reps; k++) pool.push(t);
  }
  if (pool.length === 0) pool.push('SPIKE');
  return pool[Math.floor(Math.random() * pool.length)];
}

// ===== Unified World Generation =====
// TEK cursor (worldX): gold pattern / engel / bonus hepsi bunu kullanır.
// Hiçbir şey üst üste binmez — her chunk sonunda garantili MIN_GAP bırakılır.
let worldX = 0;
const MIN_GAP = 240;          // her şey arası minimum boşluk (px)
const SPAWN_AHEAD = W + 200;  // doğma sınırı: ekranın 200px sağı

function spawnInitialItems() {
  items.length = 0;
  obstacles.length = 0;
  // İlk içerik ekranın hemen ötesinde doğsun (frontier ile aynı hizada)
  worldX = scrollX + SPAWN_AHEAD;
  goldState.lastType = null;
  goldState.cooldown = 0;
  obstacleState.lastType = null;
  obstacleState.cooldown = 0;
  obstacleState.rocketTimer = 0;
}

// ===== Input =====
startBtn.addEventListener('click', () => {
  startOverlay.classList.add('hidden');
  gameRunning = true;
  requestAnimationFrame(loop);
});

document.addEventListener('keydown', (e) => {
  if (e.code === 'Space') {
    e.preventDefault();
    jumpKeyHeld = true;
    if (!e.repeat && gameRunning) character.jumpBuffer = 8;  // ilk basışta buffer (gecikmeyi sıfırlar)
    // Level complete'de NEXT, game over'da RESTART (Space ile)
    if (gameOver) {
      resetGame();
    } else if (levelComplete && level < MAX_LEVEL) {
      nextLevel();
    }
  }
});

document.addEventListener('keyup', (e) => {
  if (e.code === 'Space') {
    jumpKeyHeld = false;
    character.jumpPower = 0;
  }
});

// Canvas tıklama ile NEXT / RESTART
canvas.addEventListener('click', (e) => {
  const rect = canvas.getBoundingClientRect();
  const mx = (e.clientX - rect.left) * (canvas.width / rect.width);
  const my = (e.clientY - rect.top) * (canvas.height / rect.height);

  if (gameOver) {
    const b = restartBtn;
    if (mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) {
      resetGame();
    }
    return;
  }
  if (levelComplete && level < MAX_LEVEL) {
    nextLevel();
  }
});

// ===== Update =====
function updateCharacter() {
  character.frameTimer++;
  if (character.frameTimer > 1) {
    character.frameTimer = 0;
    character.frame = (character.frame + 1) % TOTAL_FRAMES;
  }

  if (!character.onGround) {
    character.vy += 0.625;
    if (jumpKeyHeld && character.vy < 0) {
      character.vy += character.jumpPower * 0.015;
    }
    character.y += character.vy;
    // Yumuşak üst sınır
    const ceiling = 30 + character.height;
    if (character.y < ceiling) {
      const overshoot = ceiling - character.y;
      character.vy += overshoot * 0.35;
      if (character.vy > 0) character.vy = 0;
      character.y = ceiling;
    }
    if (character.y >= GROUND_Y) {
      character.y = GROUND_Y;
      character.vy = 0;
      character.onGround = true;
    }
  }

  // JUMP BUFFER + COYOTE TIME: yere inince (veya inmek üzereyken) hemen zıpla, gecikme yok
  if (character.jumpBuffer > 0) character.jumpBuffer--;
  if (character.onGround) character.coyoteTimer = 6;  // yere değince coyote yenilenir
  else if (character.coyoteTimer > 0) character.coyoteTimer--;

  if ((character.jumpBuffer > 0 || jumpKeyHeld) && (character.onGround || character.coyoteTimer > 0)) {
    character.vy = -15.5;
    character.onGround = false;
    character.jumpPower = -15.5;
    character.jumpBuffer = 0;
    character.coyoteTimer = 0;
  }

  // Karakter hızı: speed boost aktifken çarpanla artar (enerji drain ETKİLENMEZ)
  const curSpeed = character.speed * (speedBoostTimer > 0 ? SPEED_BOOST_MULT : 1);
  scrollX += curSpeed;

  // Unified spawn — TEK cursor (worldX), frontier'e bağlı
  const frontier = scrollX + SPAWN_AHEAD;
  let guard = 0;
  while (worldX < frontier && guard < 4) {
    spawnChunk();
    guard++;
  }

  // Arkada kalan item'leri temizle
  for (let i = items.length - 1; i >= 0; i--) {
    if (items[i].x < scrollX - 150) items.splice(i, 1);
  }
  // Arkada kalan engelleri temizle
  for (let i = obstacles.length - 1; i >= 0; i--) {
    if (obstacles[i].x < scrollX - 200) obstacles.splice(i, 1);
  }
}

// ===== Gold Pattern System =====
const GOLD = {
  W: 32,
  H: 32,
  GROUND_TOP: GROUND_Y - 28,   // coins rest just above the ground
  PEAK_HIGH: GROUND_Y - 250,   // apex of high arcs (reachable at jump top, requires a jump)
  SPACING: 52                  // base horizontal spacing between coins
};
// Anti-repeat state
let goldState = { lastType: null, cooldown: 0 };

function goldCoin(x, y) {
  return { type: 'gold', x: Math.round(x), y: Math.round(y), width: GOLD.W, height: GOLD.H, collected: false };
}

// Parabolic arc height for index i of n, peaking at (baseY - peak)
function arcY(i, n, baseY, peak) {
  const t = n > 1 ? i / (n - 1) : 0.5;
  return baseY - 4 * peak * t * (1 - t);
}

// Weighted selection with anti-repeat + difficulty scaling
function pickGoldPattern(difficulty) {
  const types = [
    'GROUND_LINE', 'SHORT_GROUND_LINE', 'LOW_ARC', 'HIGH_ARC',
    'STAIR_UP', 'STAIR_DOWN', 'SINGLE_HIGH', 'SMALL_CLUSTER',
    'DOUBLE_LEVEL', 'RECOVERY_PATTERN'
  ];
  const weights = {
    GROUND_LINE:        3,
    SHORT_GROUND_LINE:  3,
    LOW_ARC:            2 + difficulty * 0.3,
    HIGH_ARC:           difficulty * 0.5,
    STAIR_UP:           1 + difficulty * 0.4,
    STAIR_DOWN:         1 + difficulty * 0.4,
    SINGLE_HIGH:        difficulty * 0.4,
    SMALL_CLUSTER:      2,
    DOUBLE_LEVEL:       1 + difficulty * 0.3,
    RECOVERY_PATTERN:   2
  };
  const pool = [];
  for (const t of types) {
    let w = weights[t];
    if (t === goldState.lastType && goldState.cooldown > 0) w = 0;
    const reps = Math.max(0, Math.round(w * 10));
    for (let k = 0; k < reps; k++) pool.push(t);
  }
  if (pool.length === 0) pool.push('SHORT_GROUND_LINE');
  return pool[Math.floor(Math.random() * pool.length)];
}

// Returns an array of {x,y} coin positions for the chosen pattern.
function generateGoldPattern(type, startX, difficulty) {
  const baseY = GOLD.GROUND_TOP;
  const sp = GOLD.SPACING;
  const jitter = () => (Math.random() - 0.5) * 8;
  const coins = [];
  const push = (x, y) => coins.push(goldCoin(x + jitter(), y));

  switch (type) {
    case 'GROUND_LINE': {
      const n = 6 + Math.floor(Math.random() * 2);
      for (let i = 0; i < n; i++) push(startX + i * sp, baseY);
      break;
    }
    case 'SHORT_GROUND_LINE': {
      const n = 3 + Math.floor(Math.random() * 2);
      for (let i = 0; i < n; i++) push(startX + i * sp, baseY);
      break;
    }
    case 'LOW_ARC': {
      const n = 7;
      const peak = 85 + Math.random() * 20;
      for (let i = 0; i < n; i++) push(startX + i * sp, arcY(i, n, baseY, peak));
      break;
    }
    case 'HIGH_ARC': {
      const n = 7;
      const peak = (baseY - GOLD.PEAK_HIGH) + Math.random() * 20;
      for (let i = 0; i < n; i++) push(startX + i * sp, arcY(i, n, baseY, peak));
      break;
    }
    case 'STAIR_UP': {
      const steps = 3 + Math.floor(Math.random() * 2);
      const stepH = 28;
      for (let i = 0; i < steps; i++) push(startX + i * sp, baseY - i * stepH);
      break;
    }
    case 'STAIR_DOWN': {
      const steps = 3 + Math.floor(Math.random() * 2);
      const stepH = 28;
      for (let i = 0; i < steps; i++) push(startX + i * sp, baseY - (steps - 1 - i) * stepH);
      break;
    }
    case 'SINGLE_HIGH': {
      push(startX, GOLD.PEAK_HIGH + Math.random() * 30);
      break;
    }
    case 'SMALL_CLUSTER': {
      const n = 3 + Math.floor(Math.random() * 2);
      for (let i = 0; i < n; i++) push(startX + i * (sp * 0.7), baseY - Math.abs(i - (n - 1) / 2) * 22);
      break;
    }
    case 'DOUBLE_LEVEL': {
      const n = 5;
      for (let i = 0; i < n; i++) push(startX + i * sp, baseY);
      for (let i = 0; i < n - 1; i++) push(startX + sp / 2 + i * sp, baseY - 90);
      break;
    }
    case 'RECOVERY_PATTERN': {
      const n = 4 + Math.floor(Math.random() * 2);
      const peak = 45;
      for (let i = 0; i < n; i++) push(startX + i * (sp + 10), arcY(i, n, baseY, peak));
      break;
    }
  }
  return coins;
}

// Bir "chunk" üretir: sırayla gold pattern ya da engel. Bonus, gold pattern'in
// içine gömülür (ayrı x değil) → asla çakışmaz. Cursor ortak ilerler.
function spawnChunk() {
  const lvl = level;
  // Engel mi yoksa gold mu? (engel oranı seviyeyle artar ama asla baskın olmaz)
  const obstacleChance = Math.min(0.35, 0.12 + lvl * 0.022);
  const chunkStart = worldX;

  if (Math.random() < obstacleChance && lvl >= 1) {
    // ENGEL chunk
    if (obstacleState.cooldown > 0) obstacleState.cooldown--;
    const type = pickObstacleType(lvl);
    obstacleState.lastType = type;
    obstacleState.cooldown = 1;
    const ob = makeObstacle(type, chunkStart, lvl);
    if (ob) obstacles.push(ob);
    worldX = chunkStart + ob.w + MIN_GAP + Math.random() * 160;
  } else {
    // GOLD chunk (+ bazen gömülü bonus)
    if (goldState.cooldown > 0) goldState.cooldown--;
    const type = pickGoldPattern(lvl);
    goldState.lastType = type;
    goldState.cooldown = 2;
    const coins = generateGoldPattern(type, chunkStart, lvl);
    for (const c of coins) items.push(c);
    const rightmost = coins.reduce((m, c) => Math.max(m, c.x), chunkStart);

    // Bonus (heart/magnetic/shield) — gold pattern bitiminin sonrasına
    if (Math.random() < 0.6) {
      spawnBonusCluster(rightmost + 120 + Math.random() * 120);
    }
    // ENERGY: nadir, üst bölgede (zıplayarak ulaşılamaz)
    if (Math.random() < 0.18) {
      spawnEnergy();
    }
    // CAPSULE: nadir, ekranın herhangi yarısında 1-5 sıralı
    if (Math.random() < 0.12) {
      spawnCapsule();
    }
    worldX = rightmost + 120 + MIN_GAP + Math.random() * 160;
  }
}

function spawnBonusCluster(cx) {
  const wy = GROUND_Y - 280 - Math.random() * 80;
  if (Math.random() < 0.2) {
    items.push({ type: 'energy', x: cx + 75, y: wy - 40, width: 36, height: 36, collected: false });
  }
  if (Math.random() < 0.01) {
    items.push({ type: 'heart', x: cx + 40, y: wy - 60, width: 40, height: 40, collected: false });
  }
  if (Math.random() < 0.03) {
    items.push({ type: 'magnetic', x: cx + 30, y: wy - 50, width: 40, height: 40, collected: false });
  }
  if (Math.random() < 0.015) {
    items.push({ type: 'shield', x: cx + 60, y: wy - 55, width: 40, height: 40, collected: false });
  }
  if (Math.random() < 0.025) {
    items.push({ type: 'speed', x: cx + 90, y: wy - 45, width: 40, height: 40, collected: false });
  }
}

// ENERGY: sadece üst bölgede (karakter zıplayarak ulaşamaz), sıralı grup, +2 verir
function spawnEnergy() {
  // Üst bölgenin daha üstü de dahil olmak üzere sıralı çıkar
  // Yarı: üst bölge (GROUND_Y-280) VEYA çok üst (GROUND_Y-420)
  const highUp = Math.random() < 0.5;
  const baseY = highUp
    ? GROUND_Y - 400 - Math.random() * 60   // çok üstte
    : GROUND_Y - 280 - Math.random() * 80;   // üstte
  // 1-4 arası sıralı (nadirlik sayıya göre)
  const r = Math.random();
  let count = 1;
  if (r > 0.55) count = 2;
  else if (r > 0.8) count = 3;
  else if (r > 0.93) count = 4;
  const startX = worldX + 200 + Math.random() * 350;
  const gap = 40;
  for (let i = 0; i < count; i++) {
    items.push({ type: 'energy', x: startX + i * gap, y: baseY, width: 36, height: 36, collected: false });
  }
}

// CAPSULE: ekranın alt/üst fark etmeksizin, 1-5 sıralı grup, nadirlik sayıya göre düşer
function spawnCapsule() {
  // Kaç tane? 1 en sık, 5 en nadir (olasılık geometrik azalır)
  const r = Math.random();
  let count = 1;
  if (r > 0.78) count = 2;
  else if (r > 0.93) count = 3;
  else if (r > 0.98) count = 4;
  else if (r > 0.995) count = 5;
  // Yarı: üst veya alt (rastgele)
  const upper = Math.random() < 0.5;
  const baseY = upper
    ? GROUND_Y - 320 - Math.random() * 100   // üst bölge
    : GROUND_Y - 60 - Math.random() * 60;    // alt bölge (zemine yakın)
  const startX = worldX + 200 + Math.random() * 350;
  const gap = 44;
  for (let i = 0; i < count; i++) {
    items.push({ type: 'capsule', x: startX + i * gap, y: baseY, width: 44, height: 44, collected: false });
  }
}

spawnInitialItems();

function checkCollisions() {
  // Karakter hitbox: çizim konumuna göre
  const charBox = {
    x: character.x + 20,
    y: character.y - character.height + 40,
    width: character.width - 40,
    height: character.height - 40
  };

  for (const item of items) {
    if (item.collected) continue;

    const screenX = item.x - scrollX;
    if (screenX < -60 || screenX > W + 200) continue;

    const itemBox = {
      x: screenX + 6,
      y: item.y + 6,
      width: item.width - 12,
      height: item.height - 12
    };

    // AABB overlap
    if (
      charBox.x < itemBox.x + itemBox.width &&
      charBox.x + charBox.width > itemBox.x &&
      charBox.y < itemBox.y + itemBox.height &&
      charBox.y + charBox.height > itemBox.y
    ) {
      item.collected = true;
      if (item.type === 'gold') {
        gold += 1;
        floats.push({ text: '+1', x: item.x - scrollX, y: item.y - 20, life: 40, color: '#ffd700' });
      } else if (item.type === 'energy') {
        energy = Math.min(energyMax, energy + 2);
        floats.push({ text: '+2', x: item.x - scrollX, y: item.y - 20, life: 40, color: '#3bc4ff' });
      } else if (item.type === 'capsule') {
        energy = Math.min(energyMax, energy + 2);
        floats.push({ text: '+2', x: item.x - scrollX, y: item.y - 20, life: 40, color: '#b45bff' });
      } else if (item.type === 'heart') {
        lives = Math.min(3, lives + 1);
        floats.push({ text: '+1', x: item.x - scrollX, y: item.y - 20, life: 40, color: '#ff4f8b' });
      } else if (item.type === 'magnetic') {
        magneticTimer = MAGNETIC_DURATION;
        floats.push({ text: 'MAGNETIC!', x: item.x - scrollX, y: item.y - 20, life: 50, color: '#39ff14' });
      } else if (item.type === 'shield') {
        shieldActive = true;
        shieldTimer = SHIELD_DURATION;
        floats.push({ text: 'SHIELD!', x: item.x - scrollX, y: item.y - 20, life: 50, color: '#00e5ff' });
      } else if (item.type === 'speed') {
        speedBoostTimer = SPEED_BOOST_DURATION;
        floats.push({ text: 'SPEED!', x: item.x - scrollX, y: item.y - 20, life: 50, color: '#ffd700' });
      }
    }
  }
}

// MAGNETIC aktifken: TÜM item'ları (gold + energy + diğer) karaktere çek
// Anoma Wizard Run bubble gibi — her frame, ekran-space hesaplamasıyla.
function updateMagnetic() {
  if (magneticTimer <= 0) return;
  // Karakter ekranın solunda sabit; item'lar ekranın sağında. Ekran-space mesafe kullan.
  const charCX = character.x + character.width / 2;
  const charCY = character.y - character.height / 2;
  const MR = 1100;            // ekranı neredeyse tamamen kapsar
  const maxPull = 22;         // maksimum çekme hızı (px/frame)
  for (const item of items) {
    if (item.collected) continue;
    const ix = (item.x - scrollX) + item.width / 2;   // screen-space
    const iy = item.y + item.height / 2;
    const dx = charCX - ix;
    const dy = charCY - iy;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < MR && dist > 4) {
      const pull = maxPull * (1 - dist / MR) + 2;  // yakın item güçlü çekilir
      item.x += (dx / dist) * pull;
      item.y += (dy / dist) * pull;
    }
  }
}

// Hareketli engelleri güncelle (SAW/DRONE/ROCKET/ICEROCKET karaktere doğru gelir)
function updateObstacles() {
  for (const ob of obstacles) {
    if (ob.type === 'ROCK') {
      ob.x += ob.vx;        // karaktere doğru yuvarlanır
      ob.spin += 0.12;      // yuvarlanma görseli
    } else if (ob.type === 'SPIKE') {
      // sabit zemin engeli, hareket etmez
    } else if (ob.type === 'SAW') {
      ob.x += ob.vx;
      ob.spin += 0.3;
    } else if (ob.type === 'DRONE') {
      ob.x += ob.vx;
      ob.bob += 0.08;
      ob.y += Math.sin(ob.bob) * 1.5; // hafif dikey salınım
    } else if (ob.type === 'ROCKET' || ob.type === 'ICEROCKET') {
      ob.x += ob.vx;        // karaktere doğru fırlatılır
      ob.spin += 0.25;      // alev/ROCKET dönüşü
      // İtki izi (kuyruk alevi parçacıkları)
      const col = ob.type === 'ROCKET' ? '#ff7b00' : '#3bc4ff';
      if (Math.random() < 0.8) {
        particles.push({
          x: ob.x - scrollX - ob.w / 2,
          y: ob.y + ob.h / 2 + (Math.random() - 0.5) * 10,
          vx: -1 - Math.random() * 1.5,
          vy: (Math.random() - 0.5) * 1.5,
          life: 12 + Math.random() * 8,
          maxLife: 20,
          size: 2 + Math.random() * 3,
          color: col
        });
      }
    }
  }
}

// Engel çarpışması → can kaybı (shield varsa 1 kez engellenir)
function checkObstacleCollisions() {
  const charBox = {
    x: character.x + 24,
    y: character.y - character.height + 44,
    width: character.width - 48,
    height: character.height - 44
  };

  for (const ob of obstacles) {
    if (ob.hit) continue;
    if (character.invuln > 0) continue;  // efekt sırasında yeniden çarpışmasın
    const screenX = ob.x - scrollX;
    if (screenX < -120 || screenX > W + 200) continue;

    const obBox = { x: screenX, y: ob.y, width: ob.w, height: ob.h };
    if (
      charBox.x < obBox.x + obBox.width &&
      charBox.x + charBox.width > obBox.x &&
      charBox.y < obBox.y + obBox.height &&
      charBox.y + charBox.height > obBox.y
    ) {
      ob.hit = true;
      // Shield protects against all moving/flying projectiles (ROCK, ROCKET, ICEROCKET, SAW, DRONE)
      // but NOT the ground spike (SPIKE) — that one you must jump over.
      const shieldBlocks = (ob.type === 'ROCK' || ob.type === 'ROCKET' || ob.type === 'ICEROCKET' || ob.type === 'SAW' || ob.type === 'DRONE');
      if (shieldActive && shieldTimer > 0 && shieldBlocks) {
        shieldActive = false; // shield absorbs one hit
        shieldTimer = 0;
        floats.push({ text: 'BLOCKED!', x: character.x, y: character.y - character.height, life: 45, color: '#00e5ff' });
      } else {
        lives--;
        energy = energyMax;
        // Çarpışma efekti: hit-stop + karakter dönüp sayarak yok olur
        hitStop = 12;                 // ~0.2 sn duraksama
        character.hitTimer = 45;      // dönme/saydama efekti süresi
        character.hitRot = 0;
        character.invuln = 60;        // efekt bitene kadar yeniden çarpışmasın
        floats.push({ text: '-1 LIFE', x: character.x, y: character.y - character.height, life: 45, color: '#ff2e88' });
        // Patlama efekti (roket/füze çarptığında belirgin)
        const ex = character.x + character.width / 2;
        const ey = character.y - character.height / 2;
        if (ob.type === 'ROCKET') spawnExplosion(ex, ey, '#ff7b00', 24);
        else if (ob.type === 'ICEROCKET') spawnExplosion(ex, ey, '#3bc4ff', 24);
        else if (ob.type === 'SAW') spawnExplosion(ex, ey, '#ff2e88', 16);
        else if (ob.type === 'DRONE') spawnExplosion(ex, ey, '#00e5ff', 16);
        else if (ob.type === 'ROCK') spawnExplosion(ex, ey, '#8a8f99', 14);
        else spawnExplosion(ex, ey, '#ff2e88', 14); // SPIKE
        if (lives <= 0) {
          gameRunning = false;
          gameOver = true;
          submitArcyScore();
        }
      }
    }
  }
}

function update() {
  if (!gameRunning || levelComplete) return;

  // HIT-STOP: çarpışma anı kısa duraksama (oyun donar, efekt hissedilir)
  if (hitStop > 0) {
    hitStop--;
    // Sadece efekt timer'ları ve float'lar ilerlesin, dünya donuk kalsın
    if (character.hitTimer > 0) {
      character.hitTimer--;
      character.hitRot += 0.12;   // karakter dönmeye devam eder
    }
    return;
  }

  updateCharacter();
  checkCollisions();
  updateMagnetic();
  updateObstacles();
  checkObstacleCollisions();
  // Seviyeye göre enerji tüketimi
  const drain = 0.04 + (level - 1) * 0.01;
  energy -= drain;
  if (energy < 0) energy = 0;

  if (energy <= 0 && character.onGround) {
    lives--;
    energy = energyMax;
    // Enerji bitince de çarpışma efekti
    hitStop = 12;
    character.hitTimer = 45;
    character.hitRot = 0;
    character.invuln = 60;
    floats.push({ text: '-1 LIFE', x: character.x, y: character.y - character.height, life: 45, color: '#ff2e88' });
    if (lives <= 0) {
      gameRunning = false;
      gameOver = true;
    }
  }

  // MAGNETIC süresi
  if (magneticTimer > 0) magneticTimer--;
  // SHIELD süresi
  if (shieldTimer > 0) {
    shieldTimer--;
    if (shieldTimer <= 0) shieldActive = false;
  }
  // SPEED BOOST süresi (karakter hızı — enerji drain ETKİLENMEZ)
  if (speedBoostTimer > 0) speedBoostTimer--;
  // Çarpışma efekti timer'ları (hit-stop dışında normal akışta azalır)
  if (character.hitTimer > 0) {
    character.hitTimer--;
    character.hitRot += 0.12;   // karakter dönerek kaybolur
  }
  if (character.invuln > 0) character.invuln--;

  // Parçacık (patlama) güncelleme
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx;
    p.y += p.vy;
    p.vy += 0.25;        // yerçekimi
    p.vx *= 0.96;        // sürtünme
    p.life--;
    if (p.life <= 0) particles.splice(i, 1);
  }
  if (!levelComplete && gold >= goldTarget) {
    levelComplete = true;
    gameRunning = false;
  }
}

// ===== Draw =====
function drawBackground() {
  // Seviye bazlı arka plan seçimi
  let bg = bgImg;
  if (level >= 5 && bgImg5.complete && bgImg5.naturalWidth) bg = bgImg5;
  else if (level >= 4 && bgImg4.complete && bgImg4.naturalWidth) bg = bgImg4;
  else if (level >= 3 && bgImg3.complete && bgImg3.naturalWidth) bg = bgImg3;
  else if (level >= 2 && bgImg2.complete && bgImg2.naturalWidth) bg = bgImg2;
  if (bg.complete && bg.naturalWidth) {
    const BW = bg.naturalWidth;   // 1844
    const BH = bg.naturalHeight;  // 853

    ctx.save();
    ctx.globalAlpha = 0.5;  // arka planı soluklaştır (koyu/az parlak)

    // --- ÜST KATMAN (sky + sun + city): yavaş parallax ---
    const skyH = Math.floor(BH * 0.70);  // ~597px kaynak yüksekliği
    const skySrcY = 0;
    const skyOff = (scrollX * 0.18) % BW;
    for (let x = -skyOff; x < W; x += BW) {
      ctx.drawImage(bg, 0, skySrcY, BW, skyH, x, 0, BW, GROUND_Y);
    }

    // --- ALT KATMAN (grid + neon duvar): hızlı parallax (zemine hizalı) ---
    const grH = BH - skyH;            // ~256px kaynak
    const grSrcY = skyH;
    const grOff = (scrollX * 0.55) % BW;
    for (let x = -grOff; x < W; x += BW) {
      ctx.drawImage(bg, 0, grSrcY, BW, grH, x, GROUND_Y, BW, H - GROUND_Y);
    }

    ctx.restore();

    // Karakter/item kontrastı için koyu overlay
    ctx.fillStyle = 'rgba(8,4,20,0.35)';
    ctx.fillRect(0, 0, W, GROUND_Y);
    ctx.fillStyle = 'rgba(5,2,15,0.45)';
    ctx.fillRect(0, GROUND_Y, W, H - GROUND_Y);

    // Zemin üstü neon çizgi (görseldeki neon hattı GROUND_Y'ye denk)
    ctx.save();
    ctx.shadowColor = '#ff2e88';
    ctx.shadowBlur = 12;
    ctx.strokeStyle = '#ff2e88';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, GROUND_Y);
    ctx.lineTo(W, GROUND_Y);
    ctx.stroke();
    ctx.restore();
  } else {
    // Fallback: eski gradient
    const sky = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
    sky.addColorStop(0, '#12091f');
    sky.addColorStop(0.5, '#1b0b3a');
    sky.addColorStop(1, '#2a1250');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, GROUND_Y);

    const ground = ctx.createLinearGradient(0, GROUND_Y, 0, H);
    ground.addColorStop(0, '#1b0b3a');
    ground.addColorStop(1, '#0d0221');
    ctx.fillStyle = ground;
    ctx.fillRect(0, GROUND_Y, W, H - GROUND_Y);

    ctx.save();
    ctx.shadowColor = '#ff2e88';
    ctx.shadowBlur = 12;
    ctx.strokeStyle = '#ff2e88';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, GROUND_Y);
    ctx.lineTo(W, GROUND_Y);
    ctx.stroke();
    ctx.restore();
  }
  // Scrolling stars
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  for (let i = 0; i < 50; i++) {
    const sx = ((i * 137) - scrollX * 0.2) % W;
    const sy = (i * 53) % (GROUND_Y - 40);
    const size = ((i % 3) + 1) * 0.8;
    ctx.fillRect(sx < 0 ? sx + W : sx, sy, size, size);
  }
}

function drawItems() {
  for (const item of items) {
    if (item.collected) continue;
    const screenX = item.x - scrollX;
    if (screenX < -60 || screenX > W + 200) continue;

    ctx.save();
    ctx.shadowColor = '#b45bff';
    ctx.shadowBlur = 14;
    if (item.type === 'gold') {
      ctx.fillStyle = '#ffd700';
      ctx.beginPath();
      ctx.arc(screenX + item.width / 2, item.y + item.height / 2, item.width / 2, 0, Math.PI * 2);
      ctx.fill();
    } else if (item.type === 'energy' && energyImg.complete && energyImg.naturalWidth) {
      ctx.drawImage(energyImg, screenX, item.y, item.width, item.height);
    } else if (item.type === 'capsule' && capsuleImg.complete && capsuleImg.naturalWidth) {
      ctx.drawImage(capsuleImg, screenX, item.y, item.width, item.height);
    } else if (item.type === 'heart' && heartImg.complete && heartImg.naturalWidth) {
      ctx.drawImage(heartImg, screenX, item.y, item.width, item.height);
    } else if (item.type === 'magnetic' && magneticImg.complete && magneticImg.naturalWidth) {
      ctx.drawImage(magneticImg, screenX, item.y, item.width, item.height);
    } else if (item.type === 'shield' && shieldImg.complete && shieldImg.naturalWidth) {
      ctx.drawImage(shieldImg, screenX, item.y, item.width, item.height);
    } else if (item.type === 'speed' && speedHelmetImg.complete && speedHelmetImg.naturalWidth) {
      ctx.drawImage(speedHelmetImg, screenX, item.y, item.width, item.height);
    } else if (item.type === 'speed') {
      // fallback: sarı kask
      ctx.fillStyle = '#ffd700';
      ctx.beginPath();
      ctx.arc(screenX + item.width / 2, item.y + item.height / 2, item.width / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = item.type === 'energy' ? '#3bc4ff' : item.type === 'capsule' ? '#b45bff' : item.type === 'heart' ? '#ff4f8b' : item.type === 'magnetic' ? '#39ff14' : '#00e5ff';
      ctx.beginPath();
      ctx.arc(screenX + item.width / 2, item.y + item.height / 2, item.width / 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawObstacles() {
  for (const ob of obstacles) {
    const sx = ob.x - scrollX;
    if (sx < -150 || sx > W + 200) continue;
    ctx.save();
    if (ob.type === 'SPIKE') {
      // Yerden çıkan dikenler (PNG)
      if (spikeImg.complete && spikeImg.naturalWidth) {
        ctx.drawImage(spikeImg, sx, ob.y, ob.w, ob.h);
      } else {
        // fallback: üçgen
        ctx.fillStyle = '#ff2e88';
        ctx.shadowColor = '#ff2e88';
        ctx.shadowBlur = 12;
        const n = 3;
        const bw = ob.w / n;
        for (let i = 0; i < n; i++) {
          const bx = sx + i * bw;
          ctx.beginPath();
          ctx.moveTo(bx, ob.y + ob.h);
          ctx.lineTo(bx + bw / 2, ob.y);
          ctx.lineTo(bx + bw, ob.y + ob.h);
          ctx.closePath();
          ctx.fill();
        }
      }
    } else if (ob.type === 'ROCK') {
      // Karaktere doğru yuvarlanan kaya (PNG, döner)
      ctx.save();
      ctx.translate(sx + ob.w / 2, ob.y + ob.h / 2);
      ctx.rotate(ob.spin);
      if (rockImg.complete && rockImg.naturalWidth) {
        ctx.drawImage(rockImg, -ob.w / 2, -ob.h / 2, ob.w, ob.h);
      } else {
        const r = ob.w / 2;
        const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.2, 0, 0, r);
        g.addColorStop(0, '#8a8f99');
        g.addColorStop(1, '#4a4f5a');
        ctx.fillStyle = g;
        ctx.shadowColor = '#ff2e88';
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else if (ob.type === 'SAW') {
      // Dönen testere (karaktere doğru gelir)
      ctx.translate(sx + ob.w / 2, ob.y + ob.h / 2);
      ctx.rotate(ob.spin);
      ctx.fillStyle = '#cfd4dc';
      ctx.shadowColor = '#ff2e88';
      ctx.shadowBlur = 10;
      const r = ob.w / 2;
      ctx.beginPath();
      const teeth = 10;
      for (let i = 0; i < teeth * 2; i++) {
        const ang = (Math.PI * i) / teeth;
        const rad = i % 2 === 0 ? r : r * 0.7;
        ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ff2e88';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.3, 0, Math.PI * 2);
      ctx.fill();
    } else if (ob.type === 'DRONE') {
      // Havada uçan drone (karaktere doğru gelir)
      ctx.fillStyle = '#00e5ff';
      ctx.shadowColor = '#00e5ff';
      ctx.shadowBlur = 12;
      ctx.fillRect(sx, ob.y, ob.w, ob.h);
      ctx.fillStyle = '#ff2e88';
      ctx.beginPath();
      ctx.arc(sx + ob.w * 0.7, ob.y + ob.h / 2, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sx + ob.w / 2, ob.y - 6);
      ctx.lineTo(sx + ob.w / 2, ob.y + 2);
      ctx.stroke();
    } else if (ob.type === 'ROCKET') {
      // Karaktere doğru fırlatılan roket (PNG, sola dönük)
      ctx.save();
      ctx.translate(sx + ob.w / 2, ob.y + ob.h / 2);
      ctx.rotate(Math.PI);   // PNG sağa bakıyorsa sola çevir (karaktere doğru)
      if (rocketImg.complete && rocketImg.naturalWidth) {
        ctx.drawImage(rocketImg, -ob.w / 2, -ob.h / 2, ob.w, ob.h);
      } else {
        ctx.fillStyle = '#ff5b2e';
        ctx.fillRect(-ob.w / 2, -ob.h / 2, ob.w, ob.h);
      }
      ctx.restore();
    } else if (ob.type === 'ICEROCKET') {
      // Buz roketi (PNG, sola dönük)
      ctx.save();
      ctx.translate(sx + ob.w / 2, ob.y + ob.h / 2);
      ctx.rotate(Math.PI);
      if (iceRocketImg.complete && iceRocketImg.naturalWidth) {
        ctx.drawImage(iceRocketImg, -ob.w / 2, -ob.h / 2, ob.w, ob.h);
      } else {
        ctx.fillStyle = '#5bd6ff';
        ctx.fillRect(-ob.w / 2, -ob.h / 2, ob.w, ob.h);
      }
      ctx.restore();
    }
    ctx.restore();
  }
}

function drawCharacter() {
  const spr = sprites[character.frame];

  // Çarpışma efekti: karakter dönüp sayarak yok olur (Anoma Wizard Run tarzı)
  if (character.hitTimer > 0) {
    const cx = character.x + character.width / 2;
    const cy = character.y - character.height / 2 + 40;
    const alpha = Math.max(0, character.hitTimer / 45); // 1 → 0
    const scale = 1 + (1 - alpha) * 0.4;                // büyüyerek kaybolur
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, cy);
    ctx.rotate(character.hitRot);
    ctx.scale(scale, scale);
    if (spr && spr.complete && spr.naturalWidth > 0) {
      ctx.drawImage(spr, -character.width / 2, -character.height / 2, character.width, character.height);
    } else {
      ctx.fillStyle = '#b45bff';
      ctx.fillRect(-character.width / 2, -character.height / 2, character.width, character.height);
    }
    ctx.restore();
    return;
  }

  // Normal çizim
  if (spr && spr.complete && spr.naturalWidth > 0) {
    ctx.drawImage(spr, character.x, character.y - character.height + 40, character.width, character.height);
  } else {
    ctx.fillStyle = '#b45bff';
    ctx.fillRect(character.x, character.y - character.height + 40, character.width, character.height);
  }

  // SHIELD aktifse karakteri saran koruyucu halka
  if (shieldActive) {
    const cx = character.x + character.width / 2;
    const cy = character.y - character.height / 2 + 40;
    ctx.save();
    ctx.strokeStyle = '#00e5ff';
    ctx.shadowColor = '#00e5ff';
    ctx.shadowBlur = 18;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, character.height * 0.7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // MAGNETIC aktifse: yanıp sönen vakum efekti (Anoma Wizard Run bubble gibi)
  if (magneticTimer > 0) {
    const cx = character.x + character.width / 2;
    const cy = character.y - character.height / 2 + 40;
    const t = Date.now() / 1000;
    const baseR = 180;  // görsel yarıçap (sabit, çekim menziliyle uyumlu)
    ctx.save();

    // 1) Yayılan halkalar (genişleyip kaybolur) — 3 dalga
    for (let k = 0; k < 3; k++) {
      const phase = (t * 1.4 + k / 3) % 1;        // 0→1 döngü
      const rr = baseR * (0.3 + phase * 0.9);
      const alpha = (1 - phase) * 0.5;
      ctx.strokeStyle = `rgba(57,255,20,${alpha})`;
      ctx.shadowColor = '#39ff14';
      ctx.shadowBlur = 12;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 2) Dönen radyal ışınlar (vakum çekirdeği)
    const rays = 12;
    const rot = t * 2.2;                            // dönüş hızı
    const blink = 0.4 + 0.6 * Math.abs(Math.sin(t * 6)); // yanıp sönme
    ctx.strokeStyle = `rgba(57,255,20,${0.5 * blink})`;
    ctx.shadowColor = '#39ff14';
    ctx.shadowBlur = 8;
    ctx.lineWidth = 2;
    for (let i = 0; i < rays; i++) {
      const a = rot + (i / rays) * Math.PI * 2;
      const r1 = baseR * 0.25;
      const r2 = baseR * 0.95;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
      ctx.stroke();
    }

    // 3) Çekirdek parıltı (nabız)
    const core = 14 + 6 * Math.sin(t * 8);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, core * 2);
    g.addColorStop(0, `rgba(150,255,120,${0.6 * blink})`);
    g.addColorStop(1, 'rgba(57,255,20,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, core * 2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }
}

function drawHUD() {
  ctx.textAlign = 'start';
  ctx.shadowBlur = 0;

  // Üst şerit arka paneli (HUD okunaklı olsun diye)
  ctx.fillStyle = 'rgba(8,4,20,0.55)';
  ctx.fillRect(0, 0, W, 84);
  ctx.fillStyle = 'rgba(180,91,255,0.25)';
  ctx.fillRect(0, 84, W, 2);

  // ===== ÜST ŞERİT (tek satır, ortalı düzen) =====
  const topY = 14;

  // Sol: GOLD + hedef
  ctx.fillStyle = '#ffd700';
  ctx.font = 'bold 20px Orbitron';
  ctx.textAlign = 'left';
  ctx.fillText(`GOLD  ${gold} / ${goldTarget}`, 20, topY + 20);

  // Orta: 3 kalp (göreli ortada, hizalı)
  const heartSize = 30;
  const heartsTotalW = 3 * heartSize + 2 * 8;
  const heartStartX = (W - heartsTotalW) / 2;
  for (let i = 0; i < 3; i++) {
    const hx = heartStartX + i * (heartSize + 8);
    const hy = topY + 2;
    if (i < lives) {
      if (heartImg.complete && heartImg.naturalWidth) {
        ctx.drawImage(heartImg, hx, hy, heartSize, heartSize);
      } else {
        ctx.fillStyle = '#ff4f8b';
        ctx.fillRect(hx, hy, heartSize, heartSize);
      }
    } else {
      if (heartImg.complete && heartImg.naturalWidth) {
        ctx.save();
        ctx.globalAlpha = 0.18;
        ctx.drawImage(heartImg, hx, hy, heartSize, heartSize);
        ctx.restore();
        ctx.strokeStyle = '#553';
        ctx.lineWidth = 2;
        ctx.strokeRect(hx + 1, hy + 1, heartSize - 2, heartSize - 2);
      } else {
        ctx.fillStyle = '#333';
        ctx.fillRect(hx, hy, heartSize, heartSize);
      }
    }
  }

  // Sağ: LEVEL
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 20px Orbitron';
  ctx.textAlign = 'right';
  ctx.fillText(`LV ${level}`, W - 20, topY + 20);
  ctx.textAlign = 'start';

  // ===== ENERGY BAR (sol üstte, etiket yanında, kalın, belirgin) =====
  const barX = 96;   // etiket için solda boşluk bırak
  const barY = topY + 40;
  const barW = 240;
  const barH = 18;
  const pct = Math.max(0, Math.min(1, energy / energyMax));

  // Etiket (barın SOLUNDA, üstüne değil)
  ctx.fillStyle = '#3bc4ff';
  ctx.font = 'bold 13px Orbitron';
  ctx.textAlign = 'left';
  ctx.fillText('ENERGY', 20, barY + barH - 4);

  // Arka plan kutusu
  ctx.fillStyle = 'rgba(10,6,24,0.9)';
  ctx.fillRect(barX, barY, barW, barH);
  // Dolum (renk: cyan → pembe, doluluk oranına göre)
  const eg = ctx.createLinearGradient(barX, 0, barX + barW, 0);
  eg.addColorStop(0, '#3bc4ff');
  eg.addColorStop(1, '#b45bff');
  ctx.fillStyle = eg;
  ctx.fillRect(barX + 2, barY + 2, (barW - 4) * pct, barH - 4);
  // Üst parlama
  ctx.fillStyle = 'rgba(255,255,255,0.3)';
  ctx.fillRect(barX + 2, barY + 2, (barW - 4) * pct, 2);
  // Çerçeve (belirgin)
  ctx.strokeStyle = pct < 0.25 ? '#ff2e88' : '#b45bff';
  ctx.lineWidth = 2;
  ctx.strokeRect(barX, barY, barW, barH);
  // Yüzde
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 12px Orbitron';
  ctx.textAlign = 'right';
  ctx.fillText(`${Math.round(pct * 100)}%`, barX + barW - 6, barY + barH - 4);
  ctx.textAlign = 'start';

  // ===== POWER-UP ROZETLERİ (barın sağında, hizalı) =====
  let badgeX = barX + barW + 16;
  ctx.textAlign = 'left';
  ctx.font = 'bold 14px Orbitron';
  if (shieldActive) {
    ctx.fillStyle = '#00e5ff';
    const txt = `SHIELD ${Math.ceil(shieldTimer / 60)}s`;
    ctx.fillText(txt, badgeX, barY + barH - 3);
    badgeX += ctx.measureText(txt).width + 16;
  }
  if (magneticTimer > 0) {
    ctx.fillStyle = '#39ff14';
    const txt = `MAGNETIC ${Math.ceil(magneticTimer / 60)}s`;
    ctx.fillText(txt, badgeX, barY + barH - 3);
    badgeX += ctx.measureText(txt).width + 16;
  }
  if (speedBoostTimer > 0) {
    ctx.fillStyle = '#ffd700';
    const txt = `SPEED ${Math.ceil(speedBoostTimer / 60)}s`;
    ctx.fillText(txt, badgeX, barY + barH - 3);
  }
  ctx.textAlign = 'start';

  // Floating texts (oyun içi +N/-1 göstergeleri)
  for (let i = floats.length - 1; i >= 0; i--) {
    const f = floats[i];
    ctx.globalAlpha = f.life / 40;
    ctx.fillStyle = f.color;
    ctx.font = 'bold 16px Orbitron';
    ctx.shadowColor = f.color;
    ctx.shadowBlur = 8;
    ctx.fillText(f.text, f.x, f.y);
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
    f.y -= 1.2;
    f.life--;
    if (f.life <= 0) floats.splice(i, 1);
  }
  ctx.restore();
}

// Patlama parçacıklarını çiz
function drawParticles() {
  for (const p of particles) {
    const a = Math.max(0, p.life / p.maxLife);
    ctx.globalAlpha = a;
    ctx.fillStyle = p.color;
    ctx.shadowColor = p.color;
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * a, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;}

// Game logic is frame-counted (timers, speeds are "per frame at 60fps"). Run it on a fixed
// 60Hz timestep so 120/144Hz displays do not play the game at 2x speed.
const STEP_MS = 1000 / 60;
let lastFrameTime = 0;
let stepAcc = 0;

function loop(now) {
  const t = typeof now === 'number' ? now : performance.now();
  if (!lastFrameTime) lastFrameTime = t;
  stepAcc += Math.min(t - lastFrameTime, 100);   // cap after tab switches
  lastFrameTime = t;

  ctx.clearRect(0, 0, W, H);

  let steps = 0;
  while (stepAcc >= STEP_MS && steps < 4) {
    if (!levelComplete) update();
    stepAcc -= STEP_MS;
    steps++;
  }
  if (steps === 4) stepAcc = 0;

  drawBackground();
  drawItems();
  drawObstacles();
  drawCharacter();
  drawParticles();

  drawHUD();

  if (gameOver) {
    drawGameOver();
  } else if (levelComplete && level < MAX_LEVEL) {
    drawLevelComplete();
  } else if (levelComplete && level >= MAX_LEVEL) {
    drawWinScreen();
  }

  requestAnimationFrame(loop);
}

function drawLevelComplete() {
  // Overlay
  ctx.fillStyle = 'rgba(0,0,0,0.7)';
  ctx.fillRect(0, 0, W, H);

  // Panel
  const pw = 500, ph = 260;
  const px = (W - pw) / 2, py = (H - ph) / 2;
  ctx.fillStyle = '#1a0f30';
  ctx.fillRect(px, py, pw, ph);
  ctx.strokeStyle = '#3bc4ff';
  ctx.lineWidth = 3;
  ctx.shadowColor = '#3bc4ff';
  ctx.shadowBlur = 20;
  ctx.strokeRect(px, py, pw, ph);
  ctx.shadowBlur = 0;

  ctx.fillStyle = '#fff';
  ctx.font = 'bold 36px Orbitron';
  ctx.textAlign = 'center';
  ctx.fillText('LEVEL COMPLETE', W / 2, py + 80);
  ctx.font = '20px Orbitron';
  ctx.fillText(`GOLD: ${gold} / ${goldTarget}`, W / 2, py + 120);
  ctx.fillText(`ENERGY: ${Math.floor(energy)}/${energyMax}`, W / 2, py + 150);

  // NEXT butonu
  const bx = W / 2 - 90, by = py + 180, bw = 180, bh = 50;
  ctx.fillStyle = '#3bc4ff';
  ctx.fillRect(bx, by, bw, bh);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2;
  ctx.strokeRect(bx, by, bw, bh);
  ctx.fillStyle = '#000';
  ctx.font = 'bold 20px Orbitron';
  ctx.fillText('NEXT LEVEL', W / 2, by + 32);
  ctx.textAlign = 'start';
}

function drawWinScreen() {
  ctx.fillStyle = 'rgba(0,0,0,0.8)';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#ffd700';
  ctx.font = 'bold 48px Orbitron';
  ctx.textAlign = 'center';
  ctx.fillText('YOU WIN!', W / 2, H / 2 - 20);
  ctx.fillStyle = '#fff';
  ctx.font = '20px Orbitron';
  ctx.fillText('All levels complete!', W / 2, H / 2 + 30);
  ctx.textAlign = 'start';
}

// Profesyonel GAME OVER ekranı (RESTART butonu ile)
const restartBtn = { x: 0, y: 0, w: 220, h: 56, label: 'RESTART' };
function drawGameOver() {
  // Karartma
  ctx.fillStyle = 'rgba(5,2,15,0.82)';
  ctx.fillRect(0, 0, W, H);

  // Başlık (parlama)
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = 'bold 64px Orbitron';
  ctx.shadowColor = '#ff2e88';
  ctx.shadowBlur = 30;
  ctx.fillStyle = '#ff2e88';
  ctx.fillText('GAME OVER', W / 2, H / 2 - 90);
  ctx.restore();

  // Skor bilgisi
  ctx.fillStyle = '#fff';
  ctx.font = '22px Orbitron';
  ctx.textAlign = 'center';
  ctx.fillText(`LEVEL: ${level}    GOLD: ${gold}`, W / 2, H / 2 - 30);

  // RESTART butonu
  const bw = restartBtn.w, bh = restartBtn.h;
  const bx = W / 2 - bw / 2, by = H / 2 + 20;
  restartBtn.x = bx; restartBtn.y = by;
  ctx.save();
  const grd = ctx.createLinearGradient(bx, by, bx, by + bh);
  grd.addColorStop(0, '#3bc4ff');
  grd.addColorStop(1, '#1f7fd6');
  ctx.fillStyle = grd;
  ctx.shadowColor = '#3bc4ff';
  ctx.shadowBlur = 18;
  roundRect(ctx, bx, by, bw, bh, 12);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2;
  roundRect(ctx, bx, by, bw, bh, 12);
  ctx.stroke();
  ctx.fillStyle = '#04121f';
  ctx.font = 'bold 24px Orbitron';
  ctx.textAlign = 'center';
  ctx.fillText('RESTART', W / 2, by + bh / 2 + 8);
  ctx.textAlign = 'start';
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Oyunu baştan başlat (tüm state sıfırlanır)
function resetGame() {
  gold = 0;
  energy = energyMax;
  lives = 3;
  level = 1;
  goldTarget = 100;
  levelComplete = false;
  gameOver = false;
  gameRunning = true;
  scrollX = 0;
  magneticTimer = 0;
  shieldActive = false;
  shieldTimer = 0;
  speedBoostTimer = 0;
  hitStop = 0;
  character.x = W * 0.10;
  character.y = GROUND_Y;
  character.vy = 0;
  character.onGround = true;
  character.hitTimer = 0;
  character.hitRot = 0;
  character.invuln = 0;
  character.jumpBuffer = 0;
  character.coyoteTimer = 0;
  character.jumpPower = 0;
  spawnInitialItems();
}

function nextLevel() {
  level++;
  goldTarget = 100 * level;
  gold = 0;
  energy = energyMax;
  lives = Math.min(3, lives + 1);
  levelComplete = false;
  gameRunning = true;
  scrollX = 0;
  character.x = W * 0.10;
  character.y = GROUND_Y;
  character.vy = 0;
  character.onGround = true;
  // Power-up'lar seviye geçişinde SIFIRLANMALI (gerçekçi)
  magneticTimer = 0;
  shieldActive = false;
  shieldTimer = 0;
  speedBoostTimer = 0;
  hitStop = 0;
  character.hitTimer = 0;
  character.hitRot = 0;
  character.invuln = 0;
  character.jumpBuffer = 0;
  character.coyoteTimer = 0;
  character.jumpPower = 0;
  spawnInitialItems();
}
