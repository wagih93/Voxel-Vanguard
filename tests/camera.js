/* camera sanity: a fixed world point at a FIXED camera-space offset must keep
   the same clip w (depth) for any yaw/pitch/position — drift = "shrinking world".
   Camera basis is taken from the VIEW MATRIX rows (column-major: row r of M is
   (M[r], M[4+r], M[8+r])):
     right = row 0, up = row 1, fwd = -(row 2) */
const fs = require('fs'), vm = require('vm');
const ctx = { console, Math, Float32Array };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('js/util.js', 'utf8'), ctx);

const out = vm.runInContext(`(function () {
  function mkVP(yaw, pitch, px, py, pz) {
    const view = m4mul(m4RX(-pitch), m4mul(m4RY(-yaw), m4T(-px, -py, -pz)));
    return { VP: m4mul(m4persp(1.22, 16 / 9, 0.1, 300), view), view };
  }
  function cw(VP, p) {
    return VP[3] * p[0] + VP[7] * p[1] + VP[11] * p[2] + VP[15];
  }
  const res = [];

  // 1) point at camera-space (right=3, up=1, fwd=20) must give w == 20 at any yaw
  for (const yaw of [0, 0.7, 1.4, 2.8, 4.5, -3.3]) {
    const { VP, view } = mkVP(yaw, 0, 0, 1.7, 0);
    const Rt = [view[0], view[4], view[8]];
    const Up = [view[1], view[5], view[9]];
    const Fw = [-view[2], -view[6], -view[10]];
    const q = [Rt[0] * 3 + Up[0] + Fw[0] * 20,
               Rt[1] * 3 + Up[1] + Fw[1] * 20,
               Rt[2] * 3 + Up[2] + Fw[2] * 20];
    res.push({ yaw, w: +cw(VP, q).toFixed(4) });
  }

  // 1b) game facing()/rightward() must match the view basis
  for (const yaw of [0.7, 1.4, 2.8, 4.5]) {
    const { view } = mkVP(yaw, 0, 0, 1.7, 0);
    const Fw = [-view[2], -view[6], -view[10]];
    const Rt = [view[0], view[4], view[8]];
    res.push({ basis: yaw,
      fwdErr: Math.hypot(Fw[0] + Math.sin(yaw), Fw[2] + Math.cos(yaw)),
      rightErr: Math.hypot(Rt[0] - Math.cos(yaw), Rt[2] + Math.sin(yaw)) });
  }

  // 2) strafe invariance: point straight ahead of a yaw-0 camera; move camera
  //    10 units along its right; the point's depth must stay 10
  const ahead = [0, 1.7, -10];
  const V1 = mkVP(0, 0, 0, 0, 0), V2 = mkVP(0, 0, 10, 0, 0);
  res.push({ strafe: 'w should be 10', w1: +cw(V1.VP, ahead).toFixed(4), w2: +cw(V2.VP, ahead).toFixed(4) });

  // 3) strafe at nonzero yaw: point 10 ahead of a yaw-0.7 camera, move camera
  //    10 along its right; w must stay 10
  for (const yaw of [0.7, 2.8]) {
    const A = mkVP(yaw, 0, 0, 1.7, 0);
    const Fw = [-A.view[2], -A.view[6], -A.view[10]];
    const Rt = [A.view[0], A.view[4], A.view[8]];
    const p = [Fw[0] * 10, 1.7, Fw[2] * 10]; // ahead of camera (py=1.7)
    const B = mkVP(yaw, 0, Rt[0] * 10, 1.7, Rt[2] * 10);
    res.push({ strafeYaw: yaw, w1: +cw(A.VP, p).toFixed(4), w2: +cw(B.VP, p).toFixed(4) });
  }

  // 3b) RY (and RX) must be orthogonal: R * R^T == I — a shear matrix like
  //     o[10]=1 instead of c here was the "shrinking world" bug
  for (const a of [0.3, 0.7, 1.4, 2.8, -1.1, 4.5]) {
    for (const R of [m4RY(a), m4RX(a)]) {
      let err = 0;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
        // (R R^T)[i][j] = sum_k R[k*4+i] * R[k*4+j]
        const d = R[0 * 4 + i] * R[0 * 4 + j] + R[1 * 4 + i] * R[1 * 4 + j] + R[2 * 4 + i] * R[2 * 4 + j];
        err = Math.max(err, Math.abs(d - (i === j ? 1 : 0)));
      }
      res.push({ ortho: a, err });
    }
  }

  // 4) pitch invariance: point straight along the view dir at 20 units
  for (const pitch of [-1.2, 0, 1.2]) {
    const { VP, view } = mkVP(0, pitch, 0, 1.7, 0);
    const Fw = [-view[2], -view[6], -view[10]];
    const p = [Fw[0] * 20, 1.7 + Fw[1] * 20, Fw[2] * 20];
    res.push({ pitch, w: +cw(VP, p).toFixed(4) });
  }

  return JSON.stringify(res, null, 1);
})()`, ctx);
console.log(out);
const data = JSON.parse(out);
let bad = false;
const chk = (r, w) => { if (Math.abs(w - 20) > 1e-3) { bad = true; console.log('FAIL', r); } };
for (const r of data) {
  if (r.w !== undefined && r.yaw !== undefined) chk(r, r.w);
  if (r.basis !== undefined && (r.fwdErr > 1e-3 || r.rightErr > 1e-3)) { bad = true; console.log('FAIL basis', r); }
  if (r.strafe !== undefined && (Math.abs(r.w1 - 10) > 1e-3 || Math.abs(r.w2 - 10) > 1e-3)) { bad = true; console.log('FAIL', r); }
  if (r.strafeYaw !== undefined && (Math.abs(r.w1 - 10) > 1e-3 || Math.abs(r.w2 - 10) > 1e-3)) { bad = true; console.log('FAIL', r); }
  if (r.ortho !== undefined && r.err > 1e-4) { bad = true; console.log('FAIL not orthogonal', r); }
  if (r.pitch !== undefined) chk(r, r.w);
}
console.log(bad ? 'CAMERA MATH BROKEN' : 'CAMERA MATH OK');