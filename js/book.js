// The open book: two stacks of pages, the leaves in the air between them, and the light on all of it.
// World: x to the right, y up the page, z towards the reader; a page is 1 high; the spine is at x = 0.
import * as THREE from '../vendor/three.module.js';
import { Sheet } from './sheet.js';
import { Bake } from './bake.js';
import { Case, slab, desk, DESK_LIGHT } from './case.js';
import { Looks } from './looks.js';
import { Turn, ROWS, SEGS, STEP, ground, spread, surface } from './paper.js';
import { lie, ROW } from './lie.js';
import { Ream, PINNED, PIN, FOLD, TURNED, fold, lay, slant, lean } from './ream.js';

export const THICK = 0.075; // of a closed book of four hundred pages
const BULK = 1.15; // an open book is this much thicker than a shut one: nothing presses the leaves together
const SUB = 4; // drawn columns for each segment
const COLS = SEGS * SUB;
const LINES = 12, FINER = 26; // drawn rows: of a page, and of a sheet that is held at one corner
const MAX_AIR = 5;
const LU = 48, LV = 17; // the shade map of a page

export const light = {
  lamp: { value: new THREE.Vector3(-1.15, 0.95, 1.4) },
  lampColor: { value: new THREE.Color(1.0, 0.93, 0.81) },
  lampPower: { value: 0.72 },
  sky: { value: new THREE.Color(0.272, 0.254, 0.226) },
};

const LIGHT = /* glsl */ `
uniform vec3 lamp;
uniform vec3 lampColor;
uniform float lampPower;
uniform vec3 sky;
float lampAt(vec3 p, vec3 n) {
  vec3 d = lamp - p;
  float r2 = dot(d, d);
  float r0 = dot(lamp, lamp);
  // softened fall-off, so both pages read equally well
  return lampPower * dot(n, d) / sqrt(r2) * pow(r0 / r2, 0.24) / (lamp.z / sqrt(r0));
}
vec3 toScreen(vec3 c) {
  return mix(12.92 * c, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
// bright paper eases towards white and keeps its hue
vec3 soft(vec3 c) {
  float m = max(c.r, max(c.g, c.b));
  return m <= 0.8 ? c : c * ((0.8 + 0.18 * (1.0 - exp(-(m - 0.8) / 0.18))) / m);
}
float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
`;

const SHINE = /* glsl */ `
vec3 shine(vec3 p, vec3 n, float rough) {
  vec3 v = normalize(cameraPosition - p), h = normalize(v + normalize(lamp - p));
  return lampColor * sheen * (0.10 * pow(max(dot(n, h) + rough * 0.10, 0.0), 26.0) + 0.02);
}`;

// What is seen through a gap at the foot of the book: the lining of the board, darker the further in and the lower the roof.
const HOLLOW = /* glsl */ `
uniform sampler2D lining; uniform float bed;
vec3 hollow(vec3 p, float high) {
  vec3 r = normalize(p - cameraPosition);
  float up = max(p.z - bed, 0.0), t = min(up / max(-r.z, 0.05), 0.5); vec3 q = p + r * t;
  float deep = max(q.y - p.y, 0.0), open = high / (high + 2.6 * deep + 0.004);
  float corner = 1.0 - 0.55 * exp(-abs(p.x) / 0.05);
  vec3 stuff = texture2D(lining, vec2(abs(q.x) * 1.3, q.y + 0.5)).rgb * vec3(0.86, 0.76, 0.62);
  vec3 n = vec3(0.0, 0.0, 1.0), read = sky * 0.62 + lampColor * 0.13, there = lit(p, n) * 0.5;
  return stuff * mix(read, there, here) * open * open * corner;
}`;

// the values of a smooth curve through five rows, at any height
function rowsAt(f, get) {
  const t = f * (ROWS - 1), i = Math.min(ROWS - 2, Math.floor(t)), u = t - i;
  const p1 = get(i), p2 = get(i + 1);
  const p0 = i > 0 ? get(i - 1) : 2 * p1 - p2, p3 = i < ROWS - 2 ? get(i + 2) : 2 * p2 - p1;
  return p1 + 0.5 * u * (p2 - p0 + u * (2 * p0 - 5 * p1 + 4 * p2 - p3 + u * (3 * (p1 - p2) + p3 - p0)));
}

/** A row's angles → the points of its curve, SUB for each segment. */
function curve(angles, len, x, z, x0 = 0, z0 = surface(0)) {
  const l = len / SUB;
  x[0] = x0;
  z[0] = z0;
  let n = 0;
  for (let i = 0; i < SEGS; i++)
    for (let q = 0; q < SUB; q++) {
      const t = i + (q + 0.5) / SUB - 0.5, j = Math.floor(t), u = t - j;
      const at = (k) => angles[k < 0 ? 0 : k > SEGS - 1 ? SEGS - 1 : k];
      const a = at(j), b = at(j + 1), c0 = at(j - 1), d = at(j + 2);
      const v = a + 0.5 * u * (b - c0 + u * (2 * c0 - 5 * a + 4 * b - d + u * (3 * (a - b) + d - c0)));
      x[n + 1] = x[n] + l * Math.cos(v);
      z[n + 1] = z[n] + l * Math.sin(v);
      n++;
    }
}

function grid(cols, lines) {
  const g = new THREE.BufferGeometry();
  const count = (cols + 1) * (lines + 1);
  const uv = new Float32Array(count * 2);
  const index = [];
  for (let j = 0; j <= lines; j++)
    for (let i = 0; i <= cols; i++) {
      const v = j * (cols + 1) + i;
      uv[v * 2] = i / cols;
      uv[v * 2 + 1] = j / lines;
      if (i < cols && j < lines) index.push(v, v + 1, v + cols + 2, v, v + cols + 2, v + cols + 1);
    }
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

const PAGE_VERT = /* glsl */ `
#ifdef OPENS
attribute vec2 opens; varying vec2 vO;
#endif
varying vec2 vUv; varying vec3 vP; varying vec3 vN;
void main() {
  vUv = uv;
#ifdef OPENS
  vO = opens;
#endif
  mat3 m = mat3(modelMatrix);
  vN = m * (normal / vec3(dot(m[0], m[0]), dot(m[1], m[1]), dot(m[2], m[2])));
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

/** The band sewn over the ends of the leaves. */
export function sewn(thick) {
  const c = new THREE.CatmullRomCurve3(Array.from({ length: 9 }, (_, i) => new THREE.Vector3(-0.004 - 0.010 * Math.sin((Math.PI * i) / 8), -0.5015, -0.004 - (thick - 0.008) * (i / 8))));
  return new THREE.TubeGeometry(c, 40, 0.0052, 8);
}
/** The same band, along the back of an open book: from the lowest leaf on the left, up to where the pages meet, and down. */
function along([x0, z0, x1, z1, x2, z2]) {
  const at = (x, z) => new THREE.Vector3(x, -0.5015, z - 0.003), P = [at(x0 - 0.004, z0 - 0.002)];
  for (const [ax, az, bx, bz] of [[x0, z0, x1, z1], [x1, z1, x2, z2]]) for (const t of ax === x0 ? [0.2, 0.45, 0.7, 0.9] : [0.1, 0.3, 0.55, 0.8]) P.push(at(ax + (bx - ax) * t, az + (bz - az) * t));
  P.push(at(x2 + 0.004, z2 - 0.002));
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(P), 72, 0.0050, 8);
}
/** The block of leaves under a page: its three cut edges. s: what share of all the leaves, w: how far it reaches, k: 1 right, −1 left. */
export function block(g, s, w, k, thick) {
  const slant = 0.006 + 0.024 * s, top = -0.0015, foot = -thick, h = 0.5;
  const P = [], N = [], U = [], I = [];
  const quad = (a, b, c, d, n) => {
    const at = P.length / 3;
    for (const [p, u] of [[a, [0, 1]], [b, [1, 1]], [c, [1, 0]], [d, [0, 0]]]) { P.push(...p); N.push(...n); U.push(...u); }
    I.push(at, at + 1, at + 2, at, at + 2, at + 3);
  };
  quad([k * w, h, top], [k * w, -h, top], [k * (w + slant), -h, foot], [k * (w + slant), h, foot], [k * 0.9, 0, 0.42]);
  quad([0, -h, top], [k * w, -h, top], [k * (w + slant), -h, foot], [0, -h, foot], [0, -1, 0.1]);
  quad([0, h, top], [k * w, h, top], [k * (w + slant), h, foot], [0, h, foot], [0, 1, 0.1]);
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  return g;
}

export class Book {
  constructor(renderer, pages, told = () => {}) {
    this.told = told;
    this.renderer = renderer;
    this.pages = pages;
    this.sheet = new Sheet();
    this.bake = new Bake(renderer, this.sheet);
    this.bake.stale();
    this.thick = THICK;
    this.group = new THREE.Group();
    this.width = 0.7;
    this.single = false;
    this.air = []; // leaves in the air, left to right
    this.cut = 0; // leaves lying on the left
    this.spill = 0; // time not yet simulated
    this.flat = false; // sheets held by a staple, and no book
    this.mark = null; // where the reader was, while the sheets lie closed
    this.lifted = 0; // how far the cover is open
    this.grown = 0;
    this.build();
  }

  // ---------------------------------------------------------------- pages
  get leaves() {
    return this.single ? this.pages.count : Math.floor(this.pages.count / 2) + 1;
  }
  front(j) {
    return this.single ? j + 1 : 2 * j + 1;
  }
  back(j) {
    return this.single ? 0 : 2 * j + 2;
  }
  leftPage(cut) {
    return this.single ? 0 : 2 * cut;
  }
  rightPage(cut) {
    return this.front(cut);
  }
  /** The cut the book will have when everything in the air has landed. */
  get heading() {
    let c = this.air.length ? this.air[0].c0 : this.cut;
    for (const t of this.air) if (t.leaf.goal) c = t.c1;
    return c;
  }
  get page() {
    const c = this.mark ?? this.heading;
    return this.single ? c + 1 : Math.max(1, 2 * c);
  }
  cutOf(page) {
    return this.single ? page - 1 : Math.floor(page / 2);
  }
  get maxCut() {
    return this.single ? this.pages.count - 1 : Math.floor(this.pages.count / 2);
  }

  /** What has to be ready, nearest first. */
  wanted() {
    const c = this.heading, out = [];
    const add = (p) => { if (p >= 1 && p <= this.pages.count && !out.includes(p)) out.push(p); };
    for (const t of this.air) { add(t.front); add(t.back); }
    if (this.air.length) { add(this.leftPage(this.air[0].c0)); add(this.rightPage(this.air[this.air.length - 1].c1)); } // what lies open under them
    add(this.rightPage(c)); add(this.leftPage(c));
    if (this.mark !== null) for (const d of [0, 1]) add(this.rightPage(this.mark + d));
    for (const d of [1, -1, 2]) { add(this.leftPage(c + d)); add(this.rightPage(c + d)); }
    if (this.single) { add(c + 4); add(c - 1); }
    return out;
  }

  // ---------------------------------------------------------------- meshes
  build() {
    const shared = { ...light };
    const own = { ...light, ...this.sheet.u };
    this.flat_ = { value: 0 }; this.pinned_ = { value: 0 };
    this.shades = [0, 1].map(() => {
      const t = new THREE.DataTexture(new Uint8Array(LU * LV * 4).fill(255), LU, LV, THREE.RGBAFormat, THREE.UnsignedByteType);
      t.minFilter = t.magFilter = THREE.LinearFilter;
      t.needsUpdate = true;
      return t;
    });
    const staticMat = (side) =>
      new THREE.ShaderMaterial({
        defines: { OPENS: '' },
        uniforms: { ...own, ...desk, flat_: this.flat_, pinned_: this.pinned_, stock: { value: this.bake.blank }, over: { value: this.pages.blank }, readyO: { value: 0 }, page: { value: this.pages.blank }, ink: { value: this.pages.blank }, ready: { value: 0 }, shade: { value: this.shades[side] }, side: { value: side }, align: { value: new THREE.Vector2() } },
        vertexShader: PAGE_VERT,
        fragmentShader: /* glsl */ `
          ${LIGHT} ${DESK_LIGHT} ${PINNED}
          uniform float flat_; uniform float wide; uniform float pinned_;
          uniform sampler2D page; uniform sampler2D over; uniform float readyO; uniform sampler2D ink; uniform sampler2D shade; uniform float ready; uniform float side; uniform vec2 align;
          uniform sampler2D stock; uniform float sheen; uniform float thin; ${SHINE}
          varying vec2 vUv; varying vec3 vP; varying vec3 vN; varying vec2 vO;
          void main() {
            vec2 at = vec2(vUv.x * wide, vUv.y - 0.5);
            if (flat_ > 0.5 && side > 0.5 && folded(at) < 0.0) discard;
            vec2 st = vec2(mix(vUv.x, 1.0 - vUv.x, side), 1.0 - vUv.y) + align;
            vec3 print = mix(vec3(1.0), texture2D(page, st, -0.5).rgb, ready) * texture2D(ink, st, -0.5).rgb;
            vec4 s = texture2D(shade, vec2((vUv.x * ${LU - 1}.0 + 0.5) / ${LU}.0, (vUv.y * ${LV - 1}.0 + 0.5) / ${LV}.0));
            s.rg *= vO; float dip = 1.0 - 0.42 * exp(-abs(vP.x) / 0.007) * (1.0 - flat_);
            vec4 q = texture2D(stock, vUv, -0.4);
            vec3 stuff = q.rgb, n = normalize(vN); float rough = (q.a - 0.5) * 0.62;
            vec3 e = sky * s.g * dip * mix(vec3(1.08, 0.97, 0.80), vec3(1.0), s.r) + lampColor * max(0.0, lampAt(vP, n) + rough) * s.r * dip;
            if (flat_ > 0.5) {
              e = mix(e, daylit(lit(vP, n) * 1.15 + vec3(0.05, 0.047, 0.043), rough), here);
              if (side < 0.5) e *= mix(1.0, wired(at), pinned_) * (1.0 - 0.40 * min(flat_ - 1.0, 1.0) * smoothstep(0.0, 0.05, at.y - 0.10) * exp(-max(folded(at) - 0.001, 0.0) / 0.007));
              else { float d = folded(at); e *= 1.0 + 0.07 * exp(-pow((d - 0.006) / 0.004, 2.0)) - 0.20 * exp(-d / 0.0018); } // round the fold
            }
            // what is printed on the other side shows through, as faint as the paper is heavy
            stuff *= 1.0 - (1.0 - texture2D(over, vec2(1.0 - st.x, st.y), 1.6).rgb) * readyO * thin * 0.085;
            vec3 c = soft(print * stuff * e + (sheen > 0.02 ? shine(vP, n, rough) * s.r : vec3(0.0)));
            gl_FragColor = vec4(toScreen(c) + (grain(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
          }`,
      });
    this.stacks = [0, 1].map((side) => {
      const m = new THREE.Mesh(grid(COLS, 1), staticMat(side));
      m.geometry.setAttribute('opens', new THREE.BufferAttribute(new Float32Array((COLS + 1) * 4).fill(1), 2).setUsage(THREE.DynamicDrawUsage));
      m.frustumCulled = false;
      this.group.add(m);
      return m;
    });
    this.stacks[1].material.side = THREE.BackSide;

    const leafMat = () =>
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: { ...own, ...desk, flat_: this.flat_, stockF: { value: this.bake.blank }, stockB: { value: this.bake.blank }, front: { value: this.pages.blank }, back: { value: this.pages.blank }, inkF: { value: this.pages.blank }, inkB: { value: this.pages.blank }, readyF: { value: 0 }, readyB: { value: 0 }, alignF: { value: this.stacks[0].material.uniforms.align.value }, alignB: { value: this.stacks[1].material.uniforms.align.value } },
        vertexShader: PAGE_VERT,
        fragmentShader: /* glsl */ `
          ${LIGHT} ${DESK_LIGHT} ${PINNED}
          uniform float flat_; uniform float wide;
          uniform sampler2D front; uniform sampler2D back; uniform sampler2D inkF; uniform sampler2D inkB; uniform float readyF; uniform float readyB; uniform vec2 alignF; uniform vec2 alignB;
          uniform sampler2D stockF; uniform sampler2D stockB; uniform float sheen; uniform float thin; ${SHINE}
          varying vec2 vUv; varying vec3 vP; varying vec3 vN;
          void main() {
            if (flat_ > 0.5 && folded(vec2(vUv.x * wide, vUv.y - 0.5)) < 0.0) discard;
            vec2 st = vec2(vUv.x, 1.0 - vUv.y) + alignF, rs = vec2(1.0 - vUv.x, 1.0 - vUv.y) + alignB;
            bool up = gl_FrontFacing;
            vec3 a = mix(vec3(1.0), texture2D(front, st, up ? -0.5 : 2.2).rgb, readyF) * texture2D(inkF, st, up ? -0.5 : 2.2).rgb;
            vec3 b = mix(vec3(1.0), texture2D(back, rs, up ? 2.2 : -0.5).rgb, readyB) * texture2D(inkB, rs, up ? 2.2 : -0.5).rgb;
            vec3 mine = up ? a : b, other = up ? b : a;
            vec4 q = up ? texture2D(stockF, vUv, -0.4) : texture2D(stockB, vUv, -0.4);
            vec3 stuff = q.rgb, n = normalize(vN) * (up ? 1.0 : -1.0); float rough = (q.a - 0.5) * 0.62;
            float l = lampAt(vP, n) + rough;
            float dip = 1.0 - (0.5 * exp(-vUv.x / 0.03) + 0.12 * exp(-vUv.x / 0.1)) * (1.0 - min(flat_, 1.0));
            // the page below throws light back up at the underside
            float bounce = max(0.0, -n.z) * 0.34 * smoothstep(0.0, 0.3, vP.z);
            float open = 0.62 + 0.38 * n.z;
            // and a leaf that stands has the lit page across from it
            float across = 1.0 - abs(n.z), turned = 1.0 - max(0.0, n.z);
            bounce += 0.17 * across * smoothstep(0.0, 0.12, vP.z);
            vec3 e = sky * open * mix(vec3(1.0), vec3(1.08, 0.97, 0.80), turned) + lampColor * (max(0.0, l) + bounce * vec3(1.0, 0.93, 0.80));
            if (flat_ > 0.5) e = mix(e, daylit(lit(vP, n) * 1.15 + vec3(0.05, 0.047, 0.043), rough), here);
            vec3 through = lampColor * max(0.0, -l) * thin * vec3(1.0, 0.93, 0.8) * other;
            vec3 c = soft(mine * stuff * (e * dip + through * dip) + (sheen > 0.02 ? shine(vP, n, rough) : vec3(0.0)));
            gl_FragColor = vec4(toScreen(c) + (grain(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
          }`,
      });
    this.sheets = Array.from({ length: MAX_AIR }, () => {
      const m = new THREE.Mesh(grid(COLS, LINES), leafMat());
      m.frustumCulled = false;
      m.visible = false;
      this.group.add(m);
      return m;
    });

    // many leaves that go over together: the first page, the last one, and the cut edges between
    const skin = () => { const m = new THREE.Mesh(grid(COLS, LINES), leafMat()); m.material.uniforms.thin = { value: 0 }; m.frustumCulled = m.visible = false; this.group.add(m); return m; };
    this.wad = { front: skin(), back: skin(), edge: new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { ...shared, cut: { value: null }, span: { value: new THREE.Vector2() } },
      vertexShader: PAGE_VERT,
      fragmentShader: /* glsl */ `
        ${LIGHT}
        uniform sampler2D cut; uniform vec2 span; varying vec2 vUv; varying vec3 vP; varying vec3 vN;
        void main() {
          vec4 q = texture2D(cut, vec2(vUv.x * 0.5, mix(span.x, span.y, vUv.y)), -0.5);
          vec3 n = normalize(vN); if (dot(n, cameraPosition - vP) < 0.0) n = -n; float rough = (q.a - 0.5) * 0.55;
          vec3 read = sky * (0.80 + 0.27 * n.z) + lampColor * (vec3(0.20, 0.17, 0.13) * (0.5 + 0.5 * n.z) + max(0.0, lampAt(vP, n) + rough) * 0.88);
          gl_FragColor = vec4(toScreen(soft(q.rgb * read)) + (grain(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
        }`,
    })) };
    this.wad.edge.frustumCulled = this.wad.edge.visible = false;
    this.group.add(this.wad.edge);

    // the cut edges of the leaves, and the binding around them
    this.cutting = { value: null };
    const edge = () =>
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: { ...shared, ...desk, cut: this.cutting, deep: { value: 1 }, left: { value: 0 } },
        vertexShader: PAGE_VERT,
        fragmentShader: /* glsl */ `
          ${LIGHT} ${DESK_LIGHT}
          uniform sampler2D cut; uniform float deep; uniform float left; varying vec2 vUv; varying vec3 vP; varying vec3 vN;
          void main() {
            float v = vUv.y; vec4 q = texture2D(cut, vec2(vUv.x * 0.5 + left, 0.02 + 0.96 * clamp(v, 0.0, 1.0) * deep), -0.5);
            vec3 c = q.rgb; float bump = q.a;
            c *= smoothstep(-0.10, 0.02, v);
            vec3 n = normalize(normalize(vN) + vec3(0.0, 0.0, (bump - 0.5) * 0.9));
            float tuck = mix(0.30, 1.0, smoothstep(0.0, 0.22, v)) * mix(0.42, 1.0, smoothstep(1.0, 0.84, v) + (1.0 - here) * 0.7);
            vec3 read = sky * 0.95 + lampColor * (0.16 + max(0.0, lampAt(vP, n)) * 0.75), there = lit(vP, n) * 1.15 + vec3(0.05, 0.036, 0.024);
            gl_FragColor = vec4(toScreen(soft(c * mix(read, there, here) * min(tuck, 1.0))) + (grain(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
          }`,
      });
    this.common = { ...shared, LIGHT };
    this.edge = edge;
    this.looks = new Looks(this.renderer);
    this.case = new Case(this.common, this.looks);
    this.bed = { value: -this.thick }; this.high = { value: this.thick }; // the board, and how high the leaves meet over it
    const cut = (side) =>
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: { ...shared, ...desk, cut: { value: null }, left: { value: side }, share: { value: 0 }, lining: this.case.lining, bed: this.bed },
        vertexShader: PAGE_VERT,
        fragmentShader: /* glsl */ `
          ${LIGHT} ${DESK_LIGHT} ${HOLLOW}
          uniform sampler2D cut; uniform float left; uniform float share; varying vec2 vUv; varying vec3 vP; varying vec3 vN;
          void main() {
            // every leaf keeps its own edge when it goes over to the other side
            float v = clamp(vUv.y, 0.0, 1.0), leaf = left > 0.5 ? v * share : 1.0 - v * (1.0 - share);
            vec4 q = texture2D(cut, vec2(vUv.x * 0.5, leaf), -0.5);
            vec3 n = normalize(vN); float rough = (q.a - 0.5) * 0.55;
            float low = mix(0.38, 1.0, smoothstep(0.0, 0.30, v)), gap = clamp((vUv.y + 0.35) / 0.35, 0.02, 1.0);
            vec3 read = sky * (0.72 + 0.35 * v) + lampColor * (vec3(0.20, 0.17, 0.13) * (0.5 + 0.5 * n.z) + max(0.0, lampAt(vP, n) + rough) * 0.88);
            vec3 there = lit(vP, n) * 1.15 + vec3(0.05, 0.036, 0.024);
            vec3 c = mix(hollow(vP, (vP.z - bed) / gap), q.rgb * mix(read, there, here) * low, smoothstep(-0.03, 0.0, vUv.y));
            gl_FragColor = vec4(toScreen(soft(c)) + (grain(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
          }`,
      });
    this.walls = [0, 1].map((side) => {
      const m = new THREE.Mesh(new THREE.BufferGeometry(), cut(side));
      m.frustumCulled = false;
      this.group.add(m);
      return m;
    });
    const flat = new THREE.BufferGeometry();
    this.board = new THREE.Mesh(flat, this.case.cloth); // the back cover, its lining upwards
    this.board.rotation.x = Math.PI;
    this.strip = new THREE.Mesh(slab(1, 1.034, 0.0142, 0.004), this.case.plain); // the spine, come down flat
    this.glue = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { ...shared, ...desk, lining: this.case.lining, bed: this.bed, high: this.high },
      vertexShader: 'varying vec3 vP; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: /* glsl */ `${LIGHT} ${DESK_LIGHT} ${HOLLOW}
        uniform float high; varying vec3 vP;
        void main() { gl_FragColor = vec4(toScreen(soft(hollow(vP, high) * vec3(0.62, 0.50, 0.38))) + (grain(gl_FragCoord.xy) - 0.5) / 255.0, 1.0); }`,
    }));
    this.glue.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
    this.glue.geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.glue.frustumCulled = false;
    this.tail = this.band(); // the band again, as it runs along the open spine
    this.group.add(this.board, this.strip, this.glue, this.tail);
    // the front cover, on its hinge
    this.hinge = new THREE.Group();
    this.hung = 0.002;
    this.hinge.position.set(-0.006, 0, this.hung);
    this.face = new THREE.Mesh(flat, this.case.cloth);
    this.hinge.add(this.face);
    this.under_ = [0, 0]; // how far the lowest leaf reaches over each board
    [this.board, this.face].forEach((m, side) => { m.onBeforeRender = () => { const u = m.material.uniforms.lies; if (u) { u.value = this.grown > 0.4 ? this.under_[side] : 0; m.material.uniformsNeedUpdate = true; } }; });
    // the pages already read swing over with the cover
    this.left = new THREE.Group();
    this.left.add(this.stacks[1], this.walls[1]);
    this.spine = new THREE.Mesh(flat, this.case.round);
    this.head = this.band(); // the sewn band at the foot of the spine
    this.group.add(this.hinge, this.left, this.spine, this.head, this.case.ribbon);
    this.grown = 0;
    this.shape();
    this.cover(0);
  }

  band() {
    return new THREE.Mesh(sewn(this.thick), new THREE.ShaderMaterial({ uniforms: { ...light, ...desk }, vertexShader: PAGE_VERT,
      fragmentShader: `${LIGHT} ${DESK_LIGHT} varying vec2 vUv; varying vec3 vP; varying vec3 vN;
        void main() { float a = vUv.x * 21.0 + vUv.y * 0.6, k = abs(fract(a) - 0.5) * 2.0; vec3 c = mod(floor(a), 2.0) < 1.0 ? vec3(0.42, 0.34, 0.20) : vec3(0.23, 0.030, 0.024);
          gl_FragColor = vec4(toScreen(c * (0.45 + 0.75 * sqrt(1.0 - k * k * 0.9)) * lit(vP, normalize(vN))), 1.0); }` }));
  }

  /** The book takes a new page width (a page is always 1 high). */
  shape(width = this.width, single = this.single, flat = this.flat) {
    const page = this.page;
    this.land();
    if (flat !== this.flat) this.become(flat);
    this.width = width;
    this.sheet.u.wide.value = width;
    this.single = single;
    this.cut = this.mark !== null ? 0 : Math.min(this.maxCut, Math.max(0, this.cutOf(page)));
    ground.wide = width;
    this.lain = '';
    if (flat) this.ream.shape(this.n || this.pages.count, width, -this.thick, true), this.pinned_.value = this.ream.pinned.value;
    const fw = width + 0.045;
    if (!flat && Math.abs(fw - (this.cut_ || 0)) > 1e-4 || this.thick !== this.thick_) {
      this.cut_ = fw;
      this.thick_ = this.thick;
      this.case.shape(fw, 1.036, this.thick);
      this.head.geometry.dispose();
      this.head.geometry = sewn(this.thick);
      this.face.geometry = this.case.face;
      this.spine.geometry = this.case.spine;
      this.board.geometry.dispose();
      this.board.geometry = slab(fw - 0.002, 1.036, 0.013);
    }
    this.settle();
    this.shade();
    this.dress();
  }

  /** A book, or sheets held by a staple. */
  become(flat) {
    this.flat = flat;
    this.mark = flat ? 0 : null;
    this.flat_.value = flat ? 1 : 0;
    this.ream ||= new Ream(this.common, this.sheet.u);
    this.group.add(this.ream.group);
    this.ream.group.visible = flat;
    for (const m of [...this.walls, this.board, this.strip, this.glue, this.tail, this.hinge, this.spine, this.head, this.case.ribbon]) m.visible = !flat;
    this.lines = flat ? FINER : LINES;
    const shapes = (this.shapes ||= { false: [this.stacks.map((m) => m.geometry), this.sheets.map((m) => m.geometry)] });
    shapes[flat] ||= [this.stacks.map(() => { const g = grid(COLS, FINER); g.setAttribute('opens', new THREE.BufferAttribute(new Float32Array((COLS + 1) * (FINER + 1) * 2).fill(1), 2)); return g; }), this.sheets.map(() => grid(COLS, FINER))];
    this.stacks.forEach((m, i) => { m.geometry = shapes[flat][0][i]; m.position.z = 0; m.scale.z = 1; });
    this.sheets.forEach((m, i) => { m.geometry = shapes[flat][1][i]; });
    if (flat) { this.left.position.z = 0; this.left.rotation.y = 0; this.left.visible = true; this.lifted = this.grown = 0; }
    this.stacks[1].visible = true;
    this.thick_ = 0;
  }

  /** What share of the leaves lies on the left; a leaf in the air counts for as far as it has come. */
  get share() {
    if (this.leaves < 2) return 0;
    let c = this.air.length ? this.air[0].c0 : this.cut;
    for (const t of this.air) { const f = Math.min(1, Math.max(0, t.leaf.hand.phi / Math.PI)); c += (t.c1 - t.c0) * f * f * (3 - 2 * f); }
    return Math.min(1, Math.max(0, c / (this.leaves - 1)));
  }
  /** How far the boards reach from the middle when the book lies open. */
  reach(thick = this.thick) { if (this.flat) return this.width + 0.012; return this.width + 0.034 + (0.5 * thick * (1 + BULK)) * 0.90; }

  /** The leaves lie as they must: how much paper is on each side, and how far the cover is open. */
  settle() {
    if (this.flat) return this.flatten();
    const g = this.grown, share = this.share * g, key = `${share.toFixed(5)} ${g.toFixed(4)}`;
    if (key === this.lain) return;
    this.lain = key;
    const floor = -this.thick, L = (this.lying = lie(this.width, this.thick * (1 + BULK * g), floor, share)), len = this.width / SEGS, W = COLS + 1;
    this.root = L.root;
    this.bed.value = floor; this.high.value = L.root - floor;
    this.rest ||= [new Float64Array(SEGS), new Float64Array(SEGS)];
    const C = (this._rows ||= [0, 1].map(() => Array.from({ length: ROW }, () => [new Float64Array(COLS + 1), new Float64Array(COLS + 1)])));
    L.sides.forEach(({ rows }, side) => {
      rows.forEach((r, k) => curve(r.a, len, C[side][k][0], C[side][k][1], r.x, r.z));
      const top = rows[ROW - 1].a;
      for (let i = 0; i < SEGS; i++) this.rest[side][i] = side ? Math.PI - top[i] : top[i];
      spread(side, C[side][ROW - 1][0], C[side][ROW - 1][1], W);
    });
    this.over = [0, 1].map((side) => C[side][ROW - 1]);
    for (const m of this.walls) m.material.uniforms.share.value = share;
    for (const side of [0, 1]) { this.lid(side); this.block(side, C[side]); }
    // the boards lie under the lowest leaves, and the cloth of the spine between them
    const [r, l] = L.sides;
    this.board.position.set(r.out * g, 0, -this.thick - 0.0052 - 0.0022 * g);
    this.hinge.position.z = this.hung - 0.0022 * g;
    this.hinge.position.x = -0.006 - l.out * g;
    this.strip.scale.x = Math.max(0.002, (r.out + l.out + 0.074) * g);
    this.strip.position.set(-(l.out + 0.037) * g, 0, -this.thick - 0.0078);
    this.strip.visible = this.glue.visible = this.tail.visible = g > 0.4;
    const low = [-l.out, l.rows[0].z, 0, this.root, r.out, r.rows[0].z], q = this.glue.geometry.attributes.position;
    [[low[0], floor - 0.002], [low[0], low[1]], [0, low[3]], [low[4], low[5]]].forEach(([x, z], i) => q.setXYZ(i, x, -0.4985, z));
    q.setXYZ(0, 0, -0.4985, floor - 0.006);
    q.needsUpdate = true;
    this.tail.visible &&= L.g > 0.25;
    if (this.tail.visible && !(Math.abs(share - this.bound) < 0.0025)) { this.bound = share; this.tail.geometry.dispose(); this.tail.geometry = along(low); }
    this.under_ = [C[0][0][0][COLS] - r.out * g, C[1][0][0][COLS] - 0.006 - l.out * g];
    // the ribbon comes out of the leaves on the right
    const k = Math.min(1, Math.max(0.08, r.h / this.thick));
    this.case.ribbon.scale.z = k;
    this.case.ribbon.position.z = floor * (1 - k);
  }

  /** The sheets lie flat: those that are left, and those that have been folded over. */
  flatten() {
    const first = this.air[0], last = this.air[this.air.length - 1], c = last ? last.c1 : this.cut, l = first ? first.c0 : this.cut;
    const loose = (this.ream.loose.value = 1 - 0.80 * this.grown), key = `flat ${c} ${l} ${loose.toFixed(4)} ${this.ream.key}`;
    if (key === this.lain) return;
    this.lain = key;
    const S = this.ream.S, W = COLS + 1, tops = [S.floor + (S.n - c) * S.t, S.floor + l * S.t];
    this.rest = [new Float64Array(SEGS), new Float64Array(SEGS).fill(Math.PI)];
    this.over = tops.map((z, side) => { const x = Float64Array.from({ length: W }, (_, i) => (i / COLS) * this.width), at = new Float64Array(W).fill(z); spread(side, x, at, W); return [x, at]; });
    this.root = 0;
    this.ream.read(c, l);
    this.flat_.value = 1 + (l > 0 ? 1 : 0);
    this.lie(this.stacks[0], c, 0);
    this.stacks[1].visible = l > 0;
    if (l > 0) this.lie(this.stacks[1], l - 1, 1);
  }
  /** Lay a printed surface where sheet i lies. */
  lie(m, i, side) {
    const g = m.geometry, p = g.attributes.position, o = (this._o ||= [0, 0, 0, 0]), S = this.ream.S, W = COLS + 1, loose = this.ream.loose.value;
    for (let j = 0; j <= FINER; j++) for (let k = 0; k < W; k++) { lay(o, S, i, side, (k / COLS) * this.width, j / FINER - 0.5); p.setXYZ(j * W + k, o[0], o[1], o[2] + o[3] * loose + 0.0002); }
    p.needsUpdate = true;
    g.computeVertexNormals();
    if (side) { const n = g.attributes.normal; for (let q = 0; q < n.array.length; q++) n.array[q] = -n.array[q]; }
  }
  /** The height of what lies at a place, and which part of the sheet that is. */
  level(x, y) {
    if (!this.flat) return surface(x);
    const S = this.ream.S;
    if (x < 0) return surface(x);
    const [s, v] = this.under(x, y), o = lay((this._q ||= [0, 0, 0, 0]), S, this.cut, 0, Math.min(this.width, Math.max(0, s)), Math.min(0.5, Math.max(-0.5, v)));
    return o[2] + o[3] * this.ream.loose.value;
  }
  under(x, y) { const a = -slant(this.ream.S, this.cut), c = Math.cos(a), s = Math.sin(a), dx = x - PIN[0], dy = y - PIN[1]; return [PIN[0] + dx * c - dy * s, PIN[1] + dx * s + dy * c]; }

  /** The top page of one side, with how much of the lamp and of the room each part of it sees past the other pages. */
  lid(side) {
    const [x, z] = this.over[side], [ox, oz] = this.over[1 - side], q = this.stacks[side].geometry, k = side ? -1 : 1, W = COLS + 1;
    const p = q.attributes.position.array, n = q.attributes.normal.array, o = q.attributes.opens.array, E = light.lamp.value;
    for (let i = 0; i < W; i++) {
      const a = Math.max(0, i - 1), b = Math.min(COLS, i + 1), tx = x[b] - x[a], tz = z[b] - z[a], l = Math.hypot(tx, tz);
      // the highest thing towards the spine, as a slope
      let high = -9, out = -9;
      for (let j = 0; j < i; j++) high = Math.max(high, (z[j] - z[i]) / (x[i] - x[j] + 1e-5));
      for (let j = 0; j < W; j += 2) high = Math.max(high, (oz[j] - z[i]) / (x[i] + ox[j] + 1e-3));
      for (let j = i + 1; j < W; j += 2) out = Math.max(out, (z[j] - z[i]) / (x[j] - x[i] + 1e-5));
      const lo = Math.atan(Math.max(0, high)), hi = Math.atan(Math.max(0, out));
      const dx = E.x - k * x[i], lamp = Math.atan2(E.z - z[i], Math.abs(dx)), wall = dx * k < 0 ? lo : hi;
      const c = Math.min(1, Math.max(0, (lamp - wall) / 0.75 + 0.5)), see = c * c * (3 - 2 * c), sky = (Math.cos(lo) + Math.cos(hi)) / 2;
      for (const j of [0, 1]) {
        const v = (j * W + i) * 3, w = (j * W + i) * 2;
        p[v] = k * x[i]; p[v + 1] = j - 0.5; p[v + 2] = z[i];
        n[v] = (-tz / l) * k; n[v + 1] = 0; n[v + 2] = tx / l;
        o[w] = see; o[w + 1] = sky * sky;
      }
    }
    for (const id of ['position', 'normal', 'opens']) q.attributes[id].needsUpdate = true;
  }

  /** The cut edges of one side: the foot, along every leaf, and the slanting fore-edge. */
  block(side, rows) {
    const g = this.walls[side].geometry, W = COLS + 1, R = ROW + 1, k = side ? -1 : 1, floor = -this.thick, count = W * R + ROW * 2;
    if (!g.index) {
      for (const [id, n] of [['position', 3], ['normal', 3], ['uv', 2]]) g.setAttribute(id, new THREE.BufferAttribute(new Float32Array(count * n), n).setUsage(THREE.DynamicDrawUsage));
      const I = [];
      for (let r = 0; r < R - 1; r++) for (let i = 0; i < COLS; i++) { const v = r * W + i; I.push(v, v + 1, v + W + 1, v, v + W + 1, v + W); }
      for (let r = 0; r < ROW - 1; r++) { const v = W * R + r * 2; I.push(v, v + 1, v + 3, v, v + 3, v + 2); }
      g.setIndex(I);
    }
    const p = g.attributes.position.array, n = g.attributes.normal.array, u = g.attributes.uv.array;
    const put = (v, x, y, z, nx, ny, nz, a, b) => { p[v * 3] = k * x; p[v * 3 + 1] = y; p[v * 3 + 2] = z; n[v * 3] = k * nx; n[v * 3 + 1] = ny; n[v * 3 + 2] = nz; u[v * 2] = a; u[v * 2 + 1] = b; };
    for (let r = 0; r < R; r++) for (let i = 0; i < W; i++) {
      const [x, z] = rows[Math.max(0, r - 1)]; // the first row is the hollow under the lowest leaf
      put(r * W + i, x[i], -0.5, r ? z[i] : floor, 0, -1, 0.12, i / COLS, r ? (r - 1) / (ROW - 1) : -0.35);
    }
    for (let r = 0; r < ROW; r++) {
      const [x, z] = rows[r], a = rows[Math.max(0, r - 1)], b = rows[Math.min(ROW - 1, r + 1)];
      const tx = b[0][COLS] - a[0][COLS], tz = b[1][COLS] - a[1][COLS], l = Math.hypot(tx, tz) || 1;
      for (const j of [0, 1]) put(W * R + r * 2 + j, x[COLS], j - 0.5, z[COLS], tz / l, 0, -tx / l, 2 + j * 1.4, r / (ROW - 1));
    }
    for (const id of ['position', 'normal', 'uv']) g.attributes[id].needsUpdate = true;
  }

  /** Put the right page on every surface. */
  dress() {
    const many = this.air.some((t) => t.deep);
    for (const m of Object.values(this.wad)) m.visible = many;
    this.bake.stale();
    if (!this.flat) { const cut = this.bake.edges(this.single ? Math.ceil(this.leaves / 2) : this.leaves); for (const m of [...this.walls, this.wad.edge]) m.material.uniforms.cut.value = cut; }
    this.cutting.value = this.bake.stock();
    this.case.lining.value = this.bake.of(3, 0);
    const first = this.air[0], last = this.air[this.air.length - 1];
    const L = this.leftPage(first ? first.c0 : this.cut), R = this.rightPage(last ? last.c1 : this.cut);
    const put = (m, tex, ready, page, side) => {
      m.uniforms[tex === 'page' ? 'stock' : tex === 'front' ? 'stockF' : 'stockB'].value = this.bake.of(page, side);
      const ink = tex === 'page' ? 'ink' : tex === 'front' ? 'inkF' : 'inkB';
      m.uniforms[ink].value = this.ink ? this.ink.get(page) : this.pages.blank;
      const t = this.pages.get(page);
      m.uniforms[tex].value = t ? t.texture : this.pages.blank;
      m.uniforms[ready].value = t ? t.fade : 0;
      // until it has been drawn, the first page is the one seen on the desk
      if (this.flat && page === 1 && this.first && !(t && t.fade >= 1)) { m.uniforms[tex].value = this.first; m.uniforms[ready].value = 1; }
    };
    put(this.stacks[0].material, 'page', 'ready', R, 0);
    put(this.stacks[1].material, 'page', 'ready', L, 1);
    [[0, this.single ? 0 : R + 1], [1, this.flat ? (first ? first.c0 : this.cut) : L - 1]].forEach(([i, p]) => {
      const t = p > 0 ? this.pages.get(p) : null, u = this.stacks[i].material.uniforms;
      u.over.value = t ? t.texture : this.pages.blank;
      u.readyO.value = t ? t.fade : 0;
    });
    this.sheets.forEach((s, i) => {
      const t = this.air[i];
      s.visible = !!t && !t.deep;
      if (!t) return;
      if (t.deep) { put(this.wad.front.material, 'front', 'readyF', t.front, 0); put(this.wad.back.material, 'back', 'readyB', t.back, 1); return; }
      put(s.material, 'front', 'readyF', t.front, 0);
      put(s.material, 'back', 'readyB', t.back, 1);
    });
  }

  // ---------------------------------------------------------------- turning
  /** Take the next leaf (dir 1) or the one before (dir −1). → the Turn, or null at the ends. */
  take(dir, row = 3, to = null) {
    if (this.air.length >= MAX_AIR) return null;
    const first = this.air[0], last = this.air[this.air.length - 1];
    let c0, c1;
    if (dir > 0) {
      c0 = last ? last.c1 : this.cut;
      c1 = to === null ? c0 + 1 : to;
      if (c1 > this.maxCut) return null;
    } else {
      c1 = first ? first.c0 : this.cut;
      c0 = to === null ? c1 - 1 : to;
      if (c0 < 0) return null;
    }
    const t = new Turn(this.width, dir > 0 ? 0 : 1, row, this.rest);
    const l = t.leaf;
    const r = this.rest[dir > 0 ? 0 : 1];
    for (let k = 0; k < ROWS; k++) {
      l.a[k].set(r);
      l.b[k].set(r);
      l.place(k, l.a[k], l.x[k], l.z[k]);
    }
    Object.assign(t, { c0, c1, front: this.front(c0), back: this.back(c1 - 1) });
    if (!this.flat && c1 - c0 > 2) { // a thick bundle: it hardly bends, and is heavier
      t.deep = ((c1 - c0) / Math.max(1, this.leaves - 1)) * this.thick * (1 + BULK);
      const heavy = Math.min(1, t.deep / 0.05);
      l.stiff = 2 + 9 * heavy;
      t.pace = 7.6 - 1.7 * heavy;
    }
    if (dir > 0) this.air.push(t);
    else this.air.unshift(t);
    this.link();
    this.dress();
    return t;
  }

  /** A leaf still on its way the other way, which a turn in this direction takes back. */
  caught(dir) {
    const other = (t) => !t.held && t.front && !t.stray && t.leaf.goal === (dir > 0 ? 0 : 1);
    return dir > 0 ? this.air.find(other) : this.air.findLast(other);
  }

  /** Let a leaf go to a side (0 right, 1 left). Leaves cannot pass through each other, so those in its way go along. */
  send(t, side, speed) {
    t.send(side, speed);
    const i = this.air.indexOf(t);
    this.air.forEach((o, k) => { if (!o.held && o.leaf.goal !== side && (side ? k < i : k > i)) o.send(side); });
  }

  /** Blank leaves that fly over as the book opens (dir 1) or shuts (dir −1); they stand for all the pages before this one.
      What is seen as the first is lifted (top) and as the last comes to lie (end) is printed like the pages it covers. */
  flourish(dir, top, end) {
    if (this.air.length >= MAX_AIR) return;
    const t = new Turn(this.width, dir > 0 ? 0 : 1, 2 + Math.random(), this.rest);
    const l = t.leaf, r = this.rest[dir > 0 ? 0 : 1];
    for (let k = 0; k < ROWS; k++) { l.a[k].set(r); l.b[k].set(r); l.place(k, l.a[k], l.x[k], l.z[k]); }
    const c = this.cut;
    const right = dir > 0 ? top : end, left = dir > 0 ? end : top;
    Object.assign(t, { stray: true, c0: c, c1: c, front: right ? this.rightPage(c) : 0, back: left ? this.leftPage(c) : 0 });
    t.pace = 8;
    t.send(dir > 0 ? 1 : 0, 0);
    if (dir > 0) this.air.push(t); else this.air.unshift(t);
    this.link();
    this.dress();
  }

  /** c: how far the front cover is open. */
  cover(c) {
    if (this.flat) { this.grown = c; return this.settle(); }
    this.lifted = c;
    const grow = Math.min(1, Math.max(0, (c - 0.06) / 0.94)), g = (this.grown = grow * grow * (3 - 2 * grow)), thick = 0.002 + 0.998 * g;
    this.settle();
    this.hinge.rotation.y = -Math.PI * c;
    this.face.position.z = 0.007 + this.thick * thick;
    // the pages already read swing over with the cover
    this.left.position.z = this.root;
    this.left.rotation.y = Math.PI * (1 - c);
    this.left.visible = c > 0.06;
    for (const m of this.left.children) { m.scale.z = thick; m.position.z = -this.root * thick; }
    this.spine.visible = this.head.visible = c < 0.5;
  }

  link() {
    this.air.forEach((t, i) => {
      t.leaf.left = i ? this.air[i - 1].leaf : null;
      t.leaf.right = i < this.air.length - 1 ? this.air[i + 1].leaf : null;
    });
  }

  /** Everything in the air lies down at once. */
  land() {
    if (!this.air.length) return;
    this.cut = this.heading;
    this.air = [];
    this.spill = 0;
  }

  /** → true while anything moves. */
  update(dt) {
    if (!this.air.length) return false;
    this.spill = Math.min(this.spill + dt, 0.05);
    while (this.spill >= STEP) {
      this.spill -= STEP;
      for (const t of this.air) t.step();
    }
    this.settle();
    let landed = false;
    while (this.air.length && this.air[0].done && this.air[0].leaf.goal === 1) {
      this.cut = this.air.shift().c1;
      landed = true;
    }
    while (this.air.length && this.air[this.air.length - 1].done && this.air[this.air.length - 1].leaf.goal === 0) {
      const t = this.air.pop();
      if (!this.air.length) this.cut = t.c0;
      landed = true;
    }
    if (landed) {
      this.link();
      this.settle();
      this.dress();
    }
    const alpha = this.spill / STEP;
    this.air.forEach((t, i) => this.bend(this.sheets[i], t, alpha));
    this.shade();
    return this.air.length > 0;
  }

  /** The drawn sheet follows the simulated one, between its last two substeps. */
  bend(mesh, turn, alpha) {
    const { leaf } = turn;
    const W = COLS + 1;
    const cx = (this._cx ||= Array.from({ length: ROWS }, () => new Float64Array(W)));
    const cz = (this._cz ||= Array.from({ length: ROWS }, () => new Float64Array(W)));
    const mix = (this._mix ||= new Float64Array(SEGS));
    for (let k = 0; k < ROWS; k++) {
      const a = leaf.a[k], b = leaf.b[k];
      for (let i = 0; i < SEGS; i++) mix[i] = b[i] + (a[i] - b[i]) * alpha;
      curve(mix, leaf.len, cx[k], cz[k]);
    }
    const L = this.lines || LINES;
    const p = mesh.geometry.attributes.position.array, n = mesh.geometry.attributes.normal.array;
    for (let j = 0; j <= L; j++)
      for (let i = 0; i < W; i++) {
        const v = (j * W + i) * 3;
        p[v] = rowsAt(j / L, (k) => cx[ROWS - 1 - k][i]);
        p[v + 1] = j / L - 0.5;
        p[v + 2] = rowsAt(j / L, (k) => cz[ROWS - 1 - k][i]);
        p[v + 2] = Math.max(p[v + 2], surface(p[v]) + 0.0004) + 0.0018;
      }
    if (this.flat) this.pinned(turn, p);
    for (let j = 0; j <= L; j++)
      for (let i = 0; i < W; i++) {
        const v = (j * W + i) * 3;
        const l = i ? v - 3 : v, r = i < COLS ? v + 3 : v, d = j ? v - W * 3 : v, u = j < L ? v + W * 3 : v;
        const ax = p[r] - p[l], az = p[r + 2] - p[l + 2];
        const bx = p[u] - p[d], by = p[u + 1] - p[d + 1], bz = p[u + 2] - p[d + 2];
        let nx = -az * by, ny = az * bx - ax * bz, nz = ax * by;
        const q = Math.hypot(nx, ny, nz) || 1;
        n[v] = nx / q; n[v + 1] = ny / q; n[v + 2] = nz / q;
      }
    mesh.geometry.attributes.position.needsUpdate = mesh.geometry.attributes.normal.needsUpdate = true;
    if (turn.deep) this.bundle(turn, p, n);
  }

  /** The bundle around its middle leaf: it comes out of the one side and sinks into the other, and gapes a little on the way. */
  bundle(t, p, n) {
    const W = COLS + 1, L = LINES, { front, back, edge } = this.wad, f = Math.min(1, Math.max(0, t.leaf.hand.phi / Math.PI)), way = f * f * (3 - 2 * f), gape = 0.32 * Math.sin(Math.PI * f);
    const F = front.geometry.attributes.position.array, B = back.geometry.attributes.position.array;
    for (let j = 0; j <= L; j++) for (let i = 0; i < W; i++) {
      const v = (j * W + i) * 3, a = i ? v - 3 : v, b = i < COLS ? v + 3 : v, s = i / COLS, u = Math.min(1, s / 0.16);
      const tx = p[b] - p[a], tz = p[b + 2] - p[a + 2], q = Math.hypot(tx, tz) || 1, d = t.deep * (0.40 + 0.60 * u * u * (3 - 2 * u)) * (1 + gape * s * s), slide = 0.42 * t.deep * s;
      for (const [P, k, m] of [[F, d * way, slide * way], [B, -d * (1 - way), slide * (1 - way)]]) {
        P[v] = p[v] + n[v] * k + (tx / q) * m;
        P[v + 1] = p[v + 1] + n[v + 1] * k;
        P[v + 2] = p[v + 2] + n[v + 2] * k + (tz / q) * m;
      }
    }
    for (const m of [front, back]) { m.geometry.attributes.normal.array.set(n); m.geometry.attributes.position.needsUpdate = m.geometry.attributes.normal.needsUpdate = true; }
    const g = edge.geometry, count = (W * 2 + L + 1) * 2;
    if (!g.index) {
      for (const [id, k] of [['position', 3], ['normal', 3], ['uv', 2]]) g.setAttribute(id, new THREE.BufferAttribute(new Float32Array(count * k), k).setUsage(THREE.DynamicDrawUsage));
      const I = [];
      for (const [from, many] of [[0, W], [W, W], [W * 2, L + 1]]) for (let i = 0; i < many - 1; i++) { const v = (from + i) * 2; I.push(v, v + 2, v + 3, v, v + 3, v + 1); }
      g.setIndex(I);
    }
    const G = g.attributes.position.array, N = g.attributes.normal.array, U = g.attributes.uv.array;
    const put = (at, v, y, nx, ny, nz, x) => {
      for (const [k, P] of [[0, F], [1, B]]) { const o = at * 2 + k; G[o * 3] = P[v]; G[o * 3 + 1] = P[v + 1] + y; G[o * 3 + 2] = P[v + 2]; N[o * 3] = nx; N[o * 3 + 1] = ny; N[o * 3 + 2] = nz; U[o * 2] = x; U[o * 2 + 1] = k; }
    };
    for (let i = 0; i < W; i++) { put(i, i * 3, -0.0007, 0, -1, 0.12, i / COLS); put(W + i, (L * W + i) * 3, 0.0007, 0, 1, 0.12, i / COLS); }
    for (let j = 0; j <= L; j++) { const v = (j * W + COLS) * 3, tx = p[v] - p[v - 3], tz = p[v + 2] - p[v - 1], q = Math.hypot(tx, tz) || 1; put(W * 2 + j, v, 0, tx / q, 0, tz / q, 2 + (j / L) * 1.4); }
    for (const id of ['position', 'normal', 'uv']) g.attributes[id].needsUpdate = true;
    edge.material.uniforms.span.value.set(t.c0, t.c1).divideScalar(Math.max(1, this.leaves - 1));
  }

  /** A sheet in the air is held by the staple: it turns about it, and comes to lie exactly where the others lie. */
  pinned(t, p) {
    const { leaf } = t, W = COLS + 1, S = this.ream.S, loose = this.ream.loose.value, a = (this._pa ||= [0, 0, 0, 0]), b = (this._pb ||= [0, 0, 0, 0]), f = Math.min(1, Math.max(0, leaf.hand.phi / Math.PI)), way = f * f * (3 - 2 * f);
    const near = [0, 1].map((side) => { let most = 0; for (const r of leaf.a) for (let i = 2; i < SEGS; i++) most = Math.max(most, Math.abs(r[i] - (side ? Math.PI : 0))); const q = Math.max(0, 1 - most / 0.30); return q * q * (3 - 2 * q); });
    const i0 = t.c0, i1 = t.c1 - 1, big = TURNED * way, small = slant(S, i0) * (1 - way) + lean(i1) * way;
    const turn = (v, r, x, y) => { const c = Math.cos(r), s = Math.sin(r), dx = p[v] - x, dy = p[v + 1] - y; p[v] = x + dx * c - dy * s; p[v + 1] = y + dx * s + dy * c; };
    for (let j = 0; j <= this.lines; j++) for (let i = 0; i < W; i++) {
      const v = (j * W + i) * 3, x = (i / COLS) * this.width, y = j / this.lines - 0.5, d = fold(x, y) / 0.040;
      turn(v, big, 0, FOLD[0]); turn(v, small, ...PIN);
      lay(a, S, i0, 0, x, y); lay(b, S, i1, 1, x, y);
      const held = Math.exp(-d * d) * Math.min(1, Math.max(0, (y - FOLD[0] + 0.12) / 0.3)), r = 0.0006;
      for (let k = 0; k < 3; k++) {
        const A = a[k] + (k === 2 ? a[3] * loose + r : 0), B = b[k] + (k === 2 ? b[3] * loose + r : 0), mid = A + (B - A) * way;
        p[v + k] += (mid - p[v + k]) * held; p[v + k] += (A - p[v + k]) * near[0]; p[v + k] += (B - p[v + k]) * near[1];
      }
    }
  }

  /**
   * The shade the leaves throw on the pages. Seen from a spot on a page, a leaf covers one unbroken angle of the sky,
   * from the spine to its furthest point; what part of the lamp and of the sky lies behind that angle is all there is
   * to know, and gives soft edges for nothing.
   */
  shade() {
    const L = light.lamp.value, half = this.flat ? 0.62 : 0.2, deep = this.flat ? 0.58 : 0.7; // a lone sheet lets more of the room's light round it
    const raw = (this._raw ||= new Float32Array(ROWS * LU * 2));
    for (const side of [0, 1]) {
      const data = this.shades[side].image.data;
      if (!this.air.length) {
        if (this._plain && this._plain[side]) continue;
        data.fill(255);
      } else {
        const k0 = side ? -1 : 1;
        for (let k = 0; k < ROWS; k++)
          for (let i = 0; i < LU; i++) {
            const at = Math.min(COLS, Math.round((i / (LU - 1)) * COLS)), px = k0 * (this.over[side][0][at] + 0.002), pz = this.over[side][1][at] - 0.002;
            // angles measured from the outer edge of this side: the spine is at pi
            let low = Math.PI, tip = -9;
            for (const t of this.air) {
              const x = t.leaf.x[k], z = t.leaf.z[k];
              for (let q = 1; q <= SEGS; q++) {
                const a = Math.atan2(Math.max(0, z[q] - pz), k0 * (x[q] - px));
                if (a < low) low = a;
                if (k0 * x[q] > tip) tip = k0 * x[q];
              }
            }
            const lamp = Math.atan2(L.z - pz, k0 * (L.x - px));
            const c = Math.min(1, Math.max(0, (lamp + half - low) / (2 * half)));
            const cover = c * c * (3 - 2 * c) * (this.flat ? 0.22 + 0.78 * Math.exp(-Math.max(0, k0 * px - tip) / 0.17) : 1);
            const sky = (1 + Math.cos(low)) / 2;
            const o = (k * LU + i) * 2;
            raw[o] = 1 - deep * cover;
            raw[o + 1] = 1 - (this.flat ? 0.5 : 0.62) * sky;
          }
        for (let j = 0; j < LV; j++)
          for (let i = 0; i < LU; i++) {
            const o = (j * LU + i) * 4;
            for (let c = 0; c < 2; c++) {
              const v = rowsAt(j / (LV - 1), (k) => raw[((ROWS - 1 - k) * LU + i) * 2 + c]);
              data[o + c] = Math.max(0, Math.min(255, v * 255));
            }
          }
      }
      (this._plain ||= [])[side] = !this.air.length;
      this.shades[side].needsUpdate = true;
    }
  }
}
