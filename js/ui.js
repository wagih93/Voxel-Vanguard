"use strict";
/* ============ ui.js — DOM refs, banners, popups, screens, HUD, minimap ============ */

const screenEl = document.getElementById('screen');
const titleEl = document.getElementById('title');
const subEl = document.getElementById('sub');
const blinkEl = document.getElementById('blink');
const ctlEl = document.getElementById('ctl');
const bannerEl = document.getElementById('banner');
const dmgEl = document.getElementById('damage');
const popupsEl = document.getElementById('popups');
const wepsEl = document.getElementById('weps');
const comboEl = document.getElementById('combo');
const bossBarEl = document.getElementById('bossbar');
const bossFillEl = document.getElementById('bossfill');
const hpBarEl = document.getElementById('hpbar');
const dashBarEl = document.getElementById('dashbar');
const ammoEl = document.getElementById('ammo');
const scoreEl = document.getElementById('score');
const waveEl = document.getElementById('wave');
const mm = document.getElementById('minimap'), mctx = mm.getContext('2d');

let bannerTO = 0, dmgTO = 0;

function banner(txt, dur, col) {
  bannerEl.textContent = txt; bannerEl.style.color = col || '#37f6ff';
  bannerEl.style.textShadow = '0 0 14px ' + (col || '#37f6ff');
  bannerEl.style.opacity = 1;
  clearTimeout(bannerTO);
  bannerTO = setTimeout(() => bannerEl.style.opacity = 0, dur || 1800);
}

function flashDamage() {
  dmgEl.style.opacity = 1;
  clearTimeout(dmgTO);
  dmgTO = setTimeout(() => dmgEl.style.opacity = 0, 180);
}

/* --- floating world-space popups (DOM projected in render) --- */
function popup(txt, x, y, z, col) {
  if (S.pops.length > 24) return;
  const el = document.createElement('div');
  el.className = 'pop'; el.textContent = txt; el.style.color = col || '#ffe95c';
  el.style.textShadow = '0 0 6px ' + (col || '#ffe95c');
  popupsEl.appendChild(el);
  S.pops.push({ el, x, y, z, t: 0 });
}

function showScreen(mode) {
  if (mode === 'title') {
    titleEl.textContent = 'VOXEL VANGUARD';
    subEl.textContent = '— OVERDRIVE PROTOCOL —';
    ctlEl.style.display = ''; blinkEl.textContent = '— CLICK TO ENGAGE —';
    screenEl.classList.remove('hidden');
  } else if (mode === 'pause') {
    titleEl.textContent = 'PAUSED'; subEl.textContent = ''; ctlEl.style.display = 'none';
    blinkEl.textContent = '— CLICK TO RESUME —';
    screenEl.classList.remove('hidden');
  } else if (mode === 'dead') {
    titleEl.textContent = 'SIGNAL LOST'; subEl.textContent = 'THE SWARM CONSUMED YOU';
    ctlEl.style.display = 'none';
    blinkEl.textContent = 'SCORE ' + S.score + ' — WAVE ' + S.wave + ' — CLICK / R TO RETRY';
    screenEl.classList.remove('hidden');
  } else screenEl.classList.add('hidden');
}

/* --- per-frame HUD refresh (called from render so it also runs while paused) --- */
function updateHUD() {
  hpBarEl.style.width = S.hp + '%';
  dashBarEl.style.width = (100 - S.dashCd / DASH.cd * 100) + '%';

  const a = S.ammo[S.weap];
  ammoEl.textContent = WEAPONS[S.weap].name + (a === Infinity ? ' ∞' : ' ' + a);
  wepsEl.innerHTML = WEAPONS.map((w, i) => {
    const am = S.ammo[i];
    return '<span class="wep' + (i === S.weap ? ' on' : '') + '">' + w.key + ' ' + w.name + (am === Infinity ? ' ∞' : ' ' + am) + '</span>';
  }).join('');

  scoreEl.textContent = 'SCORE ' + S.score;
  waveEl.textContent = 'WAVE ' + S.wave + ' — ' + (S.enemies.length + S.toSpawn.length) + ' LEFT';
  comboEl.textContent = S.combo >= 3 ? 'COMBO x' + comboMult() + ' (' + S.combo + ')' : '';
  comboEl.style.opacity = S.combo >= 3 ? 1 : 0;

  const boss = S.enemies.find(e => e.type === 'boss');
  bossBarEl.style.display = boss ? 'block' : 'none';
  if (boss) bossFillEl.style.width = (boss.hp / boss.maxhp * 100) + '%';
}

/* --- minimap --- */
function drawMinimap() {
  mctx.fillStyle = 'rgba(8,3,20,0.9)'; mctx.fillRect(0, 0, 150, 150);
  const ms = 150 / (ARENA * 2 + 4);
  const mx = x => (x + ARENA + 2) * ms, mz = z => (z + ARENA + 2) * ms;
  mctx.strokeStyle = '#7b2ff7'; mctx.strokeRect(mx(-ARENA), mz(-ARENA), ARENA * 2 * ms, ARENA * 2 * ms);
  mctx.fillStyle = '#5a3a9a';
  for (const pl of PILLARS) mctx.fillRect(mx(pl.x - pl.w / 2), mz(pl.z - pl.w / 2), pl.w * ms, pl.w * ms);
  for (const p of S.pickups) {
    mctx.fillStyle = p.kind === 'hp' ? '#54ff7d' : (p.kind === 'shell' ? '#ff9b4d' : '#37f6ff');
    mctx.fillRect(mx(p.x) - 2, mz(p.z) - 2, 4, 4);
  }
  for (const b of S.ebullets) { mctx.fillStyle = '#c77dff'; mctx.fillRect(mx(b.x) - 1.5, mz(b.z) - 1.5, 3, 3); }
  for (const e of S.enemies) {
    mctx.fillStyle = e.type === 'boss' ? '#ff2d78' : '#' + e.col.map(v => ((v * 255) | 0).toString(16).padStart(2, '0')).join('');
    const r = Math.max(2, e.size * ms); mctx.fillRect(mx(e.x) - r, mz(e.z) - r, r * 2, r * 2);
  }
  mctx.save(); mctx.translate(mx(S.px), mz(S.pz)); mctx.rotate(-S.yaw);
  mctx.fillStyle = '#37f6ff'; mctx.beginPath();
  mctx.moveTo(0, -5); mctx.lineTo(3.5, 4); mctx.lineTo(-3.5, 4); mctx.closePath(); mctx.fill();
  mctx.restore();
}