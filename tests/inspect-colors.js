/* dev helper: dump material/color/texture info for every glb under assets/models */
const fs = require('fs');

function findGlbs(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = dir + '/' + e.name;
    if (e.isDirectory()) out.push(...findGlbs(p));
    else if (p.endsWith('.glb')) out.push(p);
  }
  return out;
}

function parseGlb(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let json;
  let off = 12;
  while (off + 8 <= dv.byteLength) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    if (type === 0x4E4F534A) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf.buffer, buf.byteOffset + off + 8, len)));
    off += 8 + len;
  }
  return json;
}

for (const f of findGlbs('assets/models')) {
  const j = parseGlb(fs.readFileSync(f));
  const mats = (j.materials || []).map(m => {
    const pbr = m.pbrMetallicRoughness || {};
    return (m.name || '?') + ' base=' + (pbr.baseColorFactor ? pbr.baseColorFactor.map(v => v.toFixed(2)).join(',') : '1,1,1,1') +
      (pbr.baseColorTexture ? ' TEX' : '');
  });
  let withCol0 = 0, total = 0, withTex = 0;
  for (const mesh of j.meshes || []) for (const prim of mesh.primitives || []) {
    total++;
    if (prim.attributes.COLOR_0 !== undefined) withCol0++;
    const m = prim.material !== undefined ? j.materials[prim.material] : null;
    if (m && m.pbrMetallicRoughness && m.pbrMetallicRoughness.baseColorTexture) withTex++;
  }
  console.log('===', f);
  console.log('  prims:', total, 'with COLOR_0:', withCol0, 'with texture:', withTex);
  console.log('  materials:', mats.length ? mats.join(' | ') : '(none)');
}