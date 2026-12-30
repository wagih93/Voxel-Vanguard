"use strict";
/* ============ util.js — math helpers, matrices, shared geometry ============ */

const clamp = (v, lo, hi) => v < lo ? lo : (v > hi ? hi : v);

/* --- 4x4 matrices (column major) --- */
function m4mul(a, b) {
  const o = new Float32Array(16);
  // column-major: o[c*4+r] = (a*b)[r][c] = sum_k a[r][k]*b[k][c]
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
    o[c * 4 + r] = a[0 * 4 + r] * b[c * 4 + 0] + a[1 * 4 + r] * b[c * 4 + 1] + a[2 * 4 + r] * b[c * 4 + 2] + a[3 * 4 + r] * b[c * 4 + 3];
  return o;
}
function m4persp(fov, asp, n, f) {
  const t = 1 / Math.tan(fov / 2), o = new Float32Array(16);
  o[0] = t / asp; o[5] = t; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = 2 * f * n / (n - f);
  return o;
}
function m4T(x, y, z) { const o = new Float32Array(16); o[0] = o[5] = o[10] = o[15] = 1; o[12] = x; o[13] = y; o[14] = z; return o; }
function m4RX(a) { const c = Math.cos(a), s = Math.sin(a), o = new Float32Array(16); o[0] = o[15] = 1; o[5] = c; o[10] = c; o[6] = s; o[9] = -s; return o; }
function m4RY(a) { const c = Math.cos(a), s = Math.sin(a), o = new Float32Array(16); o[0] = c; o[2] = -s; o[5] = o[10] = o[15] = 1; o[8] = s; o[10] = c; return o; }
function m4S(x, y, z) { const o = new Float32Array(16); o[0] = x; o[5] = y; o[10] = z; o[15] = 1; return o; }

/* T * Ry * Rx * S */
function compose(t, ry, rx, s) {
  let m = m4T(t[0], t[1], t[2]);
  m = m4mul(m, m4RY(ry));
  if (rx) m = m4mul(m, m4RX(rx));
  if (typeof s === 'number') m = m4mul(m, m4S(s, s, s)); else m = m4mul(m, m4S(s[0], s[1], s[2]));
  return m;
}

/*
 * IMPORTANT — matrix convention (column-major, vectors are COLUMN vectors):
 * m4mul(a, b) == a * b, so transforms apply right-to-left: m4mul(A, B, C)
 * transforms a point by C first, then B, then A. Every model/view matrix in
 * the game must follow this order — compose() below is T * Ry * Rx * S, which
 * rotates/scales the cube in place and only then places it at t. Reversing
 * this (e.g. m4mul(S, R, T) or rotating after translating) shears the cube
 * and skews the whole world as the camera turns — the "shrinking world" bug.
 */

/* shared 32-bit camera-angle accumulators (canonicalized into S.yaw/S.pitch
   every frame; declared here so reset in state.js can see them) */
let yawAcc = 0, pitchAcc = 0;

/* canonical range for the raw accumulators so float precision never degrades
   (a huge yaw makes cos/sin of it garbage -> sheared, "shrinking" world) */
const TAU = Math.PI * 2;
function normYaw(y) { y %= TAU; return y < 0 ? y + TAU : y; }

/* --- decompose a uniform-scale TRS matrix (S * Ry * Rx) from model matrices ---
   returns { tx,ty,tz, ry, rx, s } — used to convert glTF nodes into the game's
   compose(t, ry, rx, s) draws. Assumes uniform scale only. */
function m4decompTRS(m) {
  const s = Math.hypot(m[0], m[1], m[2]) || 1;
  const y = m[2] / s, ry = Math.atan2(y, m[0]);          // Ry row 0 = (c, 0, -s)
  const c = Math.cos(ry), sn = Math.sin(ry);
  // Ry(-ry) * M isolates the Rx block below the yaw
  const ry2 = Math.atan2(-m[9] / s, m[5] * c + m[9] * sn);
  return { tx: m[12], ty: m[13], tz: m[14], ry, rx: ry2, s };
}

/* --- unit cube geometry (pos, normal, index) --- */
function cubeGeo() {
  const P = [], N = [], I = [];
  const faces = [[[1, 0, 0]], [[-1, 0, 0]], [[0, 1, 0]], [[0, -1, 0]], [[0, 0, 1]], [[0, 0, -1]]];
  let vi = 0;
  for (const [n] of faces) {
    const up = Math.abs(n[1]) === 1 ? [1, 0, 0] : [0, 1, 0];
    const t = [n[1] * up[2] - n[2] * up[1], n[2] * up[0] - n[0] * up[2], n[0] * up[1] - n[1] * up[0]];
    const b = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]];
    for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      P.push(n[0] * 0.5 + t[0] * su * 0.5 + b[0] * sv * 0.5,
             n[1] * 0.5 + t[1] * su * 0.5 + b[1] * sv * 0.5,
             n[2] * 0.5 + t[2] * su * 0.5 + b[2] * sv * 0.5);
      N.push(n[0], n[1], n[2]);
    }
    I.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3); vi += 4;
  }
  return { P: new Float32Array(P), N: new Float32Array(N), I: new Uint16Array(I) };
}