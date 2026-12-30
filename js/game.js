"use strict";
/* ============ game.js — game flow: waves, player, shooting, input ============ */

const keys = Object.create(null);
let mouseDown = false;

function hurtPlayer(dmg) {
  S.hp -= dmg; S.shake = Math.max(S.shake, 0.35); sfx.hurt();
  flashDamage();
  if (S.hp <= 0) { S.hp = 0; S.state = 'dead'; releasePointer(); showScreen('dead'); }
}

/*
 * Mouse-look: track yaw/pitch with 32-bit accumulators so the raw deltas
 * can be any size, then wrap them into a canonical range every frame.
 * A huge delta (pointer-lock glitches feed in wild movementX/Y on some
 * setups, especially while the window is being moved/resized) used to
 * leave yaw at ±1e15+, where float precision makes cos/sin garbage and
 * the whole world shears, skews and "shrinks" while turning/moving.
 * (yawAcc/pitchAcc are declared in util.js; reset in state.js.)
 */

/* --- pointer lock (modern browsers return a promise; swallow rejections) --- */
function requestPointer() {
  try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (e) {}
}
function releasePointer() {
  if (document.pointerLockElement) document.exitPointerLock();
}

function startGame() {
  audio(); startDrone();
  if (S.state === 'dead' || S.state === 'title') { resetGame(); startWave(1); }
  S.state = 'play';
  showScreen('none');
  requestPointer();
}

function togglePause() {
  if (S.state === 'play') { S.state = 'pause'; showScreen('pause'); }
  else if (S.state === 'pause') { S.state = 'play'; showScreen('none'); requestPointer(); }
}

function setWeap(i) {
  if (S.weap === i) return;
  S.weap = i; S.recoil = Math.max(S.recoil, 0.5); sfx.swap();
}
function resetTrigger() { mouseDown = false; for (const w of WEAPONS) w._held = false; }

/* --- waves --- */
function startWave(n) {
  S.wave = n;
  S.toSpawn = []; S.spawnT = 0.5;
  const q = S.toSpawn;
  if (n % 5 === 0) {
    q.push('boss'); sfx.boss();
    banner('⚠ OVERCUBE INBOUND ⚠', 2200, '#ff2d78');
  } else {
    banner('WAVE ' + n, 1600); sfx.wave();
  }
  const add = (t, c) => { for (let i = 0; i < c; i++) q.push(t); };
  add('chaser', 4 + n * 2);
  if (n >= 2) add('fly', n);
  if (n >= 3) add('shooter', (n / 2) | 0);
  if (n >= 4) add('splitter', (n / 3) | 0);
  // shuffle, keep boss first
  for (let i = q.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [q[i], q[j]] = [q[j], q[i]]; }
  if (n % 5 === 0) { const bi = q.indexOf('boss'); q.splice(bi, 1); q.unshift('boss'); }
}

function tryDash() {
  if (S.dashCd > 0 || S.dashT > 0) return;
  let [mx, mz] = moveDir();
  if (!mx && !mz) { [mx, mz] = facing(); }
  S.dashT = DASH.time; S.dashCd = DASH.cd; S.dashDirX = mx; S.dashDirZ = mz;
  sfx.dash();
}

/* yaw-relative direction helpers */
function facing() { return [-Math.sin(S.yaw), -Math.cos(S.yaw)]; }   // forward
function rightward() { return [Math.cos(S.yaw), -Math.sin(S.yaw)]; }  // right

function moveDir() {
  const [fx, fz] = facing(), [rx, rz] = rightward();
  let mx = 0, mz = 0;
  if (keys['KeyW']) { mx += fx; mz += fz; }
  if (keys['KeyS']) { mx -= fx; mz -= fz; }
  if (keys['KeyD']) { mx += rx; mz += rz; }
  if (keys['KeyA']) { mx -= rx; mz -= rz; }
  const ml = Math.hypot(mx, mz);
  return ml > 0 ? [mx / ml, mz / ml] : [0, 0];
}

/* --- shooting --- */
function shoot() {
  const W = WEAPONS[S.weap];
  S.fireT = W.rate; S.recoil = 1; S.flashAmt = 1;
  if (!W.auto) W._held = true;
  if (S.ammo[S.weap] !== Infinity) S.ammo[S.weap]--;
  const [rx, rz] = rightward();
  for (let i = 0; i < W.pellets; i++) {
    const yawOff = (Math.random() - 0.5) * 2 * W.spread + (W.pellets > 1 ? (i / (W.pellets - 1) - 0.5) * W.spread : 0);
    const pitchOff = (Math.random() - 0.5) * 2 * W.spread;
    const ya = S.yaw + yawOff, pa = S.pitch + pitchOff + S.recoil * W.kick * 0.012;
    const cp = Math.cos(pa);
    const dx = -Math.sin(ya) * cp, dy = Math.sin(pa), dz = -Math.cos(ya) * cp;
    S.bullets.push({ x: S.px + dx * 0.6 + rx * 0.15, y: S.py - 0.1, z: S.pz + dz * 0.6 + rz * 0.15,
      vx: dx * W.speed, vy: dy * W.speed, vz: dz * W.speed,
      life: W.pierce ? 2.2 : 1.4, size: W.size, col: W.col, dmg: W.dmg, pierce: !!W.pierce, hit: null });
  }
  const [fx, fz] = facing();
  spawnParts(S.px + fx * 0.9, S.py - 0.15, S.pz + fz * 0.9, [1, 0.9, 0.3], W.pellets > 1 ? 6 : 2, 3);
  FIRE_SFX[S.weap]();
  if (S.ammo[S.weap] === 0) popup('AMMO EMPTY', S.px, S.py, S.pz, '#ff5c5c');
}

/* --- per-frame gameplay update (dt only; rendering/HUD lives in render.js) --- */
function update(dt) {
  /* --- normalize camera angles (see mouse-look note in game.js) --- */
  yawAcc = normYaw(yawAcc);
  S.yaw = yawAcc;
  S.pitch = pitchAcc = clamp(pitchAcc, -1.45, 1.45);

  /* --- player movement --- */
  const [mx, mz] = moveDir();
  if (mx || mz) S.bob += dt * 10;
  let vx = mx * PLAYER.speed, vz = mz * PLAYER.speed;
  if (S.dashT > 0) {
    S.dashT -= dt;
    vx = S.dashDirX * DASH.speed; vz = S.dashDirZ * DASH.speed;
    if (Math.random() < 0.7) S.parts.push({ x: S.px, y: S.py - 0.6, z: S.pz,
      vx: (Math.random() - 0.5), vy: 0.5, vz: (Math.random() - 0.5),
      life: 0.3, s: 0.2, col: [0.5, 0.9, 1] });
  }
  S.dashCd = Math.max(0, S.dashCd - dt);

  const pp = { x: S.px + vx * dt, z: S.pz + vz * dt };
  pp.x = clamp(pp.x, -ARENA + 1, ARENA - 1);
  pp.z = clamp(pp.z, -ARENA + 1, ARENA - 1);
  pushOutPillar(pp, 0.6);
  S.px = pp.x; S.pz = pp.z;

  if (keys['Space'] && S.py <= PLAYER.height + 0.01) S.vy = PLAYER.jumpVel;
  S.vy -= PLAYER.gravity * dt; S.py += S.vy * dt;
  if (S.py < PLAYER.height) { S.py = PLAYER.height; S.vy = 0; }

  /* --- shooting --- */
  S.fireT -= dt;
  S.recoil = Math.max(0, S.recoil - dt * 4);
  S.flashAmt = Math.max(0, S.flashAmt - dt * 14);
  const W = WEAPONS[S.weap];
  if (mouseDown && !W._held && S.fireT <= 0) {
    if (S.ammo[S.weap] > 0) shoot();
    else { sfx.empty(); S.fireT = 0.3; }
  }

  /* --- entities --- */
  updatePlayerBullets(dt);
  updateEnemies(dt);
  updateEnemyBullets(dt);
  updatePickups(dt);
  updateParticles(dt);

  /* --- spawning & waves --- */
  if (S.toSpawn.length > 0) {
    S.spawnT -= dt;
    if (S.spawnT <= 0 && S.enemies.length < 26) {
      S.spawnT = 0.45;
      spawnEnemy(S.toSpawn.shift());
    }
  } else if (S.enemies.length === 0) {
    S.hp = Math.min(PLAYER.maxHp, S.hp + 15);
    S.ammo[1] = Math.min(PICKUP.maxShell, S.ammo[1] + 4);
    S.ammo[2] = Math.min(PICKUP.maxCell, S.ammo[2] + 2);
    startWave(S.wave + 1);
  }

  /* --- combo timer --- */
  if (S.comboT > 0) { S.comboT -= dt; if (S.comboT <= 0) S.combo = 0; }

  S.shake = Math.max(0, S.shake - dt);
}

/* ============================== INPUT ============================== */
screenEl.addEventListener('click', () => { resetTrigger(); if (S.state === 'play') return; startGame(); });

document.addEventListener('keydown', e => {
  keys[e.code] = true;
  if (e.code === 'Space') e.preventDefault(); // no page scroll on jump
  if (e.repeat) return;
  if (e.code === 'KeyR' && S.state === 'dead') startGame();
  if (e.code === 'KeyP' && (S.state === 'play' || S.state === 'pause')) togglePause();
  if (e.code === 'KeyF') { PIX = PIX === 1 ? 2 : (PIX === 2 ? 3 : 1); resize(); }
  if (e.code === 'KeyM' && modelsReady) { activeModel = (activeModel + 1) % modelCount; banner(MODEL_LABEL[activeModel % MODEL_LABEL.length], 1200, '#37f6ff'); }
  if (S.state === 'play') {
    if (e.code === 'Digit1') setWeap(0);
    if (e.code === 'Digit2') setWeap(1);
    if (e.code === 'Digit3') setWeap(2);
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') tryDash();
  }
});
document.addEventListener('keyup', e => keys[e.code] = false);

/* clear held keys + trigger when the window loses focus (fixes stuck input) */
window.addEventListener('blur', () => {
  for (const k in keys) delete keys[k];
  resetTrigger();
  if (S.state === 'play') togglePause();
});

canvas.addEventListener('mousedown', e => { if (e.button === 0) mouseDown = true; });
document.addEventListener('mouseup', e => { if (e.button === 0) resetTrigger(); });
canvas.addEventListener('wheel', e => {
  if (S.state !== 'play') return;
  setWeap((S.weap + (e.deltaY > 0 ? 1 : 2)) % WEAPONS.length);
});

document.addEventListener('mousemove', e => {
  if (S.state !== 'play' || document.pointerLockElement !== canvas) return;
  // ignore glitch deltas some browsers emit on pointer-lock re-acquire
  if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
  yawAcc -= e.movementX * 0.0026;
  pitchAcc = clamp(pitchAcc - e.movementY * 0.0026, -1.45, 1.45);
});

document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement !== canvas && S.state === 'play') togglePause();
});