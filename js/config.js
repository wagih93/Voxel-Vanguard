"use strict";
/* ============ config.js — tunable game constants ============ */

const ARENA = 40;

const PILLARS = [
  { x: 12, z: 12, w: 3, h: 5 }, { x: -14, z: 10, w: 2.5, h: 3.5 }, { x: 10, z: -15, w: 3, h: 6 },
  { x: -12, z: -12, w: 2.5, h: 4 }, { x: 0, z: 20, w: 2, h: 3 }, { x: 20, z: -2, w: 2.5, h: 4.5 },
  { x: -21, z: -4, w: 2, h: 3.5 }, { x: 2, z: -22, w: 3, h: 5 },
];

/* ammo index: 0 = blaster (infinite), 1 = shells, 2 = cells */
const WEAPONS = [
  { name: 'BLASTER', rate: 0.13, dmg: 1, pellets: 1, spread: 0.012, speed: 60, size: 0.16,
    col: [1, 0.95, 0.4], auto: true, kick: 0.5, key: '1' },
  { name: 'SHOTGUN', rate: 0.55, dmg: 1, pellets: 7, spread: 0.085, speed: 48, size: 0.13,
    col: [1, 0.6, 0.2], auto: false, kick: 1.7, key: '2' },
  { name: 'RAILGUN', rate: 0.75, dmg: 5, pellets: 1, spread: 0.0, speed: 130, size: 0.2,
    col: [0.65, 0.4, 1], auto: false, kick: 2.2, pierce: true, key: '3' },
];
const FIRE_SFX = [() => sfx.shoot(), () => sfx.shotgun(), () => sfx.rail()];

const ETYPES = {
  chaser:  { size: 1.2, hp: w => 1 + (w / 2 | 0), spd: w => 4.4 + w * 0.3, col: [1, 0.18, 0.47], dmg: 10, score: 100, model: 'assets/models/BarramundiFish.glb', mh: 2.0 },
  fly:     { size: 0.9, hp: w => 1,               spd: w => 6.2 + w * 0.3, col: [1, 0.85, 0.2], dmg: 8,  score: 120, model: 'assets/models/duck.glb', mh: 2.2 },
  shooter: { size: 1.3, hp: w => 2 + (w / 3 | 0), spd: w => 3.2 + w * 0.2, col: [0.85, 0.3, 1], dmg: 12, score: 180, model: 'assets/models/ScatteringSkull.glb', mh: 2.4 },
  splitter:{ size: 1.6, hp: w => 3 + w / 3 | 0,   spd: w => 3.4 + w * 0.25, col: [0.3, 1, 0.55], dmg: 12, score: 200, model: 'assets/models/DamagedHelmet.glb', mh: 2.4 },
  mini:    { size: 0.75,hp: w => 1,               spd: w => 6.0 + w * 0.3, col: [0.55, 1, 0.7], dmg: 6,  score: 60, model: 'assets/models/Avocado.glb', mh: 1.4 },
  boss:    { size: 4.2, hp: w => 26 + w * 6,      spd: w => 2.1 + w * 0.12, col: [1, 0.12, 0.35], dmg: 30, score: 1500, model: 'assets/models/DamagedHelmet.glb', mh: 2.4 },
};

const PLAYER = {
  height: 1.7, speed: 8.5, jumpVel: 6.5, gravity: 18,
  maxHp: 100, hurtCd: 0.7, fov: 1.22,
};

const DASH = { time: 0.16, cd: 1.3, speed: 26 };

const PICKUP = {
  range: 1.3, lifetime: 18, blinkAt: 14,
  hp: 25, shell: 6, cell: 3,
  maxShell: 30, maxCell: 14, score: 25,
};

const COMBO = { window: 3, perLevel: 4, maxMult: 5 };