"use strict";
/* ============ glcore.js — WebGL context, shaders, buffers, cube drawing ============ */

const canvas = document.getElementById('gl');
const gl = canvas.getContext('webgl', { antialias: true });
if (!gl) { document.body.innerHTML = '<p style="padding:2em">WebGL not supported.</p>'; throw new Error('no gl'); }

let PIX = 1; // F cycles pixel-filter 1 / 2 / 3
function resize() {
  canvas.width = Math.ceil(window.innerWidth / PIX);
  canvas.height = Math.ceil(window.innerHeight / PIX);
  gl.viewport(0, 0, canvas.width, canvas.height);
}
window.addEventListener('resize', resize); resize();

function compile(type, src) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw gl.getShaderInfoLog(s);
  return s;
}
function program(vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw gl.getProgramInfoLog(p);
  return p;
}

const FOG = [0.045, 0.02, 0.10];

/* --- sky program: fullscreen gradient + retro sun + stars --- */
const skyProg = program(`
  attribute vec2 aXY;
  varying vec2 vXY;
  void main(){ vXY = aXY; gl_Position = vec4(aXY, 0.9999, 1.0); }`,`
  precision mediump float;
  varying vec2 vXY;
  uniform vec3 uR,uU,uF;
  uniform float uTan,uAsp;
  float hash(vec3 p){ return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453); }
  void main(){
    vec3 dir = normalize(uF + uR*vXY.x*uTan*uAsp + uU*vXY.y*uTan);
    float y = dir.y;
    vec3 col = mix(vec3(0.10,0.03,0.16), vec3(0.015,0.008,0.05), smoothstep(0.0,0.55,y));
    col = mix(vec3(0.045,0.02,0.10), col, smoothstep(-0.25,0.02,y));
    col += vec3(0.95,0.25,0.65)*exp(-abs(y+0.01)*7.5)*0.45;
    vec3 sun = normalize(vec3(0.0,0.16,-1.0));
    float sd = dot(dir,sun);
    float disc = smoothstep(0.9972,0.9980,sd);
    float stripeY = (dir.y - 0.16)*1.0;
    float stripes = smoothstep(-0.35,0.35, sin(stripeY*260.0) + (stripeY+0.045)*22.0);
    vec3 sunCol = mix(vec3(1.0,0.25,0.45), vec3(1.0,0.85,0.3), smoothstep(0.10,0.24,dir.y));
    col += sunCol*disc*stripes*1.1;
    col += vec3(1.0,0.4,0.6)*smoothstep(0.985,0.999,sd)*0.18;
    if(y > 0.03){
      vec3 sp = floor(dir*280.0);
      float star = smoothstep(0.995,1.0,hash(sp)) * smoothstep(0.03,0.25,y);
      col += vec3(0.9,0.9,1.0)*star*0.8;
    }
    gl_FragColor = vec4(col,1.0);
  }`);
const SK = {
  xy: gl.getAttribLocation(skyProg, 'aXY'),
  R: gl.getUniformLocation(skyProg, 'uR'),
  U: gl.getUniformLocation(skyProg, 'uU'),
  F: gl.getUniformLocation(skyProg, 'uF'),
  Tan: gl.getUniformLocation(skyProg, 'uTan'),
  Asp: gl.getUniformLocation(skyProg, 'uAsp'),
};
const bufTri = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, bufTri);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

/* --- mesh program: lit cubes, flash light, rim --- */
const meshProg = program(`
  attribute vec3 aPos; attribute vec3 aNorm;
  uniform mat4 uP,uV,uM;
  varying vec3 vN,vW;
  void main(){
    vec4 w = uM*vec4(aPos,1.0);
    vW = w.xyz; vN = mat3(uM[0].xyz,uM[1].xyz,uM[2].xyz)*aNorm;
    gl_Position = uP*uV*w;
  }`,`
  precision mediump float;
  varying vec3 vN,vW;
  uniform vec3 uColor,uCam,uFog;
  uniform vec4 uFlash;
  void main(){
    vec3 n = normalize(vN);
    vec3 vDir = normalize(uCam - vW);
    float dif = max(dot(n,normalize(vec3(0.4,0.9,0.25))),0.0);
    float rim = pow(1.0-max(dot(n,vDir),0.0),2.2)*0.35;
    vec3 c = uColor*(0.40+0.62*dif) + uColor*rim + rim*0.12;
    vec3 fl = uFlash.xyz - vW;
    float fd = length(fl);
    float att = uFlash.w/(1.0+fd*fd*0.10);
    c += vec3(1.0,0.8,0.85)*max(dot(n,fl/max(fd,0.001)),0.0)*att;
    c = mix(c,uFog,smoothstep(34.0,130.0,distance(vW,uCam)));
    gl_FragColor = vec4(c,1.0);
  }`);
const M = {
  pos: gl.getAttribLocation(meshProg, 'aPos'),
  nor: gl.getAttribLocation(meshProg, 'aNorm'),
  P: gl.getUniformLocation(meshProg, 'uP'),
  V: gl.getUniformLocation(meshProg, 'uV'),
  Mm: gl.getUniformLocation(meshProg, 'uM'),
  C: gl.getUniformLocation(meshProg, 'uColor'),
  cam: gl.getUniformLocation(meshProg, 'uCam'),
  fog: gl.getUniformLocation(meshProg, 'uFog'),
  flash: gl.getUniformLocation(meshProg, 'uFlash'),
};

/* --- grid floor program --- */
const gridProg = program(`
  attribute vec3 aPos;
  uniform mat4 uP,uV;
  varying vec2 vP;
  void main(){ vP = aPos.xz; gl_Position = uP*uV*vec4(aPos,1.0); }`,`
  precision mediump float;
  varying vec2 vP;
  uniform vec3 uCam,uFog;
  uniform float uT,uFoot;
  float lines(vec2 p,float per,float dist){
    vec2 g = abs(fract(p/per+0.5)-0.5)*per;
    float lw = uFoot*(0.4*dist + 0.12*dist*dist);
    lw = min(lw, per*0.48);
    return 1.0-smoothstep(lw,lw*2.0,min(g.x,g.y));
  }
  void main(){
    float dist = distance(vP,uCam.xz);
    vec3 col = vec3(0.045,0.018,0.095);
    float fade = 1.0-smoothstep(45.0,170.0,dist);
    col += vec3(0.42,0.14,0.85)*lines(vP,4.0,dist)*fade;
    col += vec3(0.85,0.25,0.95)*lines(vP,20.0,dist)*fade;
    float r = length(vP);
    col += vec3(0.9,0.3,0.9)*smoothstep(1.2,0.0,abs(mod(r - uT*6.0,24.0)-1.2))*0.10*fade;
    col = mix(col,uFog,smoothstep(34.0,140.0,dist));
    gl_FragColor = vec4(col,1.0);
  }`);
const G = {
  pos: gl.getAttribLocation(gridProg, 'aPos'),
  P: gl.getUniformLocation(gridProg, 'uP'),
  V: gl.getUniformLocation(gridProg, 'uV'),
  cam: gl.getUniformLocation(gridProg, 'uCam'),
  fog: gl.getUniformLocation(gridProg, 'uFog'),
  t: gl.getUniformLocation(gridProg, 'uT'),
  foot: gl.getUniformLocation(gridProg, 'uFoot'),
};

/* --- geometry buffers --- */
const cube = cubeGeo();
const bufPos = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bufPos); gl.bufferData(gl.ARRAY_BUFFER, cube.P, gl.STATIC_DRAW);
const bufNor = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bufNor); gl.bufferData(gl.ARRAY_BUFFER, cube.N, gl.STATIC_DRAW);
const bufIdx = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufIdx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, cube.I, gl.STATIC_DRAW);
const CUBE_IDX_COUNT = cube.I.length;

const floorVerts = new Float32Array([-220, 0, -220, 220, 0, -220, 220, 0, 220, -220, 0, 220]);
const bufFloor = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bufFloor); gl.bufferData(gl.ARRAY_BUFFER, floorVerts, gl.STATIC_DRAW);

/* --- draw a cube with the given model matrix and rgb color --- */
function drawCube(model, color) {
  gl.uniformMatrix4fv(M.Mm, false, model);
  gl.uniform3fv(M.C, color);
  gl.bindBuffer(gl.ARRAY_BUFFER, bufPos); gl.vertexAttribPointer(M.pos, 3, gl.FLOAT, false, 0, 0); gl.enableVertexAttribArray(M.pos);
  gl.bindBuffer(gl.ARRAY_BUFFER, bufNor); gl.vertexAttribPointer(M.nor, 3, gl.FLOAT, false, 0, 0); gl.enableVertexAttribArray(M.nor);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufIdx);
  gl.drawElements(gl.TRIANGLES, CUBE_IDX_COUNT, gl.UNSIGNED_SHORT, 0);
}