// The binding: two boards in stamped cloth, a rounded spine, the edges of the leaves, a ribbon.
import * as THREE from '../vendor/three.module.js';

/** The light on the desk, seen from the book: set by the room. */
export const desk = {
  bulb: { value: new THREE.Vector3(-1, 0.9, 0.95) },
  power: { value: 2.55 }, // of the lamp
  key: { value: new THREE.Color(1, 0.9, 0.78) }, // its colour
  fill: { value: new THREE.Color(0.4, 0.38, 0.35) }, // from the rest of the room
  air: { value: new THREE.Color(0.1, 0.1, 0.1) },
  plain: { value: 0 }, // how little colour the room gives to bright metal
  pane: { value: new THREE.Vector4() }, // where a point stands across a window's light, and up it
  pane2: { value: new THREE.Vector4() },
  unit: { value: 1 }, // how small the book is on the desk: its own measure, squared, to the desk's
  here: { value: 1 }, // 1 on the desk … 0 reading
  lean: { value: 0 }, // 1 with the eye close to the piles
};

/** Light through a window with four bars across and one along; all of it where there is no window. */
export const PANES = /* glsl */ `
float bar(float d, float h) { return smoothstep(-0.034, 0.034, d + h) - smoothstep(-0.034, 0.034, d - h); }
float panes(float u, float v) {
  float a = abs(u), shut = bar(a - 0.46, 0.035) + bar(a - 1.38, 0.035) + smoothstep(-0.034, 0.034, u - 1.80) + smoothstep(0.034, -0.034, u + 1.95);
  float over = bar(v - 0.62, 0.035) + smoothstep(-0.034, 0.034, v - 1.45) + smoothstep(0.034, -0.034, v + 0.97);
  return (1.0 - min(shut, 1.0)) * (1.0 - min(over, 1.0));
}`;

export const DESK_LIGHT = /* glsl */ `${PANES}
uniform vec3 key; uniform vec3 fill; uniform vec3 air; uniform float plain; uniform vec4 pane; uniform vec4 pane2;
float sunlit(vec3 p) { return panes(dot(pane, vec4(p, 1.0)), dot(pane2, vec4(p, 1.0))); }
uniform vec3 bulb; uniform float here; uniform float power; uniform float unit; uniform float lean;
vec3 lit(vec3 p, vec3 n) {
  vec3 d = bulb - p; float r2 = dot(d, d); d /= sqrt(r2);
  float a = max(0.0, (dot(n, d) + 0.12) / 1.12); // a dome of glass is no point
  vec3 lamp_ = key * a * power * unit / r2 * sunlit(p);
  vec3 room_ = fill * max(0.0, dot(n, normalize(vec3(-0.55, -0.42, 0.8))));
  vec3 sky_ = air * (0.6 + 0.4 * n.z);
  vec3 close = mix(vec3(1.0, 0.82, 0.62), vec3(0.9), plain) * (1.0 - plain * 0.6) * lean * 0.85 * max(0.0, dot(n, vec3(0.02, -0.62, 0.78)));
  return lamp_ + room_ + sky_ + close;
}
// what a bright metal sees around it
vec3 around(vec3 r, vec3 p, float rough) {
  vec3 l = normalize(bulb - p), up = normalize(vec3(-0.42, 0.62, 0.66));
  float wide = mix(26.0, 5.0, rough);
  vec3 c = vec3(0.10, 0.075, 0.052);
  c += vec3(1.0, 0.74, 0.47) * 1.25 * pow(max(0.0, dot(r, up)), mix(9.0, 3.5, rough));
  c += vec3(1.0, 0.80, 0.56) * 4.2 * pow(max(0.0, dot(r, l)), wide);
  c += vec3(1.0, 0.82, 0.58) * lean * 0.62 * pow(max(0.0, dot(r, vec3(0.05, -0.72, 0.69))), 2.2);
  return mix(c, vec3(dot(c, vec3(0.4, 0.4, 0.2))), plain) + air * 0.8;
}
vec3 gloss(vec3 p, vec3 n, vec3 v, float rough) {
  vec3 l = normalize(bulb - p), h = normalize(l + v); float a = rough * rough, a2 = a * a, nh = max(dot(n, h), 0.0), d = nh * nh * (a2 - 1.0) + 1.0;
  vec3 q = bulb - p;
  return key * power * 0.86 * unit / dot(q, q) * sunlit(p) * max(dot(n, l), 0.0) * min(a2 / (3.14159 * d * d), 14.0);
}`;

const VERT = `attribute vec2 board; varying vec2 vUv; varying vec2 vB; varying vec3 vP; varying vec3 vN; varying vec3 vT; varying vec3 vS; varying float vIn;
void main() { vUv = uv; vB = board; vIn = -normal.z; mat3 m = mat3(modelMatrix); vN = m * normal; vT = m * vec3(1.0, 0.0, 0.0); vS = m * vec3(0.0, 1.0, 0.0); vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

/** A board with round corners and soft edges. x from 0 to w, y about 0. board: how far from the joint, in our units. */
export function slab(w, h, t, r = 0.012) {
  const P = [], e = 0.0042;
  for (const [cx, cy, a0] of [[w - r, h / 2 - r, 0], [r, h / 2 - r, 90], [r, -h / 2 + r, 180], [w - r, -h / 2 + r, 270]])
    for (let i = 0; i < 7; i++) { const a = ((a0 + 15 * i) * Math.PI) / 180; P.push([cx + r * Math.cos(a), cy + r * Math.sin(a), Math.cos(a), Math.sin(a)]); }
  const n = P.length, pos = [], nor = [], uv = [], bd = [], idx = [];
  const add = (x, y, z, a, b, c) => { pos.push(x, y, z); nor.push(a, b, c); uv.push(Math.min(0.998, Math.max(0.002, x / w)), Math.min(0.998, Math.max(0.002, y / h + 0.5))); bd.push(x, y); return pos.length / 3 - 1; };
  const rings = [];
  for (let i = 0; i <= 8; i++) { // the edge, from the back round to the front
    const s = i < 4 ? -1 : 1, a = i < 4 ? ((4 - i) / 4) * 90 : i === 4 ? 0 : ((i - 4) / 4) * 90, c = Math.cos((a * Math.PI) / 180), q = Math.sin((a * Math.PI) / 180);
    rings.push(P.map(([x, y, a1, b1]) => add(x - a1 * e * (1 - c), y - b1 * e * (1 - c), s * (t / 2 - e + e * q), a1 * c, b1 * c, s * q)));
  }
  for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < n; i++) { const k = (i + 1) % n, A = rings[j], B = rings[j + 1]; idx.push(A[i], A[k], B[k], A[i], B[k], B[i]); }
  for (const [s, R] of [[1, rings[8]], [-1, rings[0]]]) for (let i = 1; i < n - 1; i++) s > 0 ? idx.push(R[0], R[i], R[i + 1]) : idx.push(R[0], R[i + 1], R[i]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('board', new THREE.Float32BufferAttribute(bd, 2)); g.setIndex(idx);
  return g;
}

/** The round back of the book, from the lower board to the upper. */
export function back(h, z0, z1, bulge) {
  const nv = 24, pos = [], nor = [], uv = [], bd = [], idx = [], m = (z0 + z1) / 2, q = (z1 - z0) / 2;
  for (const y of [-h / 2, h / 2]) for (let j = 0; j <= nv; j++) {
    const a = (-0.5 + j / nv) * Math.PI, c = Math.cos(a), s = Math.sin(a), x = -bulge * Math.pow(Math.max(0, c), 0.8);
    const l = Math.hypot(c / bulge, s / q); pos.push(x + 0.006, y, m + q * s); nor.push(-c / bulge / l, 0, s / q / l); uv.push(0.5 - y / h, j / nv); bd.push(1, y);
  }
  for (let j = 0; j < nv; j++) idx.push(j, j + nv + 1, j + nv + 2, j, j + nv + 2, j + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('board', new THREE.Float32BufferAttribute(bd, 2)); g.setIndex(idx);
  return g;
}

/** How long the way round the back is, for the height of the book. */
export const round = (thick) => { const q = (thick + 0.025) / 2, b = 0.026; return (Math.PI * Math.sqrt((q * q + b * b) / 2)) / 1.036; };

function ribbon(thick) {
  // out of the foot of the book, over the edge and along the desk
  const c = new THREE.CatmullRomCurve3([[0.300, -0.42, -0.0385], [0.300, -0.505, -0.0390], [0.302, -0.535, -0.052], [0.306, -0.552, -0.078], [0.314, -0.580, -0.0848], [0.332, -0.625, -0.0850], [0.346, -0.680, -0.0838]].map((p) => new THREE.Vector3(p[0], p[1], (p[2] * (thick + 0.0112)) / 0.0862)));
  const n = 40, w = 0.0125, pos = [], uv = [], idx = [];
  for (let i = 0; i <= n; i++) {
    const p = c.getPoint(i / n), t = c.getTangent(i / n), s = new THREE.Vector3(-t.y, t.x, 0).normalize().multiplyScalar(-w), cut = i === n ? 0.012 : 0;
    pos.push(p.x - s.x, p.y - s.y, p.z, p.x, p.y + cut, p.z + 0.0006, p.x + s.x, p.y + s.y, p.z); uv.push(0, i / n, 0.5, i / n, 1, i / n);
    if (i < n) for (const k of [0, 1]) { const a = i * 3 + k; idx.push(a, a + 1, a + 4, a, a + 4, a + 3); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** The two cloths of one book, board and spine, and what they are wearing. */
export class Binding {
  constructor(common, looks) {
    this.looks = looks;
    this.under = { value: 0 }; // another book lies on it
    this.lies = { value: 0 }; // how far the lowest leaf reaches over the lining of an open board
    this.u = { map: { value: null }, relief: { value: null }, there: { value: 0 }, texel: { value: new THREE.Vector2(1, 1) } };
    this.v = { map: { value: null }, relief: { value: null }, there: this.u.there, texel: { value: new THREE.Vector2(1, 1) } };
    const make = (u, spine, bare = false) => new THREE.ShaderMaterial({
      side: spine ? THREE.DoubleSide : THREE.FrontSide,
      uniforms: { ...common, ...desk, ...u, under: this.under, lies: this.lies, lining: (this.lining ||= { value: null }), dye: (this.dye ||= { value: new THREE.Color(0.02, 0.05, 0.045) }) },
      vertexShader: VERT,
      fragmentShader: /* glsl */ `
        ${common.LIGHT} ${DESK_LIGHT}
        uniform sampler2D map; uniform sampler2D relief; uniform float there; uniform vec2 texel; uniform vec3 dye; uniform float under; uniform float lies; uniform sampler2D lining;
        varying vec2 vUv; varying vec2 vB; varying vec3 vP; varying vec3 vN; varying vec3 vT; varying vec3 vS; varying float vIn;
        vec3 lin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
        void main() {
          vec3 n = normalize(vN), v = normalize(cameraPosition - vP);
          vec2 st = vec2(vUv.x, 1.0 - vUv.y);
          vec4 m = texture2D(relief, st);
          vec3 c = lin(texture2D(map, st).rgb);
          float metal = m.a * there;
          vec2 g = vec2(texture2D(relief, st + vec2(texel.x, 0.0)).r - texture2D(relief, st - vec2(texel.x, 0.0)).r, texture2D(relief, st - vec2(0.0, texel.y)).r - texture2D(relief, st + vec2(0.0, texel.y)).r) * there;
          float near = 1.0 / (1.0 + 3.0 * max(fwidth(st.x) / texel.x - 1.0, 0.0));
          ${spine ? 'vec3 t = normalize(vS) * -1.0, s = normalize(cross(n, t));' : 'vec3 t = normalize(vT), s = normalize(vS);'}
          n = normalize(n - (t * g.x + s * g.y) * mix(2.3, 1.5, metal) * mix(0.45, 1.0, near));
          float shut = 1.0;
          ${spine ? '' : `// the joint, where the board swings
          float j = vB.x - 0.036, w = 0.0115; float dent = exp(-j * j / (w * w));
          n = normalize(n - normalize(vT) * (j / w) * dent * 0.85); shut = 1.0 - 0.34 * dent;`}
          shut *= 1.0 - under * 0.62 * smoothstep(0.55, 0.95, abs(normalize(vN).z));
          ${spine ? 'shut *= mix(1.0, 0.42 + 0.58 * smoothstep(0.0, 0.16, vUv.y) * smoothstep(1.0, 0.86, vUv.y), 0.8);' : ''}
          ${bare ? 'float wv = sin(vP.x * 1500.0) * sin(vP.y * 1500.0); float rub = smoothstep(0.5095, 0.5165, abs(vB.y)) * (0.5 + 0.5 * grain(floor(vP.xy * 240.0))); c = (dye * 1.5 + vec3(0.020, 0.019, 0.014) * rub) * (0.95 + 0.30 * wv * smoothstep(1.6, 0.5, fwidth(vP.y * 1500.0)) + 0.16 * (grain(floor(vP.xy * 700.0)) - 0.5)); metal = 0.0;' : 'c = mix(dye, c, there); if (lies > 0.0) { float in_ = smoothstep(0.075, 0.035, vB.x); c = mix(c, dye * 1.4, in_); metal *= 1.0 - in_; }'}
          float rough = mix(0.80, 0.30, metal);
          vec3 e = lit(vP, n) * shut, o;
          vec3 matt = c * e + e * 0.035 * pow(1.0 - max(dot(n, v), 0.0), 3.0) + gloss(vP, n, v, 0.62) * 0.022;
          vec3 r = reflect(-v, n);
          vec3 gold = c * (around(r, vP, 0.35 + 0.4 * m.r) * 1.5 + gloss(vP, n, v, 0.34) * 0.5 + e * 0.12) * shut;
          o = mix(matt, gold, metal);
          if (vIn > 0.6) { // the paper pasted inside
            vec2 rim = vec2(vB.x * (1.0 / vUv.x - 1.0), 0.518 - abs(vB.y)); float d = min(rim.x, rim.y);
            // the cloth comes round the edge of the board, folded at the corners; the paper lies over it
            float turned = 1.0 - smoothstep(0.0170, 0.0174, d), lip = exp(-pow((d - 0.0162) / 0.0013, 2.0)), ridge = exp(-pow((d - 0.0205) / 0.0018, 2.0));
            float fold = exp(-pow((rim.x - rim.y) / 0.0012, 2.0)) * step(max(rim.x, rim.y), 0.0172);
            vec4 q = texture2D(lining, vec2(vB.y * 0.92 + 0.5, vB.x * 0.80 + 0.1));
            float light = 1.0 + (q.a - 0.5) * 0.7;
            vec3 paste = q.rgb * vec3(0.70, 0.63, 0.50) * light;
            // cloth and glue show through a little, and the rim has browned
            paste *= 1.0 - 0.30 * exp(-(d - 0.017) / 0.010) * vec3(0.7, 1.0, 1.25);
            paste *= 1.0 + 0.16 * ridge;
            if (lies > 0.0) paste *= 1.0 - 0.78 * exp(-max(vB.x - lies, 0.0) / 0.010);
            vec3 cloth = mix(matt, dye * e, metal) * (1.0 - 0.55 * fold) * (1.0 - 0.45 * lip);
            o = mix(paste * lit(vP, normalize(vN)), cloth, turned);
          }
          gl_FragColor = vec4(toScreen(soft(o)) + (grain(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
        }`,
    });
    this.cloth = make(this.u, false);
    this.plain = make({ ...this.u, there: { value: 0 } }, false, true); // cloth with nothing stamped on it
    this.round = make(this.v, true);
  }
  /** Put on the binding of a book. shape: its board's width to its height, wide: its spine's. */
  async wear(b, shape, wide, big) {
    const turn = (this.turn = (this.turn || 0) + 1), got = await Promise.all([this.looks.board(b, shape, big), this.looks.back(b, wide)]);
    if (turn !== this.turn) return got.forEach((g) => this.looks.give(g));
    [this.u, this.v].forEach((u, i) => { u.map.value = got[i].map; u.relief.value = got[i].relief; u.texel.value.set(1 / got[i].relief.image.width, 1 / got[i].relief.image.height); });
    this.looks.color(b, this.dye.value);
    this.u.there.value = 1;
    this.worn?.forEach((g) => this.looks.give(g));
    this.worn = got;
  }
  dispose() {
    this.turn = -1;
    this.worn?.forEach((g) => this.looks.give(g));
    this.cloth.dispose(); this.round.dispose(); this.plain.dispose();
  }
}

/** The binding of the book in the middle of the desk: it opens, and has a ribbon. */
export class Case extends Binding {
  constructor(common, looks) {
    super(common, looks);
    this.ribbon = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: { ...common, ...desk }, vertexShader: VERT.replace('attribute vec2 board;', '').replace('vB = board;', 'vB = uv;'),
      fragmentShader: /* glsl */ `${common.LIGHT} ${DESK_LIGHT} varying vec2 vUv; varying vec3 vP; varying vec3 vN;
        void main() { vec3 n = normalize(vN); if (n.z < 0.0) n = -n; vec3 v = normalize(cameraPosition - vP); n = normalize(n + vec3((vUv.x - 0.5) * 0.35, 0.0, 0.0));
          float rib = 0.88 + 0.12 * sin(vUv.y * 900.0); float edge = smoothstep(0.0, 0.10, min(vUv.x, 1.0 - vUv.x));
          vec3 c = vec3(0.34, 0.028, 0.022) * rib * (0.6 + 0.4 * edge); float tucked = smoothstep(0.10, 0.34, vUv.y);
          gl_FragColor = vec4(toScreen(soft((c * lit(vP, n) + vec3(1.0, 0.45, 0.35) * gloss(vP, n, v, 0.42) * 0.055) * mix(0.25, 1.0, tucked))), 1.0); }`,
    }));
  }
  shape(w, h, thick) {
    this.face?.dispose(); this.spine?.dispose(); this.ribbon.geometry.dispose();
    this.face = slab(w, h, 0.013);
    this.spine = back(h, -thick - 0.0115, 0.0135, 0.026);
    this.ribbon.geometry = ribbon(thick);
  }
}
