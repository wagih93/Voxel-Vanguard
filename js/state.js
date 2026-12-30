"use strict";
/* ============ state.js — game state object + reset ============ */

const S = {};
let eid = 0;

function resetGame() {
  // remove any lingering popup DOM elements (fixes ghost text after retry)
  for (const p of S.pops || []) p.el.remove();

  S.state = 'title';
  yawAcc = 0; pitchAcc = 0;
  S.yaw = 0; S.pitch = 0;
  S.px = 0; S.py = PLAYER.height; S.pz = 26; S.vy = 0;
  S.hp = PLAYER.maxHp; S.score = 0;
  S.wave = 0; S.kills = 0;
  S.weap = 0; S.ammo = [Infinity, 16, 8];
  S.fireT = 0; S.hurtT = 0; S.shake = 0; S.bob = 0;
  S.recoil = 0; S.flashAmt = 0;
  S.dashT = 0; S.dashCd = 0; S.dashDirX = 0; S.dashDirZ = -1;
  S.fov = PLAYER.fov;
  S.bullets = []; S.ebullets = []; S.enemies = []; S.parts = []; S.pickups = []; S.pops = [];
  S.toSpawn = []; S.spawnT = 0;
  S.combo = 0; S.comboT = 0;
}
resetGame();

/* shared combo multiplier (score + HUD) */
const comboMult = () => Math.min(COMBO.maxMult, 1 + ((S.combo / COMBO.perLevel) | 0));