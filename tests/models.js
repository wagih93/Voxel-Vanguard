/* test: parse the duck with models.js helpers, verify fitted bounds.
   (models-all.js covers every other model; this one is a quick smoke check
   of the same code path on a small file.) */
const fs = require('fs'), vm = require('vm');
const ctx = { console, Math, Float32Array, Uint16Array, Uint32Array, TextDecoder, Promise,
  Infinity, Number, JSON, DataView, Array, ArrayBuffer };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('js/util.js', 'utf8'), ctx);
const src = fs.readFileSync('js/models.js', 'utf8');
const body = src.slice(src.indexOf('/* --- GLB / glTF parsing'), src.indexOf('/* --- validate'));
vm.runInContext(body, ctx);

(async () => {
  const buf = fs.readFileSync('assets/models/duck.glb');
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const list = await vm.runInContext('parseGLTFBuffer', ctx)(ab, 'assets/models/duck.glb');
  console.log('duck meshes:', list.length);
  if (list.length !== 1) { console.log('EXPECTED 1 MESH'); process.exit(1); }
  const P = vm.runInContext('fitMesh', ctx)(list[0], 2.2);
  let maxy = -1e9;
  for (let i = 1; i < P.length; i += 3) maxy = Math.max(maxy, P[i]);
  console.log({ verts: P.length / 3, finite: P.every(Number.isFinite), maxy: +maxy.toFixed(3) });
  if (!P.every(Number.isFinite) || Math.abs(maxy - 2.2) > 0.01) { console.log('FIT FAIL duck'); process.exit(1); }
  console.log('MODELS PARSE OK');
})().catch(e => { console.error('ERR', e); process.exit(1); });