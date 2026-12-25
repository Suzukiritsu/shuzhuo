// What the paper is: how heavy, how rough, how it shines, its shade and its years. Weight is felt in the turning too.
import * as THREE from '../vendor/three.module.js';
import { paper } from './paper.js';

export const KINDS = [
  { id: 'old', name: '旧书纸', weight: 95, tooth: 0.55, sheen: 0.06, shade: 0.3, age: 0.2, laid: 0.5 },
  { id: 'wove', name: '道林纸', weight: 90, tooth: 0.32, sheen: 0.08, shade: 0.35, age: 0, laid: 0 },
  { id: 'coated', name: '铜版纸', weight: 128, tooth: 0.04, sheen: 0.6, shade: 0.08, age: 0, laid: 0 },
  { id: 'bible', name: '圣经纸', weight: 45, tooth: 0.18, sheen: 0.14, shade: 0.4, age: 0.15, laid: 0.15 },
  { id: 'copy', name: '打印纸', weight: 85, tooth: 0.14, sheen: 0.04, shade: 0.10, age: 0, laid: 0 },
  { id: 'cotton', name: '棉浆纸', weight: 160, tooth: 1, sheen: 0, shade: 0.28, age: 0.08, laid: 0.9 },
];
export const DIALS = [
  { id: 'weight', name: '克重', min: 40, max: 180, step: 5, show: (v) => `${v} g` },
  { id: 'tooth', name: '纹理', min: 0, max: 1, step: 0.02, show: (v) => Math.round(v * 100) },
  { id: 'sheen', name: '光泽', min: 0, max: 1, step: 0.02, show: (v) => Math.round(v * 100) },
  { id: 'shade', name: '米黄', min: 0, max: 1, step: 0.02, show: (v) => Math.round(v * 100) },
  { id: 'age', name: '做旧', min: 0, max: 1, step: 0.02, show: (v) => Math.round(v * 100) },
];

const N = 1024;

function picture() {
  const t = new THREE.DataTexture(null, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 2;
  return t;
}

export class Sheet {
  constructor() {
    this.u = {
      felt: { value: picture() }, // fibres: slopes in r and g, how thick the pulp lies in b, single fibres in a
      years: { value: picture() }, // clouds large and small in r and g, foxing in b, scuffs in a
      tooth: { value: 0 }, laid: { value: 0 }, sheen: { value: 0 }, age: { value: 0 }, thin: { value: 0.3 },
      paper: { value: new THREE.Color() },
      wide: { value: 0.7 },
    };
    this.set(KINDS[0]);
    /** When the paper has its texture. */
    this.made = new Promise((f, no) => {
      const w = new Worker(new URL('./sheet.worker.js', import.meta.url), { type: 'module' });
      w.onmessage = ({ data }) => { w.terminate(); for (const n of ['felt', 'years']) { const t = this.u[n].value; t.image = { data: data[n], width: N, height: N }; t.needsUpdate = true; } f(); };
      w.onerror = (e) => no(new Error(`sheet ${e.message}`));
    });
  }
  /** → true if the way the paper moves has changed, not only its look. */
  set(k) {
    const was = this.now && this.now.weight;
    this.now = { ...k, laid: k.laid ?? 0.4 };
    const u = this.u, w = k.weight / 95;
    u.tooth.value = k.tooth;
    u.sheen.value = k.sheen;
    u.laid.value = this.now.laid;
    u.age.value = k.age;
    u.thin.value = Math.min(0.62, 0.32 / w ** 1.15);
    u.paper.value.setRGB(0.985 - 0.02 * k.shade, 0.975 - 0.075 * k.shade, 0.945 - 0.2 * k.shade);
    paper.bend = 1.45 * w ** 1.9;
    paper.drag = 13 / w ** 0.9;
    paper.twist = 26 * Math.min(1.6, w ** 1.2);
    return was !== k.weight;
  }
}

/** The look of another paper, beside the one that is being read. */
export function like(sheet, k, u = null) {
  const s = sheet.now, bend = { ...paper };
  sheet.set(k);
  if (!u) u = Object.fromEntries(Object.entries(sheet.u).map(([n, v]) => [n, { value: v.value?.isColor ? v.value.clone() : v.value }]));
  else for (const n of ['tooth', 'sheen', 'laid', 'age', 'thin']) u[n].value = sheet.u[n].value;
  u.paper.value.copy(sheet.u.paper.value);
  sheet.set(s); Object.assign(paper, bend);
  return u;
}

/** GLSL: the paper at a place on a page. uv: from the spine to the outer edge, from foot to head. */
export const SHEET = /* glsl */ `
uniform sampler2D felt; uniform sampler2D years; uniform float tooth; uniform float laid; uniform float sheen; uniform float age; uniform float thin; uniform vec3 paper; uniform float wide;
vec3 sheetAt(vec2 uv, float seed, float flip, out vec2 slope) {
  vec2 p = vec2(uv.x * wide * flip, uv.y);
  vec2 off = fract(seed * vec2(0.3719, 0.6173));
  vec4 f = texture2D(felt, p * 1.55 + off);
  vec4 y = texture2D(years, p * 0.83 + off.yx);
  slope = (f.rg - 0.502) * 2.0;
  // paper that has drunk and dried is never quite flat
  vec2 q = p * 0.42 + off * 1.7; const float h = 0.012;
  slope += vec2(texture2D(years, q + vec2(h, 0.0)).r - texture2D(years, q - vec2(h, 0.0)).r, texture2D(years, q + vec2(0.0, h)).r - texture2D(years, q - vec2(0.0, h)).r) * (0.18 + 0.9 * age) * vec2(flip, 1.0) * 1.6 / max(tooth, 0.12);
  vec3 c = paper * (1.0 + (0.03 + 0.075 * tooth) * (f.b - 0.5) + tooth * 0.075 * (f.a - 0.5));
  // the wires of the mould: close lines across, far ones up the page; the pulp lies thinner over them
  float wander = (y.r - 0.5) * 0.006, row = (p.y + wander) * 6.2832 / 0.0062, chain = abs(fract((p.x + wander) / 0.112 + 0.3) - 0.5) * 0.112;
  float some = laid * (0.45 + 0.9 * y.g);
  slope.y += cos(row) * 0.30 * some;
  float wire = exp(-pow(chain / 0.0016, 2.0));
  slope.x += wire * (fract((p.x + wander) / 0.112 + 0.3) - 0.5) * 60.0 * 0.30 * some;
  c *= 1.0 + 0.012 * some * sin(row) - 0.020 * some * wire;
  // coarse pulp under the fine felt
  vec4 low = texture2D(felt, p.yx * 0.37 + off * 2.3);
  slope += (low.rg - 0.502) * 0.9; c *= 1.0 + 0.05 * tooth * (low.b - 0.5);
  // here and there a darker fibre that was not boiled out
  vec4 g = texture2D(felt, p.yx * 0.71 + off.yx + 0.37);
  c *= 1.0 - (0.06 + 0.22 * max(tooth, age)) * smoothstep(0.66, 0.90, g.a) * step(0.60, texture2D(years, p * 2.3 + off).g) * vec3(0.55, 0.8, 1.0);
  // years come in from the edges, unevenly; where the words are the page stays clean
  float dx = (1.0 - uv.x) * wide, dy = min(uv.y, 1.0 - uv.y), d = min(dx, dy);
  float un = 0.35 + 1.3 * y.r;
  float rim = 0.62 * exp(-dx / (0.05 * un)) + 0.62 * exp(-dy / (0.036 * un)) + 0.55 * exp(-(dx + dy) / (0.10 * un));
  float line = exp(-d / 0.0035) * (0.35 + 0.65 * y.a);
  float a = age * (rim * (0.72 + 0.55 * y.g) + 0.2 * smoothstep(0.25, 0.8, y.r) + 0.1);
  c = mix(c, c * vec3(0.76, 0.56, 0.33), clamp(a, 0.0, 0.85));
  c *= 1.0 - age * 0.32 * line * vec3(0.8, 1.0, 1.15);
  // where thumbs have turned the leaf
  float worn = exp(-pow((dx - 0.015) / 0.055, 2.0) - pow((uv.y - 0.12) / 0.085, 2.0));
  c *= 1.0 - age * worn * (0.10 + 0.22 * y.a) * vec3(0.75, 0.95, 1.10);
  float margin = smoothstep(0.15, 0.03, d);
  c *= 1.0 - age * y.b * mix(0.10, 0.62, margin) * vec3(0.22, 0.42, 0.62);
  c *= 1.0 + age * 0.05 * (y.a - 0.5) * margin;
  return c;
}
`;

/** A small piece of a paper, lit from the side, for the choice of papers. */
export async function swatch(renderer, sheet, kind) {
  const w = 150, h = 180, rt = new THREE.WebGLRenderTarget(w, h), scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), was = sheet.now, bend = { ...paper };
  sheet.set(kind);
  const u = Object.fromEntries(Object.entries(sheet.u).map(([k, v]) => [k, { value: v.value?.clone && !v.value.isTexture ? v.value.clone() : v.value }]));
  sheet.set(was); Object.assign(paper, bend);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: u, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `varying vec2 vUv; ${SHEET}
      void main() { vec2 s; vec3 c = sheetAt(vec2(1.0 - (1.0 - vUv.x) * 0.30, vUv.y * 0.26), 5.0, 1.0, s); vec3 n = normalize(vec3(s * tooth * 0.42, 1.0)); vec3 l = normalize(vec3(-0.75, 0.55, 0.62));
        float d = dot(n, l) / 0.56; float g = pow(max(dot(n, normalize(l + vec3(0.35, -0.1, 1.0))), 0.0), 40.0) * sheen;
        c = c * mix(0.62, 1.0, d) * mix(1.03, 0.93, vUv.x) + g * 0.22 * smoothstep(0.75, 0.1, abs(vUv.x + vUv.y - 1.05)); gl_FragColor = vec4(pow(min(c, 1.0), vec3(1.0 / 2.2)), 1.0); }` }));
  scene.add(m);
  await renderer.compileAsync(scene, cam);
  renderer.setRenderTarget(rt); renderer.render(scene, cam);
  const px = new Uint8Array(w * h * 4); renderer.readRenderTargetPixels(rt, 0, 0, w, h, px); renderer.setRenderTarget(null);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), im = g.createImageData(w, h);
  for (let y = 0; y < h; y++) im.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
  g.putImageData(im, 0, 0);
  rt.dispose(); m.geometry.dispose(); m.material.dispose();
  return c;
}
