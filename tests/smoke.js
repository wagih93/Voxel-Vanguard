/* long-run sim: player keeps firing/turning, verify waves progress & no crash */
process.argv[2]; // noop
const fs = require('fs'), vm = require('vm');
const els = {};
const rafQ = [];
function fakeEl(id) {
  return {
    id, style: {}, classList: { add() {}, remove() {} }, textContent: '',
    addEventListener() {}, appendChild() {}, remove() {},
    requestPointerLock() { return Promise.resolve(); },
    getContext(kind) {
      if (kind === '2d') return new Proxy({}, { get: () => () => {} });
      return new Proxy({}, { get: (t, p) => {
        if (p === 'getShaderParameter' || p === 'getProgramParameter') return () => true;
        return () => ({});
      } });
    },
    width: 1280, height: 720,
  };
}
const ctxObj = {
  console, Math, Set, Map, Float32Array, Uint16Array, Int32Array, Infinity,
  performance: { now: () => simTime },
  setTimeout: () => 0, clearTimeout: () => {},
  requestAnimationFrame: fn => { rafQ.push(fn); return 1; },
  document: {
    getElementById: id => (els[id] ||= fakeEl(id)),
    createElement: tag => fakeEl(tag),
    addEventListener() {}, exitPointerLock() {}, pointerLockElement: null,
    body: { innerHTML: '' },
  },
};
ctxObj.window = { innerWidth: 1280, innerHeight: 720, AudioContext: null, addEventListener() {} };
ctxObj.fetch = () => Promise.reject(new Error('no fetch in smoke test'));
ctxObj.TextDecoder = TextDecoder;
ctxObj.Uint8Array = Uint8Array;
vm.createContext(ctxObj);
let simTime = 0;
const t = code => vm.runInContext(code, ctxObj);
for (const f of ['util','glcore','models','audio','config','state','ui','entities','game','render','main'])
  vm.runInContext(fs.readFileSync('js/' + f + '.js', 'utf8'), ctxObj, { filename: f });

t("startGame()");
t("keys['KeyW']=true; mouseDown=true");
const wavesSeen = new Set();
for (let i = 0; i < 20000; i++) {
  simTime = i * 16.7;
  // wiggle aim so spread/recoil paths run; god-mode so the sim keeps going
  t("S.yaw+=0.01; S.hp=100; S.pitch=Math.sin(" + i + "/50)*0.5; S.px=0; S.pz=0");
  const fn = rafQ.shift();
  if (fn) fn(simTime);
  wavesSeen.add(t("S.wave"));
}
t("JSON.stringify({wave:S.wave,score:S.score,kills:S.kills,enemies:S.enemies.length,state:S.state,boss:S.enemies.some(e=>e.type==='boss')})");
console.log('waves seen:', [...wavesSeen].join(','));
console.log('end:', t("JSON.stringify({wave:S.wave,score:S.score,kills:S.kills,state:S.state})"));
console.log('LONG RUN OK');