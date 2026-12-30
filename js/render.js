"use strict";
/* ============ render.js — 3D scene, viewmodel, popups projection ============ */

let VP = null;

function render(dt) {
  const t = performance.now() / 1000;
  const w = canvas.width, h = canvas.height, asp = w / h;
  const proj = m4persp(S.fov, asp, 0.1, 300);

  const shakeY = (Math.random() - 0.5) * S.shake * 0.35;
  const view = m4mul(m4RX(-S.pitch + shakeY), m4mul(m4RY(-S.yaw), m4T(-S.px, -S.py, -S.pz)));
  VP = m4mul(proj, view);

  gl.clearColor(FOG[0], FOG[1], FOG[2], 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);

  /* sky */
  {
    const cp = Math.cos(S.pitch), sp = Math.sin(S.pitch);
    const cy = Math.cos(S.yaw), sy = Math.sin(S.yaw);
    const F = [-sy * cp, sp, -cy * cp];
    const R = [cy, 0, -sy];
    const up = [R[1] * F[2] - R[2] * F[1], R[2] * F[0] - R[0] * F[2], R[0] * F[1] - R[1] * F[0]];
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(skyProg);
    gl.uniform3fv(SK.R, R); gl.uniform3fv(SK.U, up); gl.uniform3fv(SK.F, F);
    gl.uniform1f(SK.Tan, Math.tan(S.fov / 2)); gl.uniform1f(SK.Asp, asp);
    gl.bindBuffer(gl.ARRAY_BUFFER, bufTri);
    gl.vertexAttribPointer(SK.xy, 2, gl.FLOAT, false, 0, 0); gl.enableVertexAttribArray(SK.xy);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
  }

  /* floor */
  gl.useProgram(gridProg);
  gl.uniformMatrix4fv(G.P, false, proj); gl.uniformMatrix4fv(G.V, false, view);
  gl.uniform3f(G.cam, S.px, S.py, S.pz); gl.uniform3fv(G.fog, FOG);
  gl.uniform1f(G.t, t);
  gl.uniform1f(G.foot, 2.0 * Math.tan(S.fov / 2) / canvas.height);
  gl.bindBuffer(gl.ARRAY_BUFFER, bufFloor);
  gl.vertexAttribPointer(G.pos, 3, gl.FLOAT, false, 0, 0); gl.enableVertexAttribArray(G.pos);
  gl.drawArrays(gl.TRIANGLE_FAN, 0, 4);

  /* cubes */
  gl.useProgram(meshProg);
  gl.uniformMatrix4fv(M.P, false, proj); gl.uniformMatrix4fv(M.V, false, view);
  gl.uniform3f(M.cam, S.px, S.py, S.pz); gl.uniform3fv(M.fog, FOG);
  const [fxx, fzz] = facing();
  gl.uniform4f(M.flash, S.px + fxx * 0.8, S.py - 0.2, S.pz + fzz * 0.8, S.flashAmt * 0.9);

  const SHC = [0.02, 0.008, 0.035];
  function shadow(x, z, r) { drawCube(compose([x, 0.03, z], 0, 0, [r * 2, 0.04, r * 2]), SHC); }

  // arena walls
  const wallC = [0.16, 0.09, 0.34], WH = 2.4;
  for (const [wx, wz, sx, sz] of [[0, -ARENA, ARENA * 2 + 1, 1], [0, ARENA, ARENA * 2 + 1, 1], [-ARENA, 0, 1, ARENA * 2 + 1], [ARENA, 0, 1, ARENA * 2 + 1]])
    drawCube(compose([wx, WH / 2, wz], 0, 0, [sx, WH, sz]), wallC);
  const trimC = [0.62, 0.2, 1.0];
  for (const [wx, wz, sx, sz] of [[0, -ARENA, ARENA * 2 + 1, 0.5], [0, ARENA, ARENA * 2 + 1, 0.5], [-ARENA, 0, 0.5, ARENA * 2 + 1], [ARENA, 0, 0.5, ARENA * 2 + 1]])
    drawCube(compose([wx, WH + 0.1, wz], 0, 0, [sx, 0.22, sz]), trimC);

  // pillars + shadows
  for (const pl of PILLARS) {
    shadow(pl.x, pl.z, pl.w * 0.62);
    drawCube(compose([pl.x, pl.h / 2, pl.z], 0.3, 0, [pl.w, pl.h, pl.w]), [0.22, 0.13, 0.45]);
    drawCube(compose([pl.x, pl.h + 0.08, pl.z], 0.3, 0, [pl.w * 0.8, 0.16, pl.w * 0.8]), [0.9, 0.3, 0.9]);
  }

  // pickups
  for (const p of S.pickups) {
    const bob = 0.5 + Math.sin(p.t * 3) * 0.15;
    const col = p.kind === 'hp' ? [0.33, 1, 0.49] : (p.kind === 'shell' ? [1, 0.6, 0.2] : [0.22, 0.96, 1]);
    const blink = p.t > PICKUP.blinkAt && (Math.sin(p.t * 10) > 0) ? 0.4 : 1;
    drawCube(compose([p.x, bob, p.z], p.t * 2, 0.6, 0.45), [col[0] * blink, col[1] * blink, col[2] * blink]);
    drawCube(compose([p.x, bob, p.z], p.t * 2, 0.6, 0.72), [col[0] * 0.22, col[1] * 0.22, col[2] * 0.22]);
  }

  // enemies + shadows + hp bars (real GLB models when loaded, cubes as fallback)
  for (const e of S.enemies) {
    const s = e.size * e.born;
    shadow(e.x, e.z, e.size * 0.5);
    const c = e.flash > 0 ? [1, 1, 1] : e.col;
    if (!drawEnemyModel(e, t, e.yaw, s)) {
      const ry = e.wob * 0.4 * e.spin + t * 0.5;
      drawCube(compose([e.x, e.y, e.z], ry, Math.sin(e.wob) * 0.15, s), c);
      drawCube(compose([e.x, e.y, e.z], ry, -Math.sin(e.wob) * 0.15, s * 0.55), [c[0] * 0.3, c[1] * 0.3, c[2] * 0.3]);
    }
    if (e.hp < e.maxhp) {
      const bw = e.size * 0.9, by = e.y + e.size * 0.75 + 0.25;
      drawCube(compose([e.x, by, e.z], S.yaw, 0, [bw, 0.12, 0.06]), [0.1, 0.02, 0.05]);
      const frac = Math.max(0, e.hp / e.maxhp);
      drawCube(compose([e.x - bw * (1 - frac) / 2, by, e.z], S.yaw, 0, [bw * frac, 0.14, 0.08]), [1, 0.2, 0.35]);
    }
    if (e.type === 'boss') {
      // spinning crown cubes
      for (let k = 0; k < 3; k++) {
        const a = t * 1.4 + k / 3 * Math.PI * 2;
        drawCube(compose([e.x + Math.cos(a) * e.size * 0.8, e.y + e.size * 0.55, e.z + Math.sin(a) * e.size * 0.8],
          t * 3, 0, 0.5), [1, 0.85, 0.2]);
      }
    }
  }

  // player shadow
  shadow(S.px, S.pz, 0.55);

  // player bullets
  for (const b of S.bullets)
    drawCube(compose([b.x, b.y, b.z], t * 10, 0, b.size), b.col);
  // enemy bullets (pulsing orbs)
  for (const b of S.ebullets) {
    const pu = 0.42 + Math.sin(t * 18) * 0.08;
    drawCube(compose([b.x, b.y, b.z], t * 4, t * 3, pu), b.col);
  }
  // particles
  for (const p of S.parts) {
    const k = Math.min(1, p.life * 2);
    drawCube(compose([p.x, p.y, p.z], p.life * 7, p.life * 5, p.s * k), p.col);
  }

  drawModels(t, proj, view);
  drawViewmodel(t);

  /* floating popups (DOM projected) */
  updatePopups(dt);

  /* HUD + minimap (2D) */
  updateHUD();
  drawMinimap();
}

/* --- weapon viewmodel --- */
function drawViewmodel(t) {
  const bob = Math.sin(S.bob) * 0.03, bob2 = Math.abs(Math.cos(S.bob)) * 0.02;
  const [rrx, rrz] = rightward();
  const [fxx, fzz] = facing();
  const gy = S.py - 0.35 + bob - S.recoil * 0.06;
  const gx = S.px + fxx * 0.55 + rrx * 0.28, gz = S.pz + fzz * 0.55 + rrz * 0.28;
  const tilt = S.pitch;
  if (drawWeaponModel(t)) return; // real GLB blaster held in hand
  if (S.weap === 0) {
    drawCube(compose([gx, gy + bob2, gz], S.yaw, tilt, [0.16, 0.14, 0.5]), [0.12, 0.1, 0.22]);
    drawCube(compose([gx + fxx * 0.3, gy + bob2 - tilt * 0.3, gz + fzz * 0.3], S.yaw, tilt, 0.09),
      S.recoil > 0.5 ? [1, 0.9, 0.3] : [0.5, 0.2, 0.9]);
  } else if (S.weap === 1) {
    drawCube(compose([gx, gy + bob2, gz], S.yaw, tilt, [0.22, 0.18, 0.62]), [0.16, 0.1, 0.18]);
    drawCube(compose([gx + fxx * 0.12 + rrx * 0.06, gy + bob2 - tilt * 0.3, gz + fzz * 0.12 + rrz * 0.06], S.yaw, tilt, [0.07, 0.07, 0.3]), [0.3, 0.16, 0.1]);
    drawCube(compose([gx + fxx * 0.12 - rrx * 0.06, gy + bob2 - tilt * 0.3, gz + fzz * 0.12 - rrz * 0.06], S.yaw, tilt, [0.07, 0.07, 0.3]), [0.3, 0.16, 0.1]);
  } else {
    drawCube(compose([gx, gy + bob2, gz], S.yaw, tilt, [0.12, 0.16, 0.5]), [0.1, 0.09, 0.2]);
    drawCube(compose([gx + fxx * 0.42, gy + bob2 - tilt * 0.42, gz + fzz * 0.42], S.yaw, tilt, [0.06, 0.06, 0.75]),
      S.recoil > 0.4 ? [0.9, 0.7, 1] : [0.35, 0.25, 0.7]);
  }
  if (S.recoil > 0.6)
    drawCube(compose([gx + fxx * 0.7, gy + bob2 - tilt * 0.5, gz + fzz * 0.7], S.yaw, tilt, 0.22), [1, 0.9, 0.4]);
}

/* --- project world-space popups onto the DOM overlay --- */
function updatePopups(dt) {
  for (let i = S.pops.length - 1; i >= 0; i--) {
    const p = S.pops[i]; p.t += dt;
    if (p.t > 1.1) { p.el.remove(); S.pops.splice(i, 1); continue; }
    const cx = VP[0] * p.x + VP[4] * p.y + VP[8] * p.z + VP[12];
    const cy = VP[1] * p.x + VP[5] * p.y + VP[9] * p.z + VP[13];
    const cw = VP[3] * p.x + VP[7] * p.y + VP[11] * p.z + VP[15];
    if (cw < 0.01) { p.el.style.opacity = 0; continue; }
    const sx = (cx / cw * 0.5 + 0.5) * window.innerWidth;
    const sy = (0.5 - cy / cw * 0.5) * window.innerHeight - p.t * 70;
    p.el.style.left = sx + 'px'; p.el.style.top = sy + 'px';
    p.el.style.opacity = Math.max(0, 1 - p.t);
  }
}