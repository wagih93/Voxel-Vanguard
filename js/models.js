"use strict";
/* ============ models.js — free WebGL models (Khronos glTF-Sample-Models) ============
   Loads assets/models/duck.glb + assets/models/box.glb
   (Duck: CC-BY 4.0 — BoxTextured: CC0; source: github.com/KhronosGroup/
   glTF-Sample-Models). Pure WebGL1, no libraries. Models ride a carousel in
   the arena, drawn with the same lit shader (meshProg) via flat vertex colors
   (materials/textures are skipped to keep the retro flat-shaded look).
   Press M in-game to cycle which model is shown. If the files are missing the
   game runs on as before (cube arena only). */

let modelsReady = false;
let activeModel = 0;                    // index into loaded models
let modelCount = 0;
const modelMeshes = [];                 // { posBuf, norBuf, count, col }

/* --- GLB / glTF parsing (POSITION + NORMAL, node TRS baked) --- */
function parseGLTFBuffer(buf, url) {
  const dv = new DataView(buf);
  let json, bin = null;
  if (buf.byteLength >= 12 && dv.getUint32(0, true) === 0x46546C67) { // "glTF"
    let off = 12;
    while (off + 8 <= dv.byteLength) {
      const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
      if (type === 0x4E4F534A) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off + 8, len)));
      else if (type === 0x004E4942) bin = buf.slice(off + 8, off + 8 + len);
      off += 8 + len; // chunk sizes are 4-byte aligned per spec
    }
  } else {
    json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf)));
    if (json.buffers && json.buffers[0] && json.buffers[0].uri) {
      const base = url.slice(0, url.lastIndexOf('/') + 1);
      return fetch(base + json.buffers[0].uri).then(r => r.arrayBuffer())
        .then(b2 => { json.__bin = b2; return buildMeshes(json, b2); });
    }
  }
  return Promise.resolve(buildMeshes(json, bin));
}

function buildMeshes(json, bin) {
  const views = json.bufferViews.map(bv => bin.slice(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength));
  const readAcc = i => {
    const a = json.accessors[i], bv = json.bufferViews[a.bufferView];
    const Comp = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array }[a.componentType];
    const nComp = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
    return new Comp(views[a.bufferView], bv.byteOffset || 0, a.count * nComp);
  };
  const out = [];
  const walk = (i, parent) => {
    const node = json.nodes[i];
    // glTF: node world matrix = parent * node.matrix (or node T*R*S)
    const local = node.matrix ? new Float32Array(node.matrix) : trsMatrix(node);
    const world = parent ? m4mul(parent, local) : local;
    if (node.mesh !== undefined)
      for (const prim of json.meshes[node.mesh].primitives) {
        if (prim.attributes.POSITION === undefined) continue;
        out.push({
          P: readAcc(prim.attributes.POSITION),
          N: prim.attributes.NORMAL !== undefined ? readAcc(prim.attributes.NORMAL) : null,
          M: world,
        });
      }
    for (const c of node.children || []) walk(c, world);
  };
  for (const root of json.scenes[json.scene || 0].nodes) walk(root, null);
  return out;
}

/* translation * rotation(quat) * scale — column-major, glTF order */
function trsMatrix(node) {
  const t = node.translation || [0, 0, 0], q = node.rotation || [0, 0, 0, 1], s = node.scale || [1, 1, 1];
  const [x, y, z, w] = q, m = new Float32Array(16);
  m[0] = (1 - 2 * (y * y + z * z)) * s[0]; m[1] = (2 * (x * y + z * w)) * s[0]; m[2] = (2 * (x * z - y * w)) * s[0];
  m[4] = (2 * (x * y - z * w)) * s[1]; m[5] = (1 - 2 * (x * x + z * z)) * s[1]; m[6] = (2 * (y * z + x * w)) * s[1];
  m[8] = (2 * (x * z + y * w)) * s[2]; m[9] = (2 * (y * z - x * w)) * s[2]; m[10] = (1 - 2 * (x * x + y * y)) * s[2];
  m[12] = t[0]; m[13] = t[1]; m[14] = t[2]; m[15] = 1;
  return m;
}

/* apply a 4x4 column-major matrix to a position array (in place) */
function applyMat(P, m) {
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i], y = P[i + 1], z = P[i + 2];
    P[i] = m[0] * x + m[4] * y + m[8] * z + m[12];
    P[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    P[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
  }
  return P;
}

/* scale a mesh so its height is ~targetUnits, center it on the origin, ground it */
function fitMesh(m, target) {
  const P = applyMat(new Float32Array(m.P), m.M);
  let miny = Infinity, maxy = -Infinity, minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
  for (let i = 0; i < P.length; i += 3) {
    minx = Math.min(minx, P[i]); maxx = Math.max(maxx, P[i]);
    miny = Math.min(miny, P[i + 1]); maxy = Math.max(maxy, P[i + 1]);
    minz = Math.min(minz, P[i + 2]); maxz = Math.max(maxz, P[i + 2]);
  }
  const k = target / (maxy - miny || 1);
  const cx = (minx + maxx) / 2, cz = (minz + maxz) / 2;
  const out = new Float32Array(P.length);
  for (let i = 0; i < P.length; i += 3) {
    out[i] = (P[i] - cx) * k; out[i + 1] = (P[i + 1] - miny) * k; out[i + 2] = (P[i + 2] - cz) * k;
  }
  return out;
}

/* average face color of a mesh — kept for palette tinting helpers */

function initModels() {
  const files = [
    { url: 'assets/models/duck.glb', col: [1, 0.82, 0.25], h: 2.2 },
    { url: 'assets/models/box.glb', col: [0.3, 0.85, 1], h: 2.2 },
  ];
  Promise.all(files.map(f => fetch(f.url).then(r => {
    if (!r.ok) throw new Error(f.url + ' -> ' + r.status);
    return r.arrayBuffer();
  }).then(buf => parseGLTFBuffer(buf, f.url)).then(list => ({ list, f }))
    .catch(e => { console.warn('[models]', e.message); return null; })))
  .then(results => {
    for (const r of results) {
      if (!r) continue;
      for (const m of r.list) {
        const P = fitMesh(m, r.f.h);
        const N = m.N ? new Float32Array(m.N.length) : null;
        const pb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, pb); gl.bufferData(gl.ARRAY_BUFFER, P, gl.STATIC_DRAW);
        let nb = pb;
        if (N) {
          flatNormals(P, N, m.P);
          nb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, nb); gl.bufferData(gl.ARRAY_BUFFER, N, gl.STATIC_DRAW);
        }
        modelMeshes.push({ posBuf: pb, norBuf: nb, count: P.length / 3, col: r.f.col });
      }
    }
    modelCount = modelMeshes.length;
    modelsReady = modelCount > 0;
    if (modelsReady) banner('FREE MODELS LOADED — [M] to cycle', 1600, '#37f6ff');
  });
}

/* flat-shaded normals from triangle positions (per-vertex face normal, unindexed) */
function flatNormals(P, out, src) {
  for (let f = 0; f + 8 < P.length; f += 9) {
    const ax = P[f + 3] - P[f], ay = P[f + 4] - P[f + 1], az = P[f + 5] - P[f + 2];
    const bx = P[f + 6] - P[f], by = P[f + 7] - P[f + 1], bz = P[f + 8] - P[f + 2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (let v = 0; v < 3; v++) { out[f + v * 3] = nx; out[f + v * 3 + 1] = ny; out[f + v * 3 + 2] = nz; }
  }
}

/* --- draw: one model at a time, slow carousel + bob (called from render.js) --- */
const MODEL_LABEL = ['RUBBER DUCK', 'TEXTURE BOX'];
function drawModels(t, proj, view) {
  if (!modelsReady) return;
  const mm = modelMeshes[activeModel % modelCount];
  gl.useProgram(meshProg);
  gl.uniformMatrix4fv(M.P, false, proj); gl.uniformMatrix4fv(M.V, false, view);
  const R = 11, a = t * 0.12;
  const bob = 0.9 + Math.sin(t * 1.2) * 0.15;
  const model = m4mul(m4T(Math.cos(a) * R, bob, Math.sin(a) * R), m4RY(-a - Math.PI / 2));
  gl.uniformMatrix4fv(M.Mm, false, model);
  const pulse = 0.85 + Math.sin(t * 2) * 0.15;
  gl.uniform3fv(M.C, [mm.col[0] * pulse, mm.col[1] * pulse, mm.col[2] * pulse]);
  gl.bindBuffer(gl.ARRAY_BUFFER, mm.posBuf); gl.vertexAttribPointer(M.pos, 3, gl.FLOAT, false, 0, 0); gl.enableVertexAttribArray(M.pos);
  gl.bindBuffer(gl.ARRAY_BUFFER, mm.norBuf); gl.vertexAttribPointer(M.nor, 3, gl.FLOAT, false, 0, 0); gl.enableVertexAttribArray(M.nor);
  gl.drawArrays(gl.TRIANGLES, 0, mm.count);
  gl.useProgram(meshProg);
}

initModels();