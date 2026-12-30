"use strict";
/* ============ entities.js — enemies, bullets, particles, pickups, arena collision ============ */

function spawnEnemy(type, at) {
  const T = ETYPES[type];
  let x, z, tries = 0;
  do {
    if (at) { x = at[0]; z = at[1]; break; }
    const edge = (Math.random() * 4) | 0, t = Math.random() * 2 - 1;
    if (edge === 0) { x = t * ARENA * 0.9; z = -ARENA * 0.9; }
    else if (edge === 1) { x = t * ARENA * 0.9; z = ARENA * 0.9; }
    else if (edge === 2) { x = -ARENA * 0.9; z = t * ARENA * 0.9; }
    else { x = ARENA * 0.9; z = t * ARENA * 0.9; }
  } while (Math.hypot(x - S.px, z - S.pz) < 14 && ++tries < 20);
  S.enemies.push({
    id: ++eid, type, x, z, y: T.size / 2, size: T.size,
    hp: T.hp(S.wave), maxhp: T.hp(S.wave),
    spd: T.spd(S.wave), col: T.col, dmg: T.dmg, score: T.score,
    flash: 0, born: 0, wob: Math.random() * 7, spin: Math.random() * 2 - 1,
    ft: 1.5 + Math.random() * 1.5,
    yaw: 0, // facing angle, updated each frame to face the player
  });
}

function spawnParts(x, y, z, col, n, pow) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, b = Math.random() * Math.PI - Math.PI / 2, v = pow * (0.4 + Math.random() * 0.8);
    S.parts.push({ x, y, z,
      vx: Math.cos(a) * Math.cos(b) * v, vy: Math.sin(b) * v + 2, vz: Math.sin(a) * Math.cos(b) * v,
      life: 0.5 + Math.random() * 0.6, s: 0.08 + Math.random() * 0.16, col });
  }
}

function dropLoot(x, z) {
  const r = Math.random();
  if (r < 0.14) S.pickups.push({ x, z, kind: 'hp', t: 0 });
  else if (r < 0.36) S.pickups.push({ x, z, kind: 'shell', t: 0 });
  else if (r < 0.5) S.pickups.push({ x, z, kind: 'cell', t: 0 });
}

function killEnemy(e, idx) {
  spawnParts(e.x, e.y, e.z, e.col, e.size > 2 ? 40 : 14, e.size > 2 ? 11 : 7);
  S.enemies.splice(idx, 1);
  S.kills++;
  S.combo++; S.comboT = COMBO.window;
  const mult = comboMult();
  const pts = e.score * mult;
  S.score += pts;
  popup('+' + pts, e.x, e.y + e.size, e.z, mult > 1 ? '#ff7b2d' : '#ffe95c');
  if (mult > 1) popup('x' + mult, e.x, e.y + e.size * 0.5, e.z, '#ff2d78');
  if (e.type === 'boss') {
    sfx.bossKill(); S.shake = 0.7;
    for (let i = 0; i < 3; i++) S.pickups.push({ x: e.x + (Math.random() * 6 - 3), z: e.z + (Math.random() * 6 - 3), kind: ['hp', 'shell', 'cell'][i], t: 0 });
    banner('OVERCUBE DESTROYED', 1800, '#ffe95c');
  }
  else if (e.type === 'splitter') {
    for (let i = 0; i < 2; i++) spawnEnemy('mini', [e.x + (i ? 1.2 : -1.2), e.z]);
    dropLoot(e.x, e.z); sfx.kill();
  }
  else dropLoot(e.x, e.z);
}

/* --- arena collision helpers --- */
function pushOutPillar(p, r) {
  for (const pl of PILLARS) {
    const half = pl.w / 2 + r;
    const dx = p.x - pl.x, dz = p.z - pl.z;
    if (Math.abs(dx) < half && Math.abs(dz) < half) {
      const ox = half - Math.abs(dx), oz = half - Math.abs(dz);
      if (ox < oz) p.x += dx > 0 ? ox : -ox; else p.z += dz > 0 ? oz : -oz;
    }
  }
}
function inPillar(x, z, pad) {
  for (const pl of PILLARS)
    if (Math.abs(x - pl.x) < pl.w / 2 + pad && Math.abs(z - pl.z) < pl.w / 2 + pad) return true;
  return false;
}

/* --- enemy behaviour --- */
function updateEnemies(dt) {
  for (let ei = S.enemies.length - 1; ei >= 0; ei--) {
    const e = S.enemies[ei];
    e.born = Math.min(1, e.born + dt * 2);
    e.flash = Math.max(0, e.flash - dt);
    e.wob += dt * 6; e.ft -= dt;
    const dx = S.px - e.x, dz = S.pz - e.z, d = Math.hypot(dx, dz) || 1;
    const nx = dx / d, nz = dz / d;
    let vx = 0, vz = 0;
    if (e.type === 'fly') {
      vx = nx * e.spd + (-nz) * Math.sin(e.wob) * 2; vz = nz * e.spd + nx * Math.sin(e.wob) * 2;
      e.y = 2.1 + Math.sin(e.wob * 0.8) * 1.1;
    } else if (e.type === 'shooter') {
      const want = d > 19 ? 1 : (d < 11 ? -1 : 0);
      vx = nx * e.spd * want + (-nz) * e.spd * 0.6;
      vz = nz * e.spd * want + nx * e.spd * 0.6;
      e.y = e.size / 2;
      if (e.ft <= 0 && d < 30 && e.born >= 1) {
        e.ft = 2.1 + Math.random();
        const sp = 15;
        S.ebullets.push({ x: e.x, y: e.y, z: e.z,
          vx: nx * sp, vy: (S.py - e.y) / d * sp * 0.6, vz: nz * sp, life: 3, col: [0.8, 0.35, 1] });
        sfx.orb();
      }
    } else if (e.type === 'boss') {
      vx = nx * e.spd; vz = nz * e.spd;
      e.y = e.size / 2 + Math.abs(Math.sin(e.wob * 0.35)) * 0.3;
      if (e.ft <= 0 && e.born >= 1) {
        e.ft = 2.9;
        const n = 12, sp = 10.5, base = e.wob;
        for (let k = 0; k < n; k++) {
          const a = base + k / n * Math.PI * 2;
          const bx = e.x + Math.cos(a) * e.size * 0.6, bz = e.z + Math.sin(a) * e.size * 0.6;
          // aim the ring at the player (was vy:0 — shots at bob height could never hit)
          const h = Math.hypot(bx - S.px, bz - S.pz) || 1;
          S.ebullets.push({ x: bx, y: e.y, z: bz,
            vx: (S.px - bx) / h * sp, vy: (S.py - 0.4 - e.y) / h * sp, vz: (S.pz - bz) / h * sp,
            life: 3.4, col: [1, 0.3, 0.5] });
        }
        sfx.orb(); S.shake = Math.max(S.shake, 0.15);
      }
    } else {
      vx = nx * e.spd + (-nz) * Math.sin(e.wob) * 0.6;
      vz = nz * e.spd + nx * Math.sin(e.wob) * 0.6;
      e.y = e.size / 2 + Math.abs(Math.sin(e.wob * 0.7)) * 0.15;
    }
    // separation (self-push is already baked into this enemy's velocity)
    for (const o of S.enemies) {
      if (o === e) continue;
      const sx = e.x - o.x, sz = e.z - o.z, sd = Math.hypot(sx, sz), md = (e.size + o.size) * 0.6;
      if (sd < md && sd > 0.01) { vx += sx / sd * (md - sd) * 6; vz += sz / sd * (md - sd) * 6; }
    }
    const ep = { x: e.x + vx * dt, z: e.z + vz * dt };
    pushOutPillar(ep, e.size * 0.55);
    ep.x = clamp(ep.x, -ARENA + e.size / 2, ARENA - e.size / 2);
    ep.z = clamp(ep.z, -ARENA + e.size / 2, ARENA - e.size / 2);
    e.x = ep.x; e.z = ep.z;
    // face the movement direction (entities store yaw = atan2(vx, vz);
    // drawEnemyModel maps model +Z to (sin yaw, cos yaw) -> matches)
    if (vx * vx + vz * vz > 0.01) {
      const target = Math.atan2(vx, vz);
      let d = target - e.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      e.yaw += d * Math.min(1, dt * 8);
    }
    // contact damage
    const reach = e.size * 0.7 + 0.7;
    if (d < reach && S.dashT <= 0) {
      S.hurtT -= dt;
      if (S.hurtT <= 0) { S.hurtT = PLAYER.hurtCd; hurtPlayer(e.dmg); }
    }
  }
}

function updateEnemyBullets(dt) {
  for (let i = S.ebullets.length - 1; i >= 0; i--) {
    const b = S.ebullets[i];
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.life -= dt;
    let dead = b.life <= 0 || Math.abs(b.x) > ARENA || Math.abs(b.z) > ARENA || b.y < 0;
    if (!dead && inPillar(b.x, b.z, 0.2)) { dead = true; spawnParts(b.x, b.y, b.z, b.col, 3, 3); }
    if (!dead && Math.hypot(b.x - S.px, b.z - S.pz) < 0.95 && Math.abs(b.y - (S.py - 0.4)) < 1.1 && S.dashT <= 0) {
      dead = true; spawnParts(b.x, b.y, b.z, b.col, 6, 4);
      hurtPlayer(10);
    }
    if (dead) S.ebullets.splice(i, 1);
  }
}

function updatePlayerBullets(dt) {
  for (let i = S.bullets.length - 1; i >= 0; i--) {
    const b = S.bullets[i];
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.life -= dt;
    let dead = b.life <= 0 || Math.abs(b.x) > ARENA || Math.abs(b.z) > ARENA || b.y < 0;
    if (!dead) for (const pl of PILLARS)
      if (Math.abs(b.x - pl.x) < pl.w / 2 && Math.abs(b.z - pl.z) < pl.w / 2 && b.y < pl.h) {
        dead = true; spawnParts(b.x, b.y, b.z, [0.8, 0.5, 1], 3, 3);
      }
    if (!dead) {
      if (b.pierce && !b.hit) b.hit = new Set();
      for (let j = S.enemies.length - 1; j >= 0; j--) {
        const e = S.enemies[j], rr = e.size * 0.72 + b.size;
        if (Math.abs(b.x - e.x) < rr && Math.abs(b.z - e.z) < rr && Math.abs(b.y - e.y) < rr) {
          if (b.pierce && b.hit.has(e.id)) continue;
          if (b.pierce) b.hit.add(e.id);
          else dead = true;
          e.hp -= b.dmg; e.flash = 0.12;
          e.x += b.vx * 0.004; e.z += b.vz * 0.004;
          spawnParts(b.x, b.y, b.z, e.col, 4, 4); sfx.hit();
          if (e.hp <= 0) killEnemy(e, j);
          if (!b.pierce) break;
        }
      }
    }
    if (dead) S.bullets.splice(i, 1);
  }
}

function updatePickups(dt) {
  for (let i = S.pickups.length - 1; i >= 0; i--) {
    const p = S.pickups[i]; p.t += dt;
    if (Math.hypot(p.x - S.px, p.z - S.pz) < PICKUP.range) {
      if (p.kind === 'hp') { S.hp = Math.min(PLAYER.maxHp, S.hp + PICKUP.hp); popup('+' + PICKUP.hp + ' HP', p.x, 1.4, p.z, '#54ff7d'); }
      if (p.kind === 'shell') { S.ammo[1] = Math.min(PICKUP.maxShell, S.ammo[1] + PICKUP.shell); popup('+' + PICKUP.shell + ' SHELLS', p.x, 1.4, p.z, '#ff9b4d'); }
      if (p.kind === 'cell') { S.ammo[2] = Math.min(PICKUP.maxCell, S.ammo[2] + PICKUP.cell); popup('+' + PICKUP.cell + ' CELLS', p.x, 1.4, p.z, '#37f6ff'); }
      S.score += PICKUP.score; sfx.pick(); S.pickups.splice(i, 1);
    } else if (p.t > PICKUP.lifetime) S.pickups.splice(i, 1);
  }
}

function updateParticles(dt) {
  for (let i = S.parts.length - 1; i >= 0; i--) {
    const p = S.parts[i]; p.life -= dt;
    if (p.life <= 0) { S.parts.splice(i, 1); continue; }
    p.vy -= 14 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    if (p.y < 0.05) { p.y = 0.05; p.vy *= -0.4; }
  }
}