(() => {
  'use strict';

  // ============ 常量 ============
  const TILE = 40, COLS = 15, ROWS = 13;
  const W = COLS * TILE, H = ROWS * TILE;
  const TANK = 34;
  const OFF = (TILE - TANK) / 2;

  const UP = 0, RIGHT = 1, DOWN = 2, LEFT = 3;
  const DX = [0, 1, 0, -1];
  const DY = [-1, 0, 1, 0];

  const T = { EMPTY: 0, BRICK: 1, STEEL: 2, WATER: 3, TREE: 4, BASE: 6 };

  const PLAYER_SPEED = 130;
  const BULLET_SPEED = 340;
  const MAX_ALIVE = 4;
  const SPAWN_POINTS = [{ c: 0, r: 0 }, { c: 7, r: 0 }, { c: 14, r: 0 }];
  const PLAYER_SPAWN = { c: 7, r: 12 };
  const BASE_POS = { c: 7, r: 11 };
  const POWERUP_TYPES = ['star', 'shield', 'life', 'bomb'];

  const MAPS = [
    [
      '...............',
      '...............',
      '...#...#...#...',
      '...%...%...%...',
      '.#.#.#.#.#.#.#.',
      '...............',
      '.@.....#.....@.',
      '...............',
      '...%...#...%...',
      '.......#.......',
      '.#.#.@###@.#.#.',
      '..@...#B#...@..',
      '...............',
    ],
    [
      '....@.....@....',
      '...............',
      '..~~~~~~~......',
      '..%....#....%..',
      '.#.#.#.#.#.#.#.',
      '...............',
      '.@...%...%...@.',
      '...............',
      '...%...#...%...',
      '.......#.......',
      '.#.#.@###@.#.#.',
      '..@...#B#...@..',
      '...............',
    ],
    [
      '...#...#...#...',
      '...............',
      '..@..~~~..@....',
      '.%.#...#.#.%...',
      '.#.@.#.#.#.@.#.',
      '...............',
      '..~~~~~........',
      '...%.#.%.......',
      '..#.....#....#.',
      '.......#.......',
      '.@.@.@###@.@.@.',
      '..@...#B#...@..',
      '...............',
    ],
  ];

  // ============ DOM ============
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const scoreEl = document.getElementById('score');
  const livesEl = document.getElementById('lives');
  const levelEl = document.getElementById('level');
  const enemiesEl = document.getElementById('enemies');
  const overlay = document.getElementById('overlay');
  const overlayTitle = document.getElementById('overlay-title');
  const overlayText = document.getElementById('overlay-text');
  const startBtn = document.getElementById('start-btn');

  // ============ 游戏状态 ============
  let state = 'menu';
  let map = [];
  let level = 1;
  let score = 0;
  let lives = 3;
  let firePower = 0;
  let shieldTimer = 0;
  let player = null;
  let enemies = [];
  let bullets = [];
  let particles = [];
  let powerups = [];
  let enemiesToSpawn = 0;
  let aliveEnemies = 0;
  let spawnTimer = 0;
  let baseDead = false;
  let baseDeadTimer = 0;
  let levelClearTimer = 0;
  let time = 0;

  const keys = { up: false, down: false, left: false, right: false, fire: false };

  // ============ 音效 ============
  let actx = null;
  function audio() {
    if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} }
    if (actx && actx.state === 'suspended') actx.resume();
    return actx;
  }
  function beep(freq, dur, type, vol) {
    const a = audio(); if (!a) return;
    try {
      const o = a.createOscillator();
      const g = a.createGain();
      o.type = type || 'square';
      o.frequency.value = freq;
      g.gain.value = vol || 0.05;
      g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
      o.connect(g); g.connect(a.destination);
      o.start(); o.stop(a.currentTime + dur);
    } catch (e) {}
  }
  function noise(dur, vol) {
    const a = audio(); if (!a) return;
    try {
      const buf = a.createBuffer(1, Math.floor(a.sampleRate * dur), a.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
      const src = a.createBufferSource(); src.buffer = buf;
      const g = a.createGain(); g.gain.value = vol || 0.1;
      src.connect(g); g.connect(a.destination); src.start();
    } catch (e) {}
  }
  const sfx = {
    shoot() { beep(760, 0.08, 'square', 0.04); },
    hit() { beep(190, 0.1, 'sawtooth', 0.06); },
    boom() { noise(0.35, 0.18); beep(120, 0.25, 'triangle', 0.08); },
    brick() { noise(0.08, 0.05); },
    power() { beep(660, 0.1, 'square', 0.06); setTimeout(() => beep(880, 0.12, 'square', 0.06), 80); },
  };

  // ============ 工具函数 ============
  function rand(min, max) { return min + Math.random() * (max - min); }
  function randInt(min, max) { return Math.floor(rand(min, max + 1)); }
  function rectsOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
  }
  function tileAt(c, r) {
    if (c < 0 || r < 0 || c >= COLS || r >= ROWS) return T.STEEL;
    return map[r][c];
  }
  function isSolidTile(t) {
    return t === T.BRICK || t === T.STEEL || t === T.WATER || t === T.BASE;
  }
  function rectHitsSolid(x, y, w, h) {
    const c0 = Math.floor(x / TILE), r0 = Math.floor(y / TILE);
    const c1 = Math.floor((x + w - 1) / TILE), r1 = Math.floor((y + h - 1) / TILE);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (isSolidTile(tileAt(c, r))) return true;
      }
    }
    return false;
  }
  function allTanks() {
    const t = [];
    if (player) t.push(player);
    for (const e of enemies) t.push(e);
    return t;
  }
  function canOccupy(self, x, y) {
    if (rectHitsSolid(x, y, TANK, TANK)) return false;
    for (const o of allTanks()) {
      if (o === self) continue;
      if (rectsOverlap(x, y, TANK, TANK, o.x, o.y, TANK, TANK)) return false;
    }
    return true;
  }
  function cx(t) { return t.x + TANK / 2; }
  function cy(t) { return t.y + TANK / 2; }
  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const r = Math.max(0, Math.min(255, (n >> 16) + amt));
    const g = Math.max(0, Math.min(255, ((n >> 8) & 0xff) + amt));
    const b = Math.max(0, Math.min(255, (n & 0xff) + amt));
    return `rgb(${r},${g},${b})`;
  }

  // ============ 移动 ============
  function moveTank(t, dt) {
    const speed = t.speed * dt;
    if (t.dir === LEFT || t.dir === RIGHT) {
      const targetY = Math.round((t.y - OFF) / TILE) * TILE + OFF;
      if (Math.abs(targetY - t.y) > 0.01) {
        const step = Math.sign(targetY - t.y) * Math.min(Math.abs(targetY - t.y), speed);
        if (canOccupy(t, t.x, t.y + step)) t.y += step;
        return true;
      }
    } else {
      const targetX = Math.round((t.x - OFF) / TILE) * TILE + OFF;
      if (Math.abs(targetX - t.x) > 0.01) {
        const step = Math.sign(targetX - t.x) * Math.min(Math.abs(targetX - t.x), speed);
        if (canOccupy(t, t.x + step, t.y)) t.x += step;
        return true;
      }
    }
    const nx = t.x + DX[t.dir] * speed;
    const ny = t.y + DY[t.dir] * speed;
    if (canOccupy(t, nx, ny)) {
      t.x = nx; t.y = ny;
      return true;
    }
    return false;
  }

  // ============ 开火 ============
  function fire(t) {
    if (t.cool > 0) return;
    if (t.type === 'player') t.cool = 0.28;
    else { t.fireRate = rand(0.9, 2.4); t.cool = t.fireRate; }

    const speed = t.bulletSpeed || BULLET_SPEED;
    const power = t.type === 'player' ? firePower : 0;
    const count = power >= 2 ? 2 : 1;
    const bx = cx(t) + DX[t.dir] * (TANK / 2 + 6);
    const by = cy(t) + DY[t.dir] * (TANK / 2 + 6);

    for (let i = 0; i < count; i++) {
      let ox = bx, oy = by;
      if (count === 2) {
        const off = (i === 0 ? -1 : 1) * 5;
        if (t.dir === UP || t.dir === DOWN) ox += off; else oy += off;
      }
      bullets.push({ x: ox, y: oy, dir: t.dir, owner: t.type, speed, power });
    }
    if (t.type === 'player') sfx.shoot();
  }

  // ============ 敌人 ============
  function pickEnemyType() {
    const r = Math.random();
    if (r < 0.55) return { speed: 65, hp: 1, fireRate: 1.6, score: 100, color: '#b9c2cc' }; // 普通
    if (r < 0.75) return { speed: 95, hp: 1, fireRate: 1.4, score: 200, color: '#7fae7f' }; // 快速
    if (r < 0.90) return { speed: 60, hp: 1, fireRate: 0.9, score: 300, color: '#d2b14a' }; // 火力
    return { speed: 52, hp: 2, fireRate: 1.8, score: 400, color: '#c95050' };               // 装甲
  }
  function spawnEnemy() {
    const points = SPAWN_POINTS.filter(p => {
      const x = p.c * TILE + OFF, y = p.r * TILE + OFF;
      return canOccupy(null, x, y);
    });
    if (points.length === 0) return;
    const p = points[randInt(0, points.length - 1)];
    const type = pickEnemyType();
    enemies.push({
      x: p.c * TILE + OFF, y: p.r * TILE + OFF,
      dir: DOWN, speed: type.speed, color: type.color,
      hp: type.hp, fireRate: type.fireRate, cool: rand(0.5, 1.5),
      aiTimer: rand(0.3, 1.0), flash: 0, dead: false,
      type: 'enemy', score: type.score,
    });
    enemiesToSpawn--;
    aliveEnemies++;
    spawnParticles(p.c * TILE + TILE / 2, p.r * TILE + TILE / 2, '#ffffff', 12);
  }
  function chooseDir(e) {
    if (Math.random() < 0.55) {
      const target = (Math.random() < 0.3 && !baseDead)
        ? { x: BASE_POS.c * TILE + OFF, y: BASE_POS.r * TILE + OFF }
        : player;
      if (target) {
        const dx = target.x - e.x, dy = target.y - e.y;
        e.dir = Math.abs(dx) > Math.abs(dy)
          ? (dx > 0 ? RIGHT : LEFT)
          : (dy > 0 ? DOWN : UP);
      }
    } else {
      e.dir = randInt(0, 3);
    }
  }

  // ============ 伤害 ============
  function damageEnemy(e) {
    e.hp--;
    if (e.hp > 0) { e.flash = 0.15; sfx.hit(); return; }
    e.dead = true;
    aliveEnemies--;
    score += e.score || 100;
    spawnParticles(cx(e), cy(e), e.color, 24);
    sfx.boom();
    if (Math.random() < 0.25) {
      powerups.push({ x: cx(e), y: cy(e), type: POWERUP_TYPES[randInt(0, 3)], t: 0 });
    }
    spawnTimer = Math.min(spawnTimer, 0.3);
  }
  function damagePlayer() {
    spawnParticles(cx(player), cy(player), '#ffd54a', 26);
    sfx.boom();
    lives--;
    if (lives <= 0) { gameOver(); return; }
    respawnPlayer();
  }
  function respawnPlayer() {
    player.x = PLAYER_SPAWN.c * TILE + OFF;
    player.y = PLAYER_SPAWN.r * TILE + OFF;
    player.dir = UP;
    player.cool = 0;
    player.flash = 3;
    firePower = 0;
    bullets = bullets.filter(b => b.owner === 'player');
  }
  function destroyBase() {
    if (baseDead) return;
    baseDead = true;
    baseDeadTimer = 1.2;
    spawnParticles(BASE_POS.c * TILE + TILE / 2, BASE_POS.r * TILE + TILE / 2, '#ffd54a', 30);
    sfx.boom();
  }

  // ============ 道具 ============
  function applyPowerup(type) {
    sfx.power();
    if (type === 'star') firePower = Math.min(3, firePower + 1);
    else if (type === 'shield') shieldTimer = 10;
    else if (type === 'life') lives = Math.min(5, lives + 1);
    else if (type === 'bomb') {
      for (const e of enemies) {
        if (e.dead) continue;
        e.dead = true;
        aliveEnemies--;
        score += 100;
        spawnParticles(cx(e), cy(e), e.color, 20);
      }
      sfx.boom();
    }
  }

  // ============ 粒子 ============
  function spawnParticles(x, y, color, n) {
    for (let i = 0; i < n; i++) {
      particles.push({
        x, y,
        vx: rand(-120, 120), vy: rand(-120, 120),
        life: rand(0.3, 0.8), t: 0, color, size: rand(2, 5),
      });
    }
  }
  function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.t += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.t >= p.life) particles.splice(i, 1);
    }
  }

  // ============ 关卡 / 状态 ============
  function loadLevel(lv) {
    const src = MAPS[(lv - 1) % MAPS.length];
    map = src.map(row => row.split('').map(ch => {
      switch (ch) {
        case '#': return T.BRICK;
        case '@': return T.STEEL;
        case '~': return T.WATER;
        case '%': return T.TREE;
        case 'B': return T.BASE;
        default: return T.EMPTY;
      }
    }));
    baseDead = false;
    baseDeadTimer = 0;
    enemies = [];
    bullets = [];
    powerups = [];
    particles = [];
    firePower = 0;
    shieldTimer = 0;
    enemiesToSpawn = Math.min(10 + lv * 2, 30);
    aliveEnemies = 0;
    spawnTimer = 0.4;
    player = {
      x: PLAYER_SPAWN.c * TILE + OFF, y: PLAYER_SPAWN.r * TILE + OFF,
      dir: UP, speed: PLAYER_SPEED, cool: 0, flash: 2, type: 'player',
    };
  }
  function startGame() {
    score = 0; lives = 3; level = 1;
    loadLevel(1);
    state = 'playing';
    hideOverlay();
    updateHUD();
  }
  function nextLevel() {
    level++;
    loadLevel(level);
    state = 'playing';
    hideOverlay();
  }
  function levelClear() {
    state = 'levelclear';
    levelClearTimer = 1.8;
    showOverlay(`第 ${level} 关完成`, `当前得分：${score}`, null);
  }
  function gameOver() {
    state = 'gameover';
    showOverlay('游戏结束', `本局得分：${score}　到达关卡：${level}`, '再来一局');
  }
  function togglePause() {
    if (state === 'playing') {
      state = 'paused';
      showOverlay('已暂停', '按 P 键继续', null);
    } else if (state === 'paused') {
      state = 'playing';
      hideOverlay();
    }
  }
  function updateHUD() {
    scoreEl.textContent = score;
    livesEl.textContent = lives;
    levelEl.textContent = level;
    enemiesEl.textContent = enemiesToSpawn + aliveEnemies;
  }
  function showOverlay(title, text, btn) {
    overlayTitle.textContent = title;
    overlayText.textContent = text || '';
    if (btn) { startBtn.textContent = btn; startBtn.style.display = ''; }
    else { startBtn.style.display = 'none'; }
    overlay.classList.remove('hidden');
  }
  function hideOverlay() {
    overlay.classList.add('hidden');
  }

  // ============ 更新 ============
  function updatePlayer(dt) {
    if (!player) return;
    if (player.cool > 0) player.cool -= dt;
    if (player.flash > 0) player.flash -= dt;
    if (shieldTimer > 0) shieldTimer -= dt;

    if (keys.up) player.dir = UP;
    else if (keys.down) player.dir = DOWN;
    else if (keys.left) player.dir = LEFT;
    else if (keys.right) player.dir = RIGHT;

    if (keys.up || keys.down || keys.left || keys.right) moveTank(player, dt);
    if (keys.fire) fire(player);
  }
  function updateEnemies(dt) {
    for (const e of enemies) {
      if (e.cool > 0) e.cool -= dt;
      if (e.flash > 0) e.flash -= dt;
      e.aiTimer -= dt;
      if (e.aiTimer <= 0) {
        chooseDir(e);
        e.aiTimer = rand(0.5, 1.5);
      }
      if (!moveTank(e, dt)) e.aiTimer = 0;
      if (e.cool <= 0) fire(e);
    }
  }
  function updateBullets(dt) {
    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      b.x += DX[b.dir] * b.speed * dt;
      b.y += DY[b.dir] * b.speed * dt;

      if (b.x < -10 || b.y < -10 || b.x > W + 10 || b.y > H + 10) {
        bullets.splice(i, 1); continue;
      }

      const c = Math.floor(b.x / TILE), r = Math.floor(b.y / TILE);
      const tt = tileAt(c, r);
      if (tt === T.BRICK) {
        map[r][c] = T.EMPTY;
        spawnParticles(b.x, b.y, '#b06a3f', 8);
        sfx.brick();
        bullets.splice(i, 1); continue;
      } else if (tt === T.STEEL) {
        if (b.power >= 3) { map[r][c] = T.EMPTY; spawnParticles(b.x, b.y, '#cfd6de', 8); }
        else spawnParticles(b.x, b.y, '#cfd6de', 3);
        sfx.hit();
        bullets.splice(i, 1); continue;
      } else if (tt === T.BASE) {
        destroyBase();
        bullets.splice(i, 1); continue;
      }

      let hit = false;
      if (b.owner === 'player') {
        for (const e of enemies) {
          if (e.dead) continue;
          if (rectsOverlap(b.x - 3, b.y - 3, 6, 6, e.x, e.y, TANK, TANK)) {
            damageEnemy(e); hit = true; break;
          }
        }
      } else if (player) {
        if (rectsOverlap(b.x - 3, b.y - 3, 6, 6, player.x, player.y, TANK, TANK)) {
          hit = true;
          if (!(shieldTimer > 0 || player.flash > 0)) damagePlayer();
        }
      }
      if (hit) bullets.splice(i, 1);
    }
  }
  function updatePowerups(dt) {
    for (let i = powerups.length - 1; i >= 0; i--) {
      const p = powerups[i];
      p.t += dt;
      if (p.t > 12) { powerups.splice(i, 1); continue; }
      if (player && rectsOverlap(player.x, player.y, TANK, TANK, p.x - 14, p.y - 14, 28, 28)) {
        applyPowerup(p.type);
        powerups.splice(i, 1);
      }
    }
  }
  function updateSpawning(dt) {
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnTimer = 0.9;
      if (enemiesToSpawn > 0 && aliveEnemies < MAX_ALIVE) spawnEnemy();
    }
  }
  function update(dt) {
    if (state === 'playing') {
      updatePlayer(dt);
      updateEnemies(dt);
      updateBullets(dt);
      updatePowerups(dt);
      updateSpawning(dt);
      enemies = enemies.filter(e => !e.dead);
      if (baseDead) {
        baseDeadTimer -= dt;
        if (baseDeadTimer <= 0) gameOver();
      } else if (enemiesToSpawn === 0 && aliveEnemies === 0) {
        levelClear();
      }
    } else if (state === 'levelclear') {
      levelClearTimer -= dt;
      if (levelClearTimer <= 0) nextLevel();
    }
    updateParticles(dt);
    updateHUD();
  }

  // ============ 渲染 ============
  function render(time) {
    ctx.clearRect(0, 0, W, H);
    drawGround();
    drawTiles(time);
    drawBase();
    drawPowerups(time);
    drawTanks(time);
    drawBullets();
    drawTrees(time);
    drawParticles();
  }
  function drawGround() {
    ctx.fillStyle = '#14141c';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(255,255,255,0.03)';
    ctx.lineWidth = 1;
    for (let c = 1; c < COLS; c++) {
      ctx.beginPath(); ctx.moveTo(c * TILE, 0); ctx.lineTo(c * TILE, H); ctx.stroke();
    }
    for (let r = 1; r < ROWS; r++) {
      ctx.beginPath(); ctx.moveTo(0, r * TILE); ctx.lineTo(W, r * TILE); ctx.stroke();
    }
  }
  function drawTiles(time) {
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const t = map[r][c];
        const x = c * TILE, y = r * TILE;
        if (t === T.BRICK) drawBrick(x, y);
        else if (t === T.STEEL) drawSteel(x, y);
        else if (t === T.WATER) drawWater(x, y, time);
      }
    }
  }
  function drawBrick(x, y) {
    ctx.fillStyle = '#8a4b2f';
    ctx.fillRect(x, y, TILE, TILE);
    ctx.strokeStyle = '#5e2f1b';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
    ctx.beginPath();
    ctx.moveTo(x, y + TILE / 2); ctx.lineTo(x + TILE, y + TILE / 2);
    ctx.moveTo(x + TILE / 4, y); ctx.lineTo(x + TILE / 4, y + TILE / 2);
    ctx.moveTo(x + TILE / 2, y + TILE / 2); ctx.lineTo(x + TILE / 2, y + TILE);
    ctx.moveTo(x + 3 * TILE / 4, y); ctx.lineTo(x + 3 * TILE / 4, y + TILE / 2);
    ctx.stroke();
  }
  function drawSteel(x, y) {
    ctx.fillStyle = '#aab2bc';
    ctx.fillRect(x, y, TILE, TILE);
    ctx.fillStyle = '#7f8791';
    ctx.fillRect(x + 3, y + 3, TILE - 6, TILE - 6);
    ctx.fillStyle = '#d6dce4';
    ctx.fillRect(x + 7, y + 7, TILE - 14, TILE - 14);
  }
  function drawWater(x, y, time) {
    ctx.fillStyle = '#2a5db0';
    ctx.fillRect(x, y, TILE, TILE);
    ctx.fillStyle = '#4a8ad4';
    const w = (Math.sin(time * 3 + x + y) + 1) / 2;
    ctx.fillRect(x, y + 8 + w * 5, TILE, 3);
    ctx.fillRect(x, y + 22 - w * 5, TILE, 3);
  }
  function drawBase() {
    const x = BASE_POS.c * TILE, y = BASE_POS.r * TILE;
    ctx.fillStyle = '#14141c';
    ctx.fillRect(x, y, TILE, TILE);
    if (baseDead) {
      ctx.fillStyle = '#55555f';
      ctx.fillRect(x, y, TILE, TILE);
      ctx.fillStyle = '#33333b';
      ctx.font = '26px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('✕', x + TILE / 2, y + TILE / 2);
      return;
    }
    ctx.fillStyle = '#ffd54a';
    ctx.fillRect(x + TILE / 2 - 2, y + 6, 4, TILE - 12);
    ctx.fillStyle = '#e5484d';
    ctx.beginPath();
    ctx.moveTo(x + TILE / 2 + 2, y + 6);
    ctx.lineTo(x + TILE - 8, y + 13);
    ctx.lineTo(x + TILE / 2 + 2, y + 21);
    ctx.closePath();
    ctx.fill();
    drawStar(x + TILE - 12, y + 13, 5, 4, 2, '#ffffff');
  }
  function drawStar(cx, cy, spikes, outerR, innerR, color) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    ctx.rotate(-Math.PI / 2);
    for (let i = 0; i < spikes; i++) {
      const a = (i * Math.PI * 2) / spikes;
      const a2 = a + Math.PI / spikes;
      ctx.lineTo(Math.cos(a) * outerR, Math.sin(a) * outerR);
      ctx.lineTo(Math.cos(a2) * innerR, Math.sin(a2) * innerR);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }
  function drawPowerups(time) {
    for (const p of powerups) {
      const blink = Math.floor(time * 6) % 2 === 0;
      ctx.globalAlpha = blink ? 1 : 0.5;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(p.x - 16, p.y - 16, 32, 32);
      ctx.strokeStyle = '#ffffff';
      ctx.strokeRect(p.x - 16.5, p.y - 16.5, 33, 33);
      ctx.font = '20px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      let glyph = '★', color = '#ffd54a';
      if (p.type === 'shield') { glyph = '◆'; color = '#6fd3ff'; }
      else if (p.type === 'life') { glyph = '♥'; color = '#5be07a'; }
      else if (p.type === 'bomb') { glyph = '●'; color = '#ff6b6b'; }
      ctx.fillStyle = color;
      ctx.fillText(glyph, p.x, p.y + 1);
      ctx.globalAlpha = 1;
    }
  }
  function drawTanks(time) {
    if (player) drawTank(player, time);
    for (const e of enemies) drawTank(e, time);
  }
  function drawTank(t, time) {
    ctx.save();
    ctx.translate(cx(t), cy(t));
    ctx.rotate(t.dir * Math.PI / 2);
    const s = TANK;
    ctx.fillStyle = '#3a3a44';
    ctx.fillRect(-s / 2, -s / 2, s * 0.22, s);
    ctx.fillRect(s / 2 - s * 0.22, -s / 2, s * 0.22, s);
    ctx.fillStyle = '#23232b';
    for (let i = 0; i < 5; i++) {
      const ty = -s / 2 + 4 + i * ((s - 8) / 4);
      ctx.fillRect(-s / 2 + 2, ty, s * 0.22 - 4, 2);
      ctx.fillRect(s / 2 - s * 0.22 + 2, ty, s * 0.22 - 4, 2);
    }
    const body = t.color || '#ffd54a';
    ctx.fillStyle = t.flash > 0 ? '#ffffff' : body;
    ctx.fillRect(-s * 0.30, -s * 0.42, s * 0.60, s * 0.84);
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.strokeRect(-s * 0.30, -s * 0.42, s * 0.60, s * 0.84);
    ctx.fillStyle = t.flash > 0 ? '#ffffff' : shade(body, -22);
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#23232b';
    ctx.fillRect(-s * 0.07, -s * 0.62, s * 0.14, s * 0.34);
    ctx.fillStyle = '#111111';
    ctx.fillRect(-s * 0.09, -s * 0.62, s * 0.18, s * 0.06);
    ctx.restore();

    if (t.type === 'player' && (shieldTimer > 0 || t.flash > 0)) {
      if (Math.floor(time * 10) % 2 === 0) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx(t), cy(t), s * 0.62, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(110,211,255,0.9)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }
    }
  }
  function drawBullets() {
    for (const b of bullets) {
      ctx.fillStyle = b.owner === 'player' ? '#ffffff' : '#ff6b6b';
      ctx.fillRect(b.x - 2, b.y - 2, 5, 5);
    }
  }
  function drawTrees(time) {
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (map[r][c] !== T.TREE) continue;
        const x = c * TILE, y = r * TILE;
        ctx.globalAlpha = 0.8;
        ctx.fillStyle = '#3d8b37';
        ctx.fillRect(x, y, TILE, TILE);
        ctx.fillStyle = '#2f6f2b';
        ctx.beginPath();
        ctx.arc(x + TILE * 0.3, y + TILE * 0.35, TILE * 0.22, 0, Math.PI * 2);
        ctx.arc(x + TILE * 0.7, y + TILE * 0.3, TILE * 0.20, 0, Math.PI * 2);
        ctx.arc(x + TILE * 0.5, y + TILE * 0.65, TILE * 0.26, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
  }
  function drawParticles() {
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, 1 - p.t / p.life);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  // ============ 输入 ============
  const KEYMAP = {
    ArrowUp: 'up', KeyW: 'up',
    ArrowDown: 'down', KeyS: 'down',
    ArrowLeft: 'left', KeyA: 'left',
    ArrowRight: 'right', KeyD: 'right',
    Space: 'fire', KeyJ: 'fire',
  };
  window.addEventListener('keydown', (e) => {
    if (KEYMAP[e.code]) { keys[KEYMAP[e.code]] = true; e.preventDefault(); return; }
    if (e.code === 'KeyP' || e.code === 'Escape') { togglePause(); return; }
    if (e.code === 'Enter' && (state === 'menu' || state === 'gameover')) startGame();
  });
  window.addEventListener('keyup', (e) => {
    if (KEYMAP[e.code]) keys[KEYMAP[e.code]] = false;
  });
  window.addEventListener('blur', () => {
    keys.up = keys.down = keys.left = keys.right = keys.fire = false;
  });

  startBtn.addEventListener('click', () => { audio(); startGame(); });

  function bindTouch(sel, action) {
    const el = document.querySelector(sel);
    if (!el) return;
    const press = (on) => {
      if (action === 'fire') keys.fire = on;
      else keys[action] = on;
      if (on) audio();
    };
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); press(true); });
    el.addEventListener('pointerup', (e) => { e.preventDefault(); press(false); });
    el.addEventListener('pointerleave', () => press(false));
    el.addEventListener('pointercancel', () => press(false));
  }
  bindTouch('[data-dir="0"]', 'up');
  bindTouch('[data-dir="1"]', 'right');
  bindTouch('[data-dir="2"]', 'down');
  bindTouch('[data-dir="3"]', 'left');
  bindTouch('#fire-btn', 'fire');

  // ============ 主循环 ============
  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.05) dt = 0.05;
    time += dt;
    update(dt);
    render(time);
  }

  function init() {
    map = MAPS[0].map(row => row.split('').map(() => T.EMPTY));
    showOverlay('坦克大战', '保护你的基地（旗帜），消灭所有敌方坦克。\n移动：WASD / 方向键　射击：空格 / J　暂停：P', '开始游戏');
    updateHUD();
    requestAnimationFrame(frame);
  }
  init();
})();
