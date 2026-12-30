"use strict";
/* ============ main.js — boot + frame loop ============ */

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  try {
    if (S.state === 'play') update(dt);
    render(dt);
  } catch (err) { console.error(err); }
}

showScreen('title');
requestAnimationFrame(frame);