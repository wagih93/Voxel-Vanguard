/* test: parse duck.glb + box.glb with models.js helpers, verify fitted bounds */
const fs = require('fs'), vm = require('vm');
const ctx = { console, Math, Float32Array, Uint16Array, TextDecoder, Promise };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('js/util.js', 'utf8'), ctx);
const src = fs.readFileSync('js/models.js', 'utf8');
const body = src.slice(src.indexOf('/* --- GLB / glTF parsing'), src.indexOf('/* average face color'));
vm.runInContext(body, ctx);

(async () => {
  for (const f of ['duck', 'box']) {
    const buf = fs.readFileSync('assets/models/' + f + '.glb');
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const list = await vm.runInContext('parseGLTFBuffer', ctx)(ab, 'assets/models/' + f + '.glb');
    console.log(f, 'meshes:', list.length);
    for (const m of list) {
      const P = vm.runInContext('fitMesh', ctx)(m, 2.2);
      let miny = 1e9, maxy = -1e9, minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
      for (let i = 0; i < P.length; i += 3) {
        miny = Math.min(miny, P[i + 1]); maxy = Math.max(maxy, P[i + 1]);
        minx = Math.min(minx, P[i]); maxx = Math.max(maxx, P[i]);
        minz = Math.min(minz, P[i + 2]); maxz = Math.max(maxz, P[i + 2]);
      }
      const fin = P.every(Number.isFinite);
      console.log(' ', { verts: P.length / 3, finite: fin, y: [miny, maxy], x: [minx, maxx], z: [minz, maxz].map(v => +v.toFixed(2)) });
      if (!fin || Math.abs(maxy - 2.2) > 0.01) { console.log('FIT FAIL', f); process.exit(1); }
    }
  }
  console.log('MODELS PARSE OK');
})().catch(e => { console.error('ERR', e); process.exit(1); });