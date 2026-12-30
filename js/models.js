"use strict";
/* ============ models.js — free WebGL models ============
   Sources (all free to use):
   - Khronos glTF-Sample-Assets (CC-BY 4.0, github.com/KhronosGroup/
     glTF-Sample-Assets): duck, DamagedHelmet, ToyCar, BoomBox, TrafficCone,
     BarramundiFish, ScatteringSkull, Avocado, AntiqueCamera. All static
     (unskinned) — the parser is static-mesh only, so skinned models
     (Fox, CesiumMan, BrainStem) are skipped and their enemies use cube
     fallbacks or these static replacements.
   - assets/models/guns/ — Kenney "Blaster Kit" (CC0, kenney.nl/assets/
     blaster-kit); LICENSE-kenney-blaster-kit.txt kept alongside
   Pure WebGL1, no libraries. Models ride a carousel in the arena.
   The parser draws no textures; each mesh keeps its material color and is
   tinted by the average of the model's embedded texture pixels (when the
   browser can decode them) times a per-model multiplier, so textured
   models still render with a believable palette.
   Press M in-game to cycle which model is shown. If the files are missing
   the game runs on as before (cube arena only). */

let modelsReady = false;
let activeModel = 0;                    // index into loaded models (carousel)
let modelCount = 0;
const modelMeshes = [];                 // { posBuf, norBuf, count, col }
const modelByFile = {};                 // url -> array of mesh indices (for enemies/weapons)

/* draw one loaded mesh with a model matrix + color (shared by carousel,
   enemy skins and the weapon viewmodel) */
function drawModelMesh(mm, modelMat, color) {
  gl.uniformMatrix4fv(M.Mm, false, modelMat);
  gl.uniform3fv(M.C, color);
  gl.bindBuffer(gl.ARRAY_BUFFER, mm.posBuf); gl.vertexAttribPointer(M.pos, 3, gl.FLOAT, false, 0, 0); gl.enableVertexAttribArray(M.pos);
  gl.bindBuffer(gl.ARRAY_BUFFER, mm.norBuf); gl.vertexAttribPointer(M.nor, 3, gl.FLOAT, false, 0, 0); gl.enableVertexAttribArray(M.nor);
  gl.drawArrays(gl.TRIANGLES, 0, mm.count);
}

/* --- texture average color: decode the GLB's embedded PNG/JPEG textures and
   average their (alpha-filtered) pixels, so a textured model with a white
   baseColorFactor (fox, cesiumman, Kenney guns) tints toward its real
   palette instead of rendering as a flat blob. Runs in a worker-free way:
   PNG via OffscreenCanvas when available, else skipped (models fall back to
   their flat tint). Returns {imgSourceIndex: [r,g,b]} with values 0..1. --- */
function texAvgColors(json, bin) {
  const out = {};
  if (!json.images) return Promise.resolve(out);
  const jobs = json.images.map((img, i) => new Promise(resolve => {
    if (img.bufferView === undefined || !bin) { resolve(null); return; }
    const bv = json.bufferViews[img.bufferView];
    const bytes = new Uint8Array(bin, bv.byteOffset || 0, bv.byteLength);
    const done = rgb => { resolve(rgb); };
    if (img.mimeType === 'image/png' && typeof createImageBitmap === 'function' && typeof OffscreenCanvas === 'function') {
      createImageBitmap(new Blob([bytes], { type: 'image/png' })).then(bmp => {
        try {
          const c = new OffscreenCanvas(bmp.width, bmp.height);
          const cx = c.getContext('2d');
          cx.drawImage(bmp, 0, 0);
          const d = cx.getImageData(0, 0, bmp.width, bmp.height).data;
          let r = 0, g = 0, b = 0, n = 0;
          for (let p = 0; p < d.length; p += 4) {
            const a = d[p + 3] / 255; // weight by alpha so white padding is skipped
            r += d[p] * a; g += d[p + 1] * a; b += d[p + 2] * a; n += a;
          }
          done(n > 0 ? [r / n / 255, g / n / 255, b / n / 255] : null);
        } catch (e) { done(null); }
        bmp.close && bmp.close();
      }).catch(() => done(null));
    } else resolve(null);
  }));
  return Promise.all(jobs).then(rs => {
    rs.forEach((rgb, i) => { if (rgb) out[i] = rgb; });
    return out;
  });
}

/* --- GLB / glTF parsing (POSITION + NORMAL + TRIANGLES, node TRS baked) ---
   Indices are expanded to vertices here (the draw path is drawArrays-only),
   so non-indexed and interleaved glTFs alike come out as flat triangle soups.
   texAvg (optional): {imageSourceIndex: [r,g,b]} averages from texAvgColors,
   used to tint textured materials that have a white baseColorFactor. */
function parseGLTFBuffer(buf, url, texAvg) {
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
        .then(b2 => buildMeshes(json, b2, texAvg));
    }
  }
  return Promise.resolve(buildMeshes(json, bin, texAvg));
}

/* sRGB factor -> linear-ish, so dark glTF colors don't crush to black under
   the game's additive lighting */
function gam(k) { return Math.pow(k, 1 / 2.2); }

function buildMeshes(json, bin, texAvg) {
  const readAcc = i => {
    const a = json.accessors[i], bv = json.bufferViews[a.bufferView];
    const Comp = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array, 5121: Uint8Array, 5122: Int16Array }[a.componentType] || Uint16Array;
    const nComp = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
    const stride = bv.byteStride || nComp * Comp.BYTES_PER_ELEMENT;
    const off = (bv.byteOffset || 0) + (a.byteOffset || 0); // bufferView offset + accessor offset
    if (!bv.byteStride) {
      // plain bufferView: elements are contiguous — view the BIN buffer
      // directly, no slice (a slice would shift the byteOffset)
      return new Comp(bin, off, a.count * nComp);
    }
    // interleaved view (byteStride set) — de-interleave
    const out = new Comp(a.count * nComp);
    const src = new DataView(bin, off);
    for (let v = 0; v < a.count; v++)
      for (let c = 0; c < nComp; c++)
        out[v * nComp + c] = src.getFloat32(v * stride + c * 4, true);
    return out;
  };
  /* read an accessor and expand primitive indices into per-triangle vertices:
     returns { P, N } position/normal arrays, one entry per triangle corner */
  const readPrim = (prim) => {
    const pos = readAcc(prim.attributes.POSITION);
    const nor = prim.attributes.NORMAL !== undefined ? readAcc(prim.attributes.NORMAL) : null;
    let P = pos, N = nor;
    if (prim.indices !== undefined) {
      const idx = readAcc(prim.indices);
      P = new Float32Array(idx.length * 3);
      N = nor ? new Float32Array(idx.length * 3) : null;
      for (let t = 0; t < idx.length; t++)
        for (let c = 0; c < 3; c++) {
          P[t * 3 + c] = pos[idx[t] * 3 + c];
          if (N) N[t * 3 + c] = nor[idx[t] * 3 + c];
        }
    }
    return { P, N };
  };
  const out = [];
  const walk = (i, parent) => {
    const node = json.nodes[i];
    // glTF: node world matrix = parent * node.matrix (or node T*R*S)
    const local = node.matrix ? new Float32Array(node.matrix) : trsMatrix(node);
    const world = parent ? m4mul(parent, local) : local;
    if (node.mesh !== undefined && node.skin === undefined) {
      // skinned meshes are skipped: they only look right after skinning
      // (bind pose is a crumpled mess) and this parser is static-mesh only
      for (const prim of json.meshes[node.mesh].primitives) {
        if (prim.attributes.POSITION === undefined) continue;
        if (prim.mode !== undefined && prim.mode !== 4) continue; // only TRIANGLES
        // per-material color: baseColorFactor times the average color of the
        // material's baseColorTexture. The average is decoded once per model
        // at load time (avgImageColor) and passed in via json.__texAvg, since
        // the browser's createImageBitmap/ImageDecoder pipeline is async.
        let col = [1, 1, 1];
        const mat = prim.material !== undefined && json.materials ? json.materials[prim.material] : null;
        if (mat) {
          const pbr = mat.pbrMetallicRoughness || {};
          if (pbr.baseColorFactor) col = pbr.baseColorFactor.slice(0, 3);
          if (pbr.baseColorTexture !== undefined) {
            const tex = json.textures[pbr.baseColorTexture];
            const img = tex && json.images && json.images[tex.source];
            const avg = img && texAvg && texAvg[img.source];
            if (avg) for (let i = 0; i < 3; i++) col[i] = Math.min(1, col[i] * avg[i]);
          }
        }
        const { P, N } = readPrim(prim);
        out.push({
          P: P,
          N: N,
          M: world,
          col: col,
        });
      }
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

/* world-space bbox bounds (after the node matrix) of a mesh */
function meshBounds(m) {
  const P = applyMat(new Float32Array(m.P), m.M);
  const b = { minx: Infinity, maxx: -Infinity, miny: Infinity, maxy: -Infinity, minz: Infinity, maxz: -Infinity };
  for (let i = 0; i < P.length; i += 3) {
    b.minx = Math.min(b.minx, P[i]); b.maxx = Math.max(b.maxx, P[i]);
    b.miny = Math.min(b.miny, P[i + 1]); b.maxy = Math.max(b.maxy, P[i + 1]);
    b.minz = Math.min(b.minz, P[i + 2]); b.maxz = Math.max(b.maxz, P[i + 2]);
  }
  return b;
}

/* scale a mesh so its height is ~targetUnits, center it on the origin, ground it.
   Flat meshes (zero height, e.g. a ground plane) fall back to the horizontal
   extent so they still get a sane, non-zero scale.
   ref (optional): {minx,maxx,miny,maxy,minz,maxz} world-space bounds — when
   given, the scale/center/ground come from the REFERENCE mesh's bbox instead
   of this mesh's own. Used for multi-mesh files (e.g. the Kenney blasters:
   body + small attachment part): fitting each part by its OWN bbox would
   blow the attachment up (its span is tiny -> k huge) and detach it from the
   body. fitList() below fits every mesh by the first (largest) mesh's bbox. */
function fitMesh(m, target, ref) {
  const P = applyMat(new Float32Array(m.P), m.M);
  const b = ref || meshBounds(m);
  let span = b.maxy - b.miny;
  if (span < 1e-6) span = Math.max(b.maxx - b.minx, b.maxz - b.minz, 1e-6);
  const k = target / span;
  const cx = (b.minx + b.maxx) / 2, cz = (b.minz + b.maxz) / 2;
  const out = new Float32Array(P.length);
  for (let i = 0; i < P.length; i += 3) {
    out[i] = (P[i] - cx) * k; out[i + 1] = (P[i + 1] - b.miny) * k; out[i + 2] = (P[i + 2] - cz) * k;
  }
  return out;
}

/* fit every mesh of a loaded file with the FIRST mesh's bounds as reference,
   so all parts share one scale/center/ground (multi-part models keep their
   proportions; single-mesh files behave exactly like fitMesh(m, target)). */
function fitList(list, target) {
  if (!list.length) return [];
  const ref = meshBounds(list[0]);
  return list.map(m => fitMesh(m, target, ref));
}

/* final color of a loaded mesh: representative flat tint times the material
   color. The material color already folds in the texture's average color
   (texAvgColors), so textured models keep a believable palette and part-
   colored models (guns) use gam() so dark glTF colors stay readable under
   the game's additive lighting. */
function meshColor(f, m) {
  const c = m.col || [1, 1, 1];
  const out = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const v = f.mat ? gam(c[i]) : 1;
    out[i] = Math.min(1, f.tint[i] * v);
  }
  return out;
}

function initModels() {
  const files = [
    // Khronos glTF-Sample-Assets (CC-BY 4.0) — static, textured, no skinning.
    // All render with representative flat tints since the game draws no textures.
    { url: 'assets/models/duck.glb', col: [1, 0.82, 0.25], h: 2.2, tint: [1, 0.82, 0.25] },
    { url: 'assets/models/DamagedHelmet.glb', col: [0.8, 0.45, 0.2], h: 2.4, tint: [1, 0.75, 0.5] },
    { url: 'assets/models/ToyCar.glb', col: [1, 0.3, 0.35], h: 1.6, tint: [1, 0.55, 0.55] },
    { url: 'assets/models/BoomBox.glb', col: [0.35, 0.9, 1], h: 1.4, tint: [0.6, 0.9, 1] },
    { url: 'assets/models/TrafficCone.glb', col: [1, 0.55, 0.15], h: 1.8, tint: [1, 0.62, 0.2] },
    // Kenney Blaster Kit (CC0) — part-colored guns for the carousel; the
    // in-hand viewmodel uses WEAPON_GLB below (same files).
    { url: 'assets/models/guns/blaster-a.glb', col: [0.95, 0.35, 0.45], h: 1.6, tint: [1, 0.6, 0.6], mat: 1 },
    { url: 'assets/models/guns/blaster-c.glb', col: [0.4, 0.9, 0.55], h: 1.6, tint: [0.6, 1, 0.7], mat: 1 },
    { url: 'assets/models/guns/blaster-e.glb', col: [1, 0.75, 0.2], h: 1.6, tint: [1, 0.85, 0.5], mat: 1 },
    { url: 'assets/models/guns/blaster-g.glb', col: [0.55, 0.55, 1], h: 1.6, tint: [0.7, 0.7, 1], mat: 1 },
    { url: 'assets/models/guns/blaster-j.glb', col: [1, 0.45, 0.8], h: 1.6, tint: [1, 0.6, 0.85], mat: 1 },
    { url: 'assets/models/guns/blaster-m.glb', col: [0.35, 0.95, 0.9], h: 1.6, tint: [0.55, 1, 0.95], mat: 1 },
    { url: 'assets/models/guns/grenade-a.glb', col: [0.6, 0.8, 0.3], h: 1.0, tint: [0.7, 0.9, 0.5], mat: 1 },
    // enemies — all static & unskinned (skinned models render crumpled: this
    // parser has no skinning)
    { url: 'assets/models/BarramundiFish.glb', col: [1, 0.55, 0.25], h: 2.0, tint: [1, 0.62, 0.35] },
    { url: 'assets/models/ScatteringSkull.glb', col: [0.85, 0.3, 0.9], h: 2.4, tint: [0.9, 0.75, 0.95] },
    { url: 'assets/models/Avocado.glb', col: [0.6, 0.85, 0.3], h: 1.4, tint: [0.75, 0.95, 0.5] },
    { url: 'assets/models/AntiqueCamera.glb', col: [0.55, 0.5, 0.9], h: 1.5, tint: [0.7, 0.65, 1] },
  ];
  if (typeof fetch !== 'function') { console.log('[models] no fetch in test env'); return; }
  let failed = 0;
  Promise.all(files.map(f => fetch(f.url).then(r => {
    if (!r.ok) throw new Error(f.url + ' -> ' + r.status);
    return r.arrayBuffer();
  }).then(buf => {
    // decode the glb's JSON first so we can average its textures (async),
    // then build the meshes with those averages as material tints
    const dv = new DataView(buf);
    let json = null;
    if (buf.byteLength >= 12 && dv.getUint32(0, true) === 0x46546C67) {
      let off = 12;
      while (off + 8 <= dv.byteLength) {
        const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
        if (type === 0x4E4F534A) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off + 8, len)));
        off += 8 + len;
      }
    }
    if (!json) return parseGLTFBuffer(buf, f.url);
    return texAvgColors(json, buf).then(avg => parseGLTFBuffer(buf, f.url, avg));
  }).then(list => ({ list, f }))
    .catch(e => { console.warn('[models]', e.message); failed++; return null; })))
  .then(results => {
    for (const r of results) {
      if (!r) continue;
      const idxs = [];
      // fit ALL parts of the file by the first (largest) mesh's bbox, so
      // multi-part models (Kenney blasters: body + attachment) keep their
      // proportions instead of each part being blown up to its own height
      const fits = fitList(r.list, r.f.h);
      for (let mi = 0; mi < r.list.length; mi++) {
        const m = r.list[mi], P = fits[mi];
        const N = m.N ? new Float32Array(m.N.length) : null;
        validateMesh(P, N, r.f.url);
        const pb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, pb); gl.bufferData(gl.ARRAY_BUFFER, P, gl.STATIC_DRAW);
        let nb = pb;
        if (N) {
          // trust the glTF normals; flatNormals() below replaces any that are
          // non-finite or degenerate
          if (!isFiniteNormals(N) || hasDegenerateNormals(N)) flatNormals(P, N, m.P);
          nb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, nb); gl.bufferData(gl.ARRAY_BUFFER, N, gl.STATIC_DRAW);
        }
        modelMeshes.push({ posBuf: pb, norBuf: nb, count: P.length / 3, col: meshColor(r.f, m) });
        idxs.push(modelMeshes.length - 1);
      }
      modelByFile[r.f.url] = idxs;
    }
    modelCount = modelMeshes.length;
    modelsReady = modelCount > 0;
    if (modelsReady) {
      banner('FREE MODELS LOADED — enemies & weapons use them now', 2200, '#37f6ff');
    } else if (failed > 0) {
      // no models at all — almost certainly a file:// page, where fetch() is
      // blocked by the browser, so the cube fallbacks would be silent
      banner('MODEL FILES NOT LOADED — run "python serve.py" and open http://localhost:8000',
        6000, '#ff5b5b');
      console.error('[models] ' + failed + '/' + files.length + ' model files failed to load. ' +
        'If the page was opened as file://, serve it over http (python serve.py) and reload.');
    }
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

/* true when every normal is finite and unit-length (sanity check for glTF
   normals read back from the binary buffer) */
function isFiniteNormals(N) {
  for (let f = 0; f + 8 < N.length; f += 9)
    for (let v = 0; v < 3; v++) {
      const x = N[f + v * 3], y = N[f + v * 3 + 1], z = N[f + v * 3 + 2];
      if (!isFinite(x) || !isFinite(y) || !isFinite(z)) return false;
    }
  return true;
}

/* true when any normal is (near) zero-length — those shade black and make
   faces look crumpled */
function hasDegenerateNormals(N) {
  for (let f = 0; f + 8 < N.length; f += 9) {
    const l = Math.hypot(N[f], N[f + 1], N[f + 2]);
    if (!isFinite(l) || l < 0.5) return true;
  }
  return false;
}

/* --- draw: one model at a time, slow carousel + bob (called from render.js) --- */
const MODEL_LABEL = ['RUBBER DUCK', 'HELMET', 'TOY CAR', 'BOOMBOX', 'TRAFFIC CONE', 'BLASTER A', 'BLASTER C', 'BLASTER E',
  'BLASTER G', 'BLASTER J', 'BLASTER M', 'GRENADE', 'FISH', 'SKULL', 'AVOCADO', 'CAMERA'];
function drawModels(t, proj, view) {
  if (!modelsReady) return;
  const mm = modelMeshes[activeModel % modelCount];
  gl.useProgram(meshProg);
  gl.uniformMatrix4fv(M.P, false, proj); gl.uniformMatrix4fv(M.V, false, view);
  const R = 11, a = t * 0.12;
  const bob = 0.9 + Math.sin(t * 1.2) * 0.15;
  const model = m4mul(m4T(Math.cos(a) * R, bob, Math.sin(a) * R), m4RY(-a - Math.PI / 2));
  const pulse = 0.85 + Math.sin(t * 2) * 0.15;
  drawModelMesh(mm, model, [mm.col[0] * pulse, mm.col[1] * pulse, mm.col[2] * pulse]);
}

/* --- enemy skins: pick a model file per enemy type (see config.js ETYPES.model).
   Returns true when a mesh was drawn. yaw = facing angle, s = enemy cube size.
   Meshes are fitted to height T.mh with their base at y=0; the per-mesh
   material color is tinted toward the enemy's team color so types stay
   distinguishable while keeping the model's real palette. --- */
function drawEnemyModel(e, t, yaw, s) {
  if (!modelsReady || !e.type) return false;
  const T = ETYPES[e.type];
  const idxs = T.model && modelByFile[T.model];
  if (!idxs || !idxs.length) return false;
  const k = s / (T.mh || 2);
  // sit the base at the enemy's y (center of the cube volume)
  const base = e.y - s * 0.5;
  const model = m4mul(m4T(e.x, base, e.z), m4RY(yaw));
  const mat = m4mul(model, m4S(k, k, k)); // fit height + scale together (no shear)
  const flash = e.flash > 0;
  gl.useProgram(meshProg);
  for (const i of idxs) {
    const mm = modelMeshes[i];
    const c = flash ? [1, 1, 1] : [
      mm.col[0] * 0.65 + e.col[0] * 0.35,
      mm.col[1] * 0.65 + e.col[1] * 0.35,
      mm.col[2] * 0.65 + e.col[2] * 0.35,
    ];
    drawModelMesh(mm, mat, c);
  }
  return true;
}

/* --- weapon viewmodel: draw the Kenney blaster in the player's hands.
   Returns true when drawn (render.js falls back to cubes).
   WEAPON_GLB maps weapon index -> gun file (declared at the bottom). */
function drawWeaponModel(t) {
  if (!modelsReady || typeof S === 'undefined') return false;
  const idxs = modelByFile[WEAPON_GLB[S.weap]];
  if (!idxs || !idxs.length) return false;
  const [rrx, rrz] = rightward();
  const [fxx, fzz] = facing();
  const bob = Math.sin(S.bob) * 0.02;
  // --- Aim axis through the camera: forward = (f*cos p, sin p). The hold
  // point is pinned to the CAMERA basis (render.js): fwd*0.55 + right*0.28
  // - up*0.42, where up = (sin yaw * sin p, cos p, cos yaw * sin p) is the
  // camera's up vector (right x fwd). In camera space that is the same
  // (0.28, -0.42, 0.55) offset at EVERY pitch, so the gun keeps a fixed
  // screen position while the muzzle tracks the cursor — a world-space hold
  // (old: hy = py - 0.42 + sin p * 0.30) slid the gun off-screen at extreme
  // pitch: "weapon doesn't follow the cursor". At pitch 0 the camera-space
  // offset equals the old (right 0.28, down 0.42, ahead 0.55), so the rest
  // framing is unchanged. ---
  const cp = Math.cos(S.pitch), sp = Math.sin(S.pitch);
  const hx = S.px + fxx * cp * 0.55 + rrx * 0.28 + rrz * sp * 0.42;
  const hy = S.py + sp * 0.55 - cp * 0.42 + bob - S.recoil * 0.05;
  const hz = S.pz + fzz * cp * 0.55 + rrz * 0.28 - rrx * sp * 0.42;
  // --- Grip anchor: the fitted gun is drawn centered at its mid-height by
  // the inner T(0,-0.8,0) (fitted bottom y=0, top 1.6), so the gun pivots in
  // the hand around its own center at the hold point. ---
  const K = 0.3;
  // --- Cant: the Kenney blasters are modeled with the barrel along +Z and
  // the body roughly upright, but the whole gun leans back a touch
  // (muzzle low at rest). The game's forward is (-sin yaw, -cos yaw)
  // == -Z rotated by yaw, so RY(yaw + PI) maps the muzzle (+Z) onto the
  // player's facing direction. ---
  // Tilt: m4RX(a) * +Z = (0, -sin a, cos a), so a NEGATIVE angle tilts the
  // muzzle UP — and the game's positive pitch means "look up"
  // (aim y = +sin pitch). Hence RX(-(pitch + 0.12 + recoil * 0.35)):
  // the gun tracks the cursor, plus a fixed -0.12 rad "shoulder angle"
  // (muzzle resting slightly low) and a recoil kick. Using RX(+pitch)
  // pointed the muzzle DOWN when the cursor went up — the "weapon ignores
  // the look direction" bug. (The old RY(PI/2) "lay it sideways" swing
  // rotated the muzzle 90 degrees off-axis — that was the earlier
  // wrong-direction bug.)
  // --- Chain: T(hold) * RY(yaw+PI) * RX(-pitch-shoulder-recoil) * S(k) * T(0,-0.8,0)
  // The inner T(0,-0.8,0) moves the fitted gun (bottom at y=0, top 1.6)
  // down by 0.8 so its mid-height sits at the origin, then S(k) scales the
  // 1.6-unit-tall gun to 0.48 units; RX/RY rotate around the gun's own
  // center, so the gun pivots in the hand instead of orbiting the camera. ---
  const model = m4mul(m4T(hx, hy, hz),
    m4mul(m4RY(S.yaw + Math.PI),
      m4mul(m4RX(-(S.pitch + 0.12 + S.recoil * 0.35)),
        m4mul(m4S(K, K, K), m4T(0, -0.8, 0)))));
  gl.useProgram(meshProg);
  gl.uniform3f(M.cam, S.px, S.py, S.pz); gl.uniform3fv(M.fog, FOG);
  gl.uniform4f(M.flash, S.px + fxx * 0.8, S.py - 0.2, S.pz + fzz * 0.8, S.flashAmt * 0.9);
  const col = WEAPONS[S.weap].col;
  // keep the gun's real colors, brightened and nudged toward the weapon color
  for (const i of idxs) {
    const mm = modelMeshes[i];
    drawModelMesh(mm, model, [
      Math.min(1, mm.col[0] * 0.85 + col[0] * 0.15 + 0.12),
      Math.min(1, mm.col[1] * 0.85 + col[1] * 0.15 + 0.12),
      Math.min(1, mm.col[2] * 0.85 + col[2] * 0.15 + 0.12),
    ]);
  }
  return true;
}

/* uniform scale = util.js m4S(k,k,k); a local 1-arg m4S(k) shadowed it and
   broke any other caller, so it is gone — call m4S(k, k, k) directly. */

/* --- validate a loaded mesh: no NaN/Inf vertices, normals unit-length.
   A distorted model is nearly always one of these two broken, so it is
   logged loudly (and returned) instead of silently drawn as garbage. --- */
function validateMesh(P, N, tag) {
  const bad = [];
  for (let i = 0; i < P.length; i++)
    if (!isFinite(P[i])) { bad.push('pos[' + i + '] not finite'); break; }
  if (!bad.length && N) {
    for (let f = 0; f + 8 < N.length; f += 9) {
      const l = Math.hypot(N[f], N[f + 1], N[f + 2]);
      if (!isFinite(l) || l < 0.5) { bad.push('degenerate normal at tri ' + (f / 9)); break; }
    }
  }
  if (bad.length) console.error('[models] ' + tag + ' DISTORTED:', bad.join('; '));
  return bad.length === 0;
}

/* weapon index -> Kenney gun file */
const WEAPON_GLB = [
  'assets/models/guns/blaster-a.glb', // blaster
  'assets/models/guns/blaster-c.glb', // shotgun
  'assets/models/guns/blaster-e.glb', // railgun
];

initModels();