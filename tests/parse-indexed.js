/* test: indexed glTF primitives expand to the right triangle count, and
   flat/degenerate geometry is handled without NaN */
const fs = require('fs'), vm = require('vm');
const ctx = { console, Math, Float32Array, Uint16Array, Uint32Array, TextDecoder, Promise,
  Infinity, Number, JSON, DataView, Array, ArrayBuffer, Uint8Array, Int16Array };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('js/util.js', 'utf8'), ctx);
const src = fs.readFileSync('js/models.js', 'utf8');
const body = src.slice(src.indexOf('/* --- texture average'), src.indexOf('/* --- validate'));
vm.runInContext(body, ctx);

let fail = 0;
const check = (name, cond) => { console.log(cond ? 'OK  ' : 'FAIL', name); if (!cond) fail++; };

/* 1. indexed cube (8 verts, 36 indices) expands to 36 verts */
function glb(json, binJson) {
  const enc = s => { const b = new TextEncoder().encode(s); const p = (4 - b.length % 4) % 4; return new Uint8Array(b.length + p).fill(0).map((v, i) => i < b.length ? b[i] : 0x20).buffer; };
  const jbuf = enc(JSON.stringify(json));
  const bbuf = binJson ? (() => { const u = new Uint8Array(binJson); const p = (4 - u.length % 4) % 4; const o = new Uint8Array(u.length + p); o.set(u); return o.buffer; })() : null;
  const total = 12 + 8 + jbuf.byteLength + (bbuf ? 8 + bbuf.byteLength : 0);
  const out = new ArrayBuffer(total);
  const dv = new DataView(out);
  dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, jbuf.byteLength, true); dv.setUint32(16, 0x4E4F534A, true);
  new Uint8Array(out, 20, jbuf.byteLength).set(new Uint8Array(jbuf));
  let off = 20 + jbuf.byteLength;
  if (bbuf) { dv.setUint32(off, bbuf.byteLength, true); dv.setUint32(off + 4, 0x004E4942, true); new Uint8Array(out, off + 8, bbuf.byteLength).set(new Uint8Array(bbuf)); off += 8 + bbuf.byteLength; }
  return out;
}
const f32 = a => { const b = new Float32Array(a); const u = new Uint8Array(b.buffer); const p = (4 - u.length % 4) % 4; const o = new Uint8Array(u.length + p); o.set(u); return o; };
const u16 = a => { const b = new Uint16Array(a); return new Uint8Array(b.buffer); };

const cubePos = [-1, -1, -1, 1, -1, -1, 1, 1, -1, -1, 1, -1, -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1];
const cubeIdx = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 0, 3, 2, 0, 2, 1, 4, 5, 1, 4, 1, 5, 6, 7, 3, 6, 3, 7];
const bin = new Uint8Array(f32(cubePos).byteLength + u16(cubeIdx).byteLength);
bin.set(f32(cubePos), 0); bin.set(u16(cubeIdx), f32(cubePos).byteLength);
const json = {
  scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
  accessors: [
    { bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', min: [-1, -1, -1], max: [1, 1, 1] },
    { bufferView: 1, componentType: 5123, count: 36, type: 'SCALAR' },
  ],
  bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 96 }, { buffer: 0, byteOffset: 96, byteLength: 72 }],
  buffers: [{ byteLength: bin.byteLength }],
};
(async () => {
  const list = await vm.runInContext('parseGLTFBuffer', ctx)(glb(json, bin), 'mem.glb');
  check('indexed cube -> 1 mesh', list.length === 1);
  check('indexed cube -> 36 verts', list[0] && list[0].P.length === 108);
  const P = list[0].P;
  let nan = false; for (let i = 0; i < P.length; i++) if (!isFinite(P[i])) nan = true;
  check('indexed cube finite', !nan);

  /* flat mesh (y-span 0) fits via horizontal extent, no NaN */
  const flat = {
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [2, 0, 2] }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
    buffers: [{ byteLength: 36 }],
  };
  const fbin = new Uint8Array(f32([0, 0, 0, 2, 0, 0, 0, 0, 2]).buffer);
  const list2 = await vm.runInContext('parseGLTFBuffer', ctx)(glb(flat, fbin), 'flat.glb');
  const P2 = vm.runInContext('fitMesh', ctx)(list2[0], 2.0);
  let maxr = 0; for (let i = 0; i < P2.length; i += 3) maxr = Math.max(maxr, Math.abs(P2[i]), Math.abs(P2[i + 2]));
  check('flat mesh fits horizontally', Math.abs(maxr - 1) < 0.01 && P2.every(Number.isFinite));

  if (fail) { console.log('FAILURES:', fail); process.exit(1); }
  console.log('INDEXED/FLAT OK');
})().catch(e => { console.error('ERR', e); process.exit(1); });