"use strict";
/* ============ audio.js — WebAudio sfx synth + ambient drone ============ */

let AC = null, drone = null;

function audio() {
  try {
    if (!AC) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return null;
      AC = new Ctor();
    }
  } catch (e) { return null; }
  return AC;
}

function beep(type, f0, f1, dur, vol) {
  if (!AC) return;
  const t = AC.currentTime, o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(AC.destination); o.start(t); o.stop(t + dur + 0.02);
}

function boom(vol, fq) {
  if (!AC) return;
  const t = AC.currentTime, len = 0.4 * AC.sampleRate;
  const buf = AC.createBuffer(1, len, AC.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.4);
  const s = AC.createBufferSource(); s.buffer = buf;
  const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = fq || 900;
  const g = AC.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
  s.connect(f).connect(g).connect(AC.destination); s.start(t);
}

function startDrone() {
  if (!AC || drone) return;
  const o = AC.createOscillator(), g = AC.createGain(), f = AC.createBiquadFilter();
  o.type = 'sawtooth'; o.frequency.value = 55; f.type = 'lowpass'; f.frequency.value = 220;
  g.gain.value = 0.028;
  const l = AC.createOscillator(), lg = AC.createGain(); l.frequency.value = 0.4; lg.gain.value = 60;
  l.connect(lg).connect(f.frequency); l.start();
  o.connect(f).connect(g).connect(AC.destination); o.start();
  drone = o;
}

const sfx = {
  shoot() { beep('square', 760, 180, 0.09, 0.10); },
  shotgun() { beep('square', 300, 70, 0.22, 0.18); boom(0.12, 1600); },
  rail() { beep('sawtooth', 120, 1400, 0.18, 0.12); beep('sine', 900, 120, 0.3, 0.14); },
  hit() { beep('square', 320, 120, 0.07, 0.09); },
  kill() { boom(0.22); beep('triangle', 200, 40, 0.25, 0.16); },
  bossKill() { boom(0.4, 500); beep('triangle', 160, 30, 0.6, 0.22); beep('square', 80, 900, 0.5, 0.1); },
  hurt() { beep('sawtooth', 140, 60, 0.25, 0.2); },
  dash() { beep('sine', 300, 900, 0.12, 0.10); },
  orb() { beep('square', 500, 260, 0.12, 0.06); },
  pick() { beep('sine', 520, 1040, 0.12, 0.13); beep('sine', 780, 1560, 0.14, 0.09); },
  wave() { beep('triangle', 260, 520, 0.3, 0.14); beep('triangle', 390, 780, 0.4, 0.11); },
  boss() { beep('sawtooth', 55, 110, 0.9, 0.2); boom(0.2, 300); },
  empty() { beep('square', 180, 140, 0.06, 0.07); },
  swap() { beep('square', 900, 1400, 0.05, 0.06); },
};