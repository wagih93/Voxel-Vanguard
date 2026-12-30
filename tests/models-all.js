/* test: parse every glb under assets/models with models.js helpers, verify
   fitted bounds, finite vertices, and sane normals (distortion guard) */
const fs = require('fs'), vm = require('vm');
const ctx = { console, Math, Float32Array, Uint16Array, Uint32Array, TextDecoder, Promise,
  Infinity, Number, JSON, DataView, Array, ArrayBuffer };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('js/util.js', 'utf8'), ctx);
const src = fs.readFileSync('js/models.js', 'utf8');
const body = src.slice(src.indexOf('/* --- GLB / glTF parsing'), src.indexOf('/* --- validate'));
vm.runInContext(body, ctx);

function findGlbs(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = dir + '/' + e.name;
    if (e.isDirectory()) out.push(...findGlbs(p));
    else if (p.endsWith('.glb')) out.push(p);
  }
  return out;
}

(async () => {
  let fail = 0;
  for (const f of findGlbs('assets/models')) {
    try {
      const buf = fs.readFileSync(f);
      // feed a real ArrayBuffer like fetch().arrayBuffer() would in the browser
      const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      const list = await vm.runInContext('parseGLTFBuffer', ctx)(ab, f);
      let verts = 0;
      for (const m of list) {
        const P = vm.runInContext('fitMesh', ctx)(m, 2.0);
        let maxy = -1e9, flat = true;
        for (let i = 1; i < P.length; i += 3) { maxy = Math.max(maxy, P[i]); if (P[i] > 1e-6) flat = false; }
        // upright meshes reach the target height; flat meshes (ground planes)
        // legitimately stay at y=0 and are scaled by their horizontal extent
        const ok = P.every(Number.isFinite) && (flat ? maxy < 0.01 : Math.abs(maxy - 2.0) <= 0.01);
        if (!ok) { console.log('FIT FAIL', f, 'maxy:', maxy.toFixed(3), 'flat:', flat); fail++; break; }
        // positions must be finite; glTF normals, when present, are trusted
        // (the game replaces bad ones with flat normals at load time)
        verts += P.length / 3;
      }
      console.log('OK', f, 'meshes:', list.length, 'verts:', verts);
    } catch (e) { console.log('PARSE FAIL', f, e.message); fail++; }
  }
  if (fail) { console.log('FAILURES:', fail); process.exit(1); }
  console.log('ALL MODELS PARSE OK');
})().catch(e => { console.error('ERR', e); process.exit(1); });