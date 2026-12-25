// A few sheets of paper held by one staple in the top left corner. On the desk they lie loosely on each other; read, they
// lie flat, and a sheet that has been read is folded over the staple to the left. Measures: a sheet is 1 high, its left
// edge is at x = 0, its top at y = 0.5.
import * as THREE from '../vendor/three.module.js';
import { desk, DESK_LIGHT } from './case.js';
import { SHEET } from './sheet.js';
import { idb } from './keep.js';

const PIN = [0.030, 0.469]; // the middle of the staple
const FOLD = [0.10, 0.052]; // the fold runs from the left edge at this height to this far along the top
const TURNED = (() => { const a = Math.atan2(0.5 - FOLD[0], FOLD[1]); return 2 * a - Math.PI; })(); // how a sheet lies when it is folded over
const MOST = 60; // sheets drawn; a higher stack has thicker ones
export const LOOSE = 0.0009; // from one sheet to the next: nothing presses them
const odd = (i, n) => { let h = Math.imul(i + 11, 374761393) + Math.imul(n, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return ((h >>> 0) % 2001) / 1000 - 1; };
export const high = (n) => Math.min(0.05, Math.max(1, n) * LOOSE);

const spin = (o, a, x, y) => { const c = Math.cos(a), s = Math.sin(a), dx = o[0] - x, dy = o[1] - y; o[0] = x + dx * c - dy * s; o[1] = y + dx * s + dy * c; };
/** How far a place on a sheet is from the fold; below 0 it stays under the staple. */
const fold = (x, y) => { const a = FOLD[1], b = 0.5 - FOLD[0]; return (x * b - (y - FOLD[0]) * a) / Math.hypot(a, b); };
/** The free corner stands up, more on the upper sheets. */
const curl = (w, part, x, y) => { const a = Math.max(0, x / w), b = Math.max(0, 0.5 - y); return part ** 1.4 * (0.010 * a ** 3 + 0.004 * b ** 3 + 0.034 * (a * b) ** 2.4); };

/** Where a place on sheet i (from the top, from 0) lies. side: 0 not read yet, 1 folded over. → [x, y, z, curl] */
export function lay(o, S, i, side, x, y) {
  o[0] = x; o[1] = y;
  if (!side) {
    spin(o, S.n > 1 ? odd(i, 1) * 0.0045 : 0, ...PIN);
    const h = S.n - i;
    o[2] = S.floor + h * S.t; o[3] = curl(S.w, h / S.n, x, y);
  } else {
    o[0] = -x;
    spin(o, TURNED, 0, FOLD[0]);
    spin(o, odd(i, 2) * 0.014, ...PIN);
    const d = Math.min(0, o[0] - 0.004) / 0.075; // over the sheets that are left as long as they are under it, then down to the desk
    o[2] = S.floor + (i + 1) * S.t + ((S.n - 1) * S.t + 0.0022) * Math.exp(-d * d); o[3] = curl(S.w, (i + 1) / S.n, x, y) * 0.7;
  }
  return o;
}
export const slant = (S, i) => (S.n > 1 ? odd(i, 1) * 0.0045 : 0);
export const lean = (i) => odd(i, 2) * 0.014;
export { PIN, FOLD, TURNED, fold };

/** GLSL: what every sheet needs to know about the staple and the fold. at: x from the left edge, y from the middle. */
export const PINNED = /* glsl */ `
vec3 daylit(vec3 e, float rough) { e = mix(e, dot(e, vec3(0.30, 0.55, 0.15)) * vec3(1.03, 1.0, 0.94), 0.55); float m = max(e.r, max(e.g, e.b)); return e * (0.86 / (0.86 + 0.16 * m * m)) * (0.90 + 0.10 * min(m, 1.0)) * (1.0 + rough * 1.5) * 0.92; }
float folded(vec2 at) { return (at.x * ${(0.5 - FOLD[0]).toFixed(4)} - (at.y - ${FOLD[0].toFixed(4)}) * ${FOLD[1].toFixed(4)}) / ${Math.hypot(FOLD[1], 0.5 - FOLD[0]).toFixed(5)}; }
// the paper is pulled down under the wire, and the wire has a shadow
float wired(vec2 at) {
  vec2 a = vec2(0.0195, 0.4585), d = vec2(0.021, 0.021), q = at - a; float t = clamp(dot(q, d) / dot(d, d), 0.0, 1.0);
  float l = length(q - d * t), m = length(q - vec2(0.0016, -0.0018) - d * clamp(dot(q - vec2(0.0016, -0.0018), d) / dot(d, d), 0.0, 1.0));
  return (1.0 - 0.16 * exp(-l / 0.0045)) * (1.0 - 0.46 * smoothstep(0.0022, 0.0006, m));
}`;

/** The sheets of one side as one shape: each has its surface and, all round, the little that is seen of its edge. */
function pile(S, side, NX = 10, NY = 14) {
  const X = Array.from({ length: NX + 1 }, (_, i) => S.w * (i / NX) ** 1.35), Y = Array.from({ length: NY + 1 }, (_, j) => 0.5 - (j / NY) ** 1.35);
  const P = [], L = [], A = [], E = [], U = [], I = [], XX = Array.from({ length: 41 }, (_, i) => (S.w * i) / 40), YY = Array.from({ length: 41 }, (_, j) => 0.5 - j / 40), o = [0, 0, 0, 0], q = [0, 0, 0, 0];
  const put = (i, x, y, deep, e, k, up = 1) => {
    lay(o, S, i, side, x, y); const h = 1e-3;
    lay(q, S, i, side, x + h, y); const gx = (q[3] - o[3]) / h; lay(q, S, i, side, x, y - h); const gy = (o[3] - q[3]) / h;
    P.push(o[0], o[1], o[2] - deep); L.push(o[3], side ? -gx : gx, gy); A.push(x, y); E.push(...e, k); U.push(up);
    return P.length / 3 - 1;
  };
  let edges = 0;
  for (let k = 0; k < S.m; k++) {
    const i = side ? Math.round(((k + 1) / S.m) * S.n) - 1 : S.n - Math.round(((k + 1) / S.m) * S.n), deep = (S.n / S.m) * S.t, own = odd(k, 5);
    const f = side ? -1 : 1, rim = (list, e, d) => { let a = -1, b = -1; for (const [x, y] of list) { const c = put(i, x, y, 0, e, own), g = put(i, x, y, d, e, own, 0); if (a >= 0) I.push(a, b, g, a, g, c); a = c; b = g; } };
    rim(XX.map((x) => [x, -0.5]), [0, -1, 0], deep); rim(YY.map((y) => [S.w, y]), [f, 0, 0], deep); rim(X.map((x) => [x, 0.5]), [0, 1, 0], deep);
    if (side) rim(Array.from({ length: 9 }, (_, j) => { const u = j / 8; return [FOLD[1] * u - (S.m - k) * 0.0003, FOLD[0] + (0.5 - FOLD[0]) * u]; }), [1, 0, 0.35], S.n * S.t + 0.0012); // round the fold
    else rim(Y.map((y) => [0, y]), [-1, 0, 0], deep);
    // the surface comes last: the topmost has its own, with the printing on it, and this one is left out
    if (!k) edges = I.length;
    const at = P.length / 3;
    for (const y of Y) for (const x of X) put(i, x, y, 0, [0, 0, 1], own);
    for (let j = 0; j < NY; j++) for (let c = 0; c < NX; c++) { const v = at + j * (NX + 1) + c; I.push(v, v + NX + 1, v + NX + 2, v, v + NX + 2, v + 1); }
  }
  const g = new THREE.BufferGeometry(), set = (n, a, k) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, k));
  set('position', P, 3); set('lift', L, 3); set('at', A, 2); set('edge', E, 4); set('high', U, 1); g.setIndex(I);
  Object.assign(g.userData, { one: I.length / S.m, edges });
  return g;
}

const VERT = /* glsl */ `
attribute vec3 lift; attribute vec2 at; attribute vec4 edge; attribute float high; uniform float loose; uniform float sag; uniform float w;
varying vec2 vAt; varying vec3 vP; varying vec3 vN; varying float vE; varying float vO; varying float vU;
void main() {
  vAt = at; vU = high; vE = 1.0 - edge.z; vO = edge.w;
  float s = at.x / w; vec3 p = position + vec3(0.0, 0.0, lift.x * loose - sag * s * s);
  vec3 n = edge.xyz + vec3(-(lift.yz * loose - vec2(2.0 * sag * s / w, 0.0)) * edge.z, 0.0);
  vN = mat3(modelMatrix) * n; vec4 q = modelMatrix * vec4(p, 1.0); vP = q.xyz; gl_Position = projectionMatrix * viewMatrix * q;
}`;

/** The stack without the printing on it. common: { LIGHT, …the lamp }; look: the paper's own uniforms. */
export class Ream {
  constructor(common, look) {
    this.group = new THREE.Group();
    this.loose = { value: 1 }; this.sag = { value: 0 }; this.w = { value: 0.7 }; this.strong = { value: 1 }; this.pinned = { value: 1 };
    this.common = common;
    const { LIGHT, ...lamp } = common;
    this.paper = new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: { ...lamp, ...desk, ...look, loose: this.loose, sag: this.sag, w: this.w, side: { value: 0 } }, vertexShader: VERT,
      fragmentShader: /* glsl */ `${LIGHT} ${DESK_LIGHT} ${PINNED} uniform vec3 paper; uniform float age; uniform sampler2D years; uniform float side;
        varying vec2 vAt; varying vec3 vP; varying vec3 vN; varying float vE; varying float vO; varying float vU;
        void main() {
          if (side > 0.5 && folded(vAt) < 0.0) discard;
          vec3 n = normalize(vN); if (dot(n, cameraPosition - vP) < 0.0) n = -n;
          bool cut = vE > 0.02;
          vec3 c = paper * (1.0 + 0.035 * vO) * mix(vec3(1.0), vec3(0.90, 0.80, 0.62), age * (0.5 + 0.5 * texture2D(years, vAt * 1.7).r));
          vec3 read = sky + lampColor * max(0.0, lampAt(vP, n)), there = daylit(lit(vP, n) * 1.15 + vec3(0.05, 0.047, 0.043), 0.0);
          vec3 e = mix(read, there, here);
          if (cut) e = mix(e, mix(sky * 1.25, vec3(dot(there, vec3(0.34))) , here), 0.35) * (0.50 + 0.42 * vU);
          else e *= 0.90; // in the shade of the sheet above
          gl_FragColor = vec4(toScreen(soft(c * e)) + (grain(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
        }`,
    });
    this.other = this.paper.clone(); // the sheets folded over
    for (const k of Object.keys(this.paper.uniforms)) this.other.uniforms[k] = this.paper.uniforms[k];
    this.other.uniforms.side = { value: 1 };
    this.sides = [this.paper, this.other].map((m) => { const q = new THREE.Mesh(new THREE.BufferGeometry(), m); q.frustumCulled = false; this.group.add(q); return q; });
    // where they lie the desk is a little darker
    this.under = [0, 1].map((side) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, uniforms: { size: { value: new THREE.Vector4() }, strong: this.strong, loose: this.loose, tall: (this.tall ||= { value: 0 }) },
        vertexShader: 'varying vec2 vQ; uniform vec4 size; void main() { vQ = position.xy * size.zw + size.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(vQ, 0.0, 1.0); }',
        fragmentShader: /* glsl */ `varying vec2 vQ; uniform vec4 size; uniform float strong; uniform float loose; uniform float tall;
          float out_(vec2 p, vec2 h) { vec2 d = abs(p) - h; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
          void main() {
            vec2 h = size.zw * 0.5 - 0.16, p = vQ - size.xy; float x = p.x / h.x * ${side ? '-1.0' : '1.0'} * 0.5 + 0.5, y = 0.5 - p.y / h.y * 0.5;
            float up = tall + loose * 0.044 * pow(clamp(x * y, 0.0, 1.0), 2.0); // the corner that stands off throws a wider, softer one
            float d = out_(p - vec2(0.45, -0.32) * up, h), a = 0.40 * exp(-max(out_(p, h), 0.0) / (0.004 + tall * 0.6)) * (1.0 - loose * 0.6 * clamp(x * y, 0.0, 1.0));
            a += 0.34 * smoothstep(0.004 + up * 1.5, -0.004 - up * 1.1, d) + 0.10 * exp(-max(d, 0.0) / 0.035);
            gl_FragColor = vec4(vec3(0.05, 0.035, 0.025), min(a, 0.62) * strong);
          }`,
      }));
      m.frustumCulled = false; this.group.add(m); return m;
    });
    const wire = new THREE.CatmullRomCurve3([[0.0195, 0.4585, -0.0012], [0.0196, 0.4586, 0.0004], [0.0204, 0.4594, 0.0013], [0.030, 0.469, 0.0015], [0.0396, 0.4786, 0.0013], [0.0404, 0.4794, 0.0004], [0.0405, 0.4795, -0.0012]].map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.2);
    this.staple = new THREE.Mesh(new THREE.TubeGeometry(wire, 36, 0.00098, 10), new THREE.ShaderMaterial({
      uniforms: { ...lamp, ...desk }, vertexShader: 'varying vec3 vP; varying vec3 vN; void main() { vN = mat3(modelMatrix) * normal; vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: /* glsl */ `${LIGHT} ${DESK_LIGHT} varying vec3 vP; varying vec3 vN;
        void main() {
          vec3 n = normalize(vN), v = normalize(cameraPosition - vP), r = reflect(-v, n), c = vec3(0.62, 0.63, 0.65);
          vec3 there = c * (around(r, vP, 0.32) * 1.1 + gloss(vP, n, v, 0.30) * 0.6 + lit(vP, n) * 0.25);
          vec3 l = normalize(lamp - vP); float s = pow(max(dot(r, l), 0.0), 22.0), w = 0.5 + 0.5 * dot(r, normalize(vec3(-0.35, 0.55, 0.75)));
          vec3 read = c * (sky * 0.7 + lampColor * (0.75 * w * w * w + 1.7 * s)) * (0.45 + 0.55 * smoothstep(-0.2, 0.5, n.z));
          gl_FragColor = vec4(toScreen(soft(mix(read, there, here))), 1.0);
        }`,
    }));
    this.staple.frustumCulled = false;
    this.group.add(this.staple);
  }
  /** n sheets, each w wide, on the ground at `floor`. */
  shape(n, w, floor, both) {
    const key = [n, w.toFixed(4), floor.toFixed(5), both].join();
    if (key === this.key) return;
    this.key = key;
    const S = (this.S = { n, w, floor, t: high(n) / n, m: Math.min(n, MOST) });
    this.w.value = w; this.tall.value = high(n); this.pinned.value = n > 1 ? 1 : 0; this.staple.visible = n > 1;
    this.sides.forEach((q, side) => { q.geometry.dispose(); q.visible = !side || both; if (q.visible) q.geometry = pile(S, side); });
    this.under.forEach((q, side) => { q.visible = !side; q.material.uniforms.size.value.set((side ? -w : w) / 2, 0, w + 0.32, 1.32); q.position.set(0, 0, floor - 0.0004); });
    if (both) { // the ground under the sheets that are folded over
      const o = [0, FOLD[0]], q = this.under[1]; q.rotation.z = TURNED; spin(o, TURNED, 0, 0); q.position.set(-o[0], FOLD[0] - o[1], floor - 0.0004);
    }
    this.read(0);
  }
  /** The first k of the drawn sheets, but only the edge of the last. */
  draw(side, k) { const g = this.sides[side].geometry, { one, edges } = g.userData; if (one) g.setDrawRange(0, k > 0 ? (k - 1) * one + edges : 0); }
  /** So many sheets have been folded over; down: and still so many of them that they have come to lie. */
  read(c, down = c) {
    const { S } = this, k = (n) => Math.round((n / S.n) * S.m);
    this.draw(0, k(S.n - c));
    this.draw(1, down ? Math.max(1, k(down)) : 0);
    this.sides[1].visible = this.under[1].visible = down > 0;
    this.staple.position.z = S.floor + (S.n - c) * S.t + 0.0003;
  }
  dispose() { for (const q of [...this.sides, ...this.under, this.staple]) { q.geometry.dispose(); q.material.dispose(); } this.group.removeFromParent(); }
}

// ---------------------------------------------------------------- the first page, for sheets that lie on the desk
const faces = new Map(); // id → a promise of its picture
let line = Promise.resolve();
const shelf = async (mode, f) => { const db = await idb(); return new Promise((yes, no) => { const t = db.transaction('faces', mode), r = f(t.objectStore('faces')); t.oncomplete = () => yes(r?.result); t.onerror = t.onabort = () => no(t.error); }); };
/** Drawn by a helper of its own, one after the other, and kept on this device. */
function drawn(data) {
  return new Promise((yes, no) => {
    const w = new Worker(new URL('./pages.worker.js', import.meta.url), { type: 'module' }), end = (f, v) => { w.terminate(); f(v); };
    w.onerror = (e) => end(no, new Error(e.message));
    w.onmessage = ({ data: m }) => { if (m.kind === 'open') w.postMessage({ kind: 'face', h: 1240 }); else if (m.kind === 'face') end(yes, m.file); else if (m.kind === 'error') end(no, new Error(m.why)); };
    w.postMessage({ kind: 'open', data }, [data]);
  });
}
export function face(id, data) {
  if (!faces.has(id)) faces.set(id, (async () => {
    let file = await shelf('readonly', (s) => s.get(id)).catch(() => null);
    if (!file) {
      const mine = (line = line.catch(() => {}).then(async () => drawn(await data())));
      file = await mine;
      shelf('readwrite', (s) => s.put(file, id)).catch((e) => console.warn(e));
    }
    const t = new THREE.Texture(await createImageBitmap(file));
    Object.assign(t, { flipY: false, colorSpace: THREE.SRGBColorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8, needsUpdate: true });
    return t;
  })().catch((e) => { faces.delete(id); throw e; }));
  return faces.get(id);
}
export function forget(id) { faces.get(id)?.then((t) => t.dispose()).catch(() => {}); faces.delete(id); return shelf('readwrite', (s) => s.delete(id)).catch(() => {}); }

/** Sheets that lie on the desk and are not being read: the same to the piles as a closed book. */
export class Stapled {
  constructor(book, b, size, { data, look, blank }) {
    this.b = b; this.sheets = true;
    this.binding = { under: { value: 0 } };
    this.ream = new Ream(book.common, look);
    this.group = this.ream.group;
    const { LIGHT, ...lamp } = book.common;
    this.top = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      uniforms: { ...lamp, ...desk, ...look, loose: this.ream.loose, sag: this.ream.sag, w: this.ream.w, wide: this.ream.w, page: { value: blank }, ready: { value: 0 }, pinned: this.ream.pinned }, vertexShader: VERT,
      fragmentShader: /* glsl */ `${LIGHT} ${DESK_LIGHT} ${PINNED} ${SHEET} uniform sampler2D page; uniform float ready; uniform float pinned; uniform float w; varying vec2 vAt; varying vec3 vP; varying vec3 vN;
        void main() {
          vec2 uv = vec2(vAt.x / w, vAt.y + 0.5), slope; vec3 stuff = sheetAt(uv, 2.0, 1.0, slope), n = normalize(vN);
          float rough = clamp(dot(slope, vec2(-0.76, 0.44)) * (0.05 + tooth * 0.20) * 1.6, -0.5, 0.5);
          vec3 print = mix(vec3(1.0), texture2D(page, vec2(uv.x, 1.0 - uv.y), -0.4).rgb, ready);
          vec3 e = daylit(lit(vP, n) * 1.15 + vec3(0.05, 0.047, 0.043), rough);
          gl_FragColor = vec4(toScreen(soft(print * stuff * e * mix(1.0, wired(vAt), pinned))) + (grain(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
        }`,
    }));
    this.top.frustumCulled = false; this.top.position.z = 0.0002;
    this.group.add(this.top);
    this.at = { p: new THREE.Vector3(), yaw: 0, k: 1, tip: 0 };
    this.size(size);
    face(b.id, data).then((t) => { this.top.material.uniforms.page.value = t; this.top.material.uniforms.ready.value = 1; this.shown?.(); }, (e) => console.warn('face', e));
  }
  async size(s) {
    Object.assign(this, { w: s.w, thick: s.thick, k: s.k, foot: s.thick + 0.0006, tall: (s.thick + 0.0014) * s.k });
    const S = this.ream, was = S.key;
    S.shape(s.n, s.w, -s.thick, false);
    if (S.key === was) return;
    // the sheet that is printed on: the top one again, finely enough to bend
    const g = pile({ ...S.S, m: 1, n: 1, t: 0, floor: 0 }, 0, 26, 34); g.setIndex(Array.from(g.index.array.slice(g.userData.edges)));
    const p = g.attributes.position, l = g.attributes.lift, a = g.attributes.at, o = [0, 0, 0, 0], q = [0, 0, 0, 0], h = 1e-3;
    for (let i = 0; i < p.count; i++) { const x = a.getX(i), y = a.getY(i); lay(o, S.S, 0, 0, x, y); p.setXYZ(i, o[0], o[1], o[2]); lay(q, S.S, 0, 0, x + h, y); const gx = (q[3] - o[3]) / h; lay(q, S.S, 0, 0, x, y - h); l.setXYZ(i, o[3], gx, (o[3] - q[3]) / h); }
    this.top.geometry.dispose(); this.top.geometry = g;
  }
  async wear() {}
  put({ p, yaw, k = this.k, tip = 0, up = 0 }) {
    Object.assign(this.at, { yaw, k, tip }); this.at.p.copy(p);
    this.group.position.set(p.x, p.y, p.z + this.foot * k); this.group.rotation.set(0, tip, yaw, 'ZYX'); this.group.scale.setScalar(k);
    this.up = up; this.ream.strong.value = Math.max(0, 1 - up / 0.05); this.ream.under[0].visible = up < 0.05;
    this.ream.sag.value = Math.min(0.10, up * 0.5);
  }
  hit(ray, bx, m) {
    m.copy(this.group.matrixWorld).invert();
    const r = ray.clone().applyMatrix4(m); bx.min.set(0, -0.5, -this.foot); bx.max.set(this.w, 0.5, 0.004);
    const q = r.intersectBox(bx, new THREE.Vector3());
    return q ? q.applyMatrix4(this.group.matrixWorld).distanceTo(ray.origin) : Infinity;
  }
  dispose() { this.ream.dispose(); this.top.geometry.dispose(); this.top.material.dispose(); }
}
