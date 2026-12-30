/* probe: the GLB viewmodel's muzzle must track the aim direction.
   Chain replicated EXACTLY from models.js drawWeaponModel:
     T(hold) * RY(yaw+PI) * RX(-(pitch+0.12+recoil*0.35)) * S(k) * T(0,-0.8,0)
   The drawn gun is the LARGEST mesh of the file (the body); its landmarks in
   fitted space: muzzle = max-Z vertex (barrel tip), grip = min-Y vertex.
   Checks over 5 pitches x 4 yaws:
   - RIGIDITY: the world grip->muzzle direction must equal the rest direction
     transformed by exactly the same rigid part of the chain, RY(yaw) *
     RX(+pitch) — the gun must follow the cursor as one piece, not lag,
     drift or invert. (RY(PI) anti-commutes with RX, so
     RY(y+PI)*RX(-(p+0.12)) == [RY(PI)*RX(-0.12)] * [RY(y)*RX(p)] applied to
     restDir; the shared RY(PI)*RX(-0.12) is baked into restDir and cancels
     between rest and moved samples, leaving RY(yaw)*RX(pitch).)
   - FRAMING: the gun must stay in front of the camera and on screen at every
     pitch (the old RX(+pitch) sign bug sent it off-screen at the extremes). */
const fs = require('fs'), vm = require('vm');
const ctx = { console, Math, Float32Array, Uint16Array, Uint32Array, TextDecoder, Promise,
  Infinity, Number, JSON, DataView, Array, ArrayBuffer, Uint8Array };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('js/util.js', 'utf8'), ctx);
const src = fs.readFileSync('js/models.js', 'utf8');
vm.runInContext(src.slice(src.indexOf('/* --- GLB / glTF parsing'), src.indexOf('/* --- validate')), ctx);

(async () => {
  const buf = fs.readFileSync('assets/models/guns/blaster-a.glb');
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const list = await vm.runInContext('parseGLTFBuffer', ctx)(ab, 'b.glb');
  if (list.length < 2) { console.log('EXPECTED BODY + ATTACHMENT MESHES'); process.exit(1); }
  // fit like initModels(): every mesh by the FIRST (largest) mesh's bbox
  const fits = vm.runInContext('fitList', ctx)(list, 1.6);
  // the drawn gun is the LARGEST mesh of the file (the body) — list order is
  // node order, so find it by vertex count instead of assuming list[0]
  let bi = 0;
  for (let i = 1; i < fits.length; i++) if (fits[i].length > fits[bi].length) bi = i;
  const P = fits[bi];
  let mz = -1e9, mi = 0, gy = 1e9, gi = 0;
  for (let i = 0; i < P.length; i += 3) {
    if (P[i + 2] > mz) { mz = P[i + 2]; mi = i; }   // max Z = muzzle tip
    if (P[i + 1] < gy) { gy = P[i + 1]; gi = i; }   // min Y = grip bottom
  }
  const muzzle = Array.from(P.slice(mi, mi + 3));
  const grip = Array.from(P.slice(gi, gi + 3));
  if (!(mz > 1.0)) { console.log('NO BARREL MESH? maxZ', mz.toFixed(2)); process.exit(1); }

  // replicate drawWeaponModel's chain (models.js)
  const K = 0.3;
  function chain(S) {
    const [rrx, rrz] = [Math.cos(S.yaw), -Math.sin(S.yaw)];
    const [fxx, fzz] = [-Math.sin(S.yaw), -Math.cos(S.yaw)];
    const cp = Math.cos(S.pitch), sp = Math.sin(S.pitch);
    // camera-space hold offset (right 0.28, fwd 0.55, down 0.42) — same as
    // models.js drawWeaponModel after the camera-basis retune
    const hx = S.px + fxx * cp * 0.55 + rrx * 0.28 + rrz * sp * 0.42;
    const hy = S.py + sp * 0.55 - cp * 0.42 - S.recoil * 0.05;
    const hz = S.pz + fzz * cp * 0.55 + rrz * 0.28 - rrx * sp * 0.42;
    return vm.runInContext(`m4mul(m4T(${hx},${hy},${hz}),
      m4mul(m4RY(${S.yaw} + Math.PI),
        m4mul(m4RX(${-(S.pitch + 0.12 + S.recoil * 0.35)}),
          m4mul(m4S(${K}, ${K}, ${K}), m4T(0, -0.8, 0)))))`, ctx);
  }
  const tp = (M, v) => [M[0] * v[0] + M[4] * v[1] + M[8] * v[2] + M[12],
                        M[1] * v[0] + M[5] * v[1] + M[9] * v[2] + M[13],
                        M[2] * v[0] + M[6] * v[1] + M[10] * v[2] + M[14]];
  const norm = d => { const l = Math.hypot(...d); return d.map(v => v / l); };

  const S0 = { px: 3, py: 1.7, pz: -2, yaw: 0, pitch: 0, recoil: 0 };
  const restM = chain(S0);
  const restDir = norm([tp(restM, muzzle)[0] - tp(restM, grip)[0],
                        tp(restM, muzzle)[1] - tp(restM, grip)[1],
                        tp(restM, muzzle)[2] - tp(restM, grip)[2]]);

  let fail = 0;
  for (const pitch of [-1.2, -0.6, 0, 0.6, 1.2]) {
    for (const yaw of [0, 0.9, 2.5, 4.4]) {
      const S = { px: 3, py: 1.7, pz: -2, yaw, pitch, recoil: 0 };
      const M = chain(S);
      const mw = tp(M, muzzle), gw = tp(M, grip);
      // expected direction: restDir transformed by RY(yaw) * RX(pitch).
      // restDir was measured with the chain at pitch 0 (RX angle -0.12); the
      // moved sample uses -(pitch+0.12). Since RY(PI)*RX(a) = RX(-a)*RY(PI),
      // the rigid part between the two samples is exactly RY(yaw)*RX(pitch)
      // (verified against the trace: dot = 1.0000 at every sampled pitch/yaw).
      const eM = vm.runInContext(`m4mul(m4RY(${yaw}), m4RX(${pitch}))`, ctx);
      const exp = norm(tp(eM, restDir));
      const dir = norm([mw[0] - gw[0], mw[1] - gw[1], mw[2] - gw[2]]);
      const dd = dir[0] * exp[0] + dir[1] * exp[1] + dir[2] * exp[2];
      // depth + framing: camera basis (render.js)
      const cyw = Math.cos(yaw), syw = Math.sin(yaw);
      const cp = Math.cos(pitch), sp = Math.sin(pitch);
      const fwd = [-syw * cp, sp, -cyw * cp];
      const rgt = [cyw, 0, -syw];
      const upv = [rgt[1] * fwd[2] - rgt[2] * fwd[1], rgt[2] * fwd[0] - rgt[0] * fwd[2], rgt[0] * fwd[1] - rgt[1] * fwd[0]];
      const cam = v => {
        const d = [v[0] - S.px, v[1] - S.py, v[2] - S.pz];
        return [d[0] * rgt[0] + d[1] * rgt[1] + d[2] * rgt[2],
                d[0] * upv[0] + d[1] * upv[1] + d[2] * upv[2],
                d[0] * fwd[0] + d[1] * fwd[1] + d[2] * fwd[2]];
      };
      const gc = cam(gw), mc = cam(mw);
      const persp = 1 / Math.tan(1.22 / 2); // S.fov = PLAYER.fov (config.js)
      const ndcX = gc[0] * persp / (16 / 9 * gc[2]), ndcY = gc[1] * persp / gc[2];
      // the camera-basis hold must put the gun's grip at a FIXED screen spot
      // (ndc 0.26, -1.21) at every pitch — this is the "follows the cursor"
      // guarantee (the old world-space hold slid it to ndcY -4.4 at pitch 1.2)
      const ok = dd > 0.999 && mc[2] > 0.05 && gc[2] > 0.05
        && Math.abs(ndcX - 0.26) < 0.03 && Math.abs(ndcY + 1.21) < 0.03;
      if (!ok) { fail++; console.log('FAIL', 'pitch', pitch.toFixed(2), 'yaw', yaw, 'dd', dd.toFixed(4), 'gdepth', gc[2].toFixed(2), 'mdepth', mc[2].toFixed(2), 'ndc', ndcX.toFixed(2), ndcY.toFixed(2)); }
    }
  }
  if (fail) { console.log('FAILURES', fail); process.exit(1); }
  console.log('VIEWMODEL TRACKS AIM (20 yaw/pitch combos, rigid rotation)');
})().catch(e => { console.error('ERR', e); process.exit(1); });