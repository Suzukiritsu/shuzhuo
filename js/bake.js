// Paper and cut edges, painted once into pictures. The paper can be as rich as it likes: while a page turns, the tablet
// only looks at the finished picture.
import * as THREE from '../vendor/three.module.js';
import { SHEET } from './sheet.js';

const LOOKS = 4; // different sheets for each side of the book
const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

function target(w, h, across = THREE.ClampToEdgeWrapping) {
  const t = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 8, wrapS: across, wrapT: THREE.ClampToEdgeWrapping });
  t.texture.colorSpace = THREE.SRGBColorSpace; // eight bits go further in the darks
  return t;
}

export class Bake {
  constructor(renderer, sheet) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.scene.add(this.quad);
    this.pages = [0, 1].map(() => Array.from({ length: LOOKS }, () => ({ rt: target(896, 1344), done: '' })));
    this.cut = { rt: target(1024, 2048, THREE.RepeatWrapping), done: '' };
    this.sheet = sheet;
    this.page = new THREE.ShaderMaterial({
      uniforms: { ...sheet.u, seed: { value: 1 }, side: { value: 0 }, from: { value: new THREE.Vector3() } }, vertexShader: VERT, depthTest: false,
      fragmentShader: /* glsl */ `varying vec2 vUv; uniform float seed; uniform float side; uniform vec3 from; ${SHEET}
        void main() {
          vec2 slope; float flip = 1.0 - 2.0 * side;
          vec3 c = sheetAt(vUv, seed, flip, slope);
          gl_FragColor = vec4(c, clamp(0.5 + dot(slope, from.xy) * tooth_ * 1.6, 0.0, 1.0));
        }`.replace('tooth_', '(0.05 + tooth * 0.20)'),
    });
    this.edge = new THREE.ShaderMaterial({
      uniforms: { ...sheet.u, leaves: { value: 200 } }, vertexShader: VERT, depthTest: false,
      fragmentShader: /* glsl */ `varying vec2 vUv; uniform float leaves; uniform sampler2D felt; uniform sampler2D years; uniform float age; uniform float tooth; uniform vec3 paper;
        float dice(float n) { return fract(sin(n * 91.345 + 3.1) * 47453.545); }
        void main() {
          float a = vUv.x, v = vUv.y, ends = v * (1.0 - v) * 4.0;
          // no leaf runs quite straight, and they wander together
          float way = (texture2D(years, vec2(a, v * 0.35)).r - 0.5) * 2.4 + (texture2D(years, vec2(a * 2.0, v * 1.1 + 0.3)).g - 0.5) * 0.8;
          float n = v * leaves + way * min(1.0, ends * 3.0), id = floor(n), f = n - id, sig = floor(id / 8.0);
          float own = dice(id), out_ = texture2D(years, vec2(a * 3.0 + own * 7.0, own * 3.7)).g; // how far this leaf stands out, here
          float lip = smoothstep(0.0, 0.20, f) * smoothstep(1.0, 0.72, f), deep = dice(id + 0.5);
          float tone = 0.80 + 0.17 * own + 0.26 * (out_ - 0.5);
          tone *= 1.0 - (0.20 + 0.30 * deep) * (1.0 - lip);
          // eight leaves are folded into one another; between two such folds there is a wider gap
          float k = fract(id / 8.0), gap = step(k, 0.06) * (1.0 - smoothstep(0.0, 0.62, f));
          tone *= 1.0 - gap * (0.30 + 0.30 * dice(sig + 0.2));
          tone *= 0.85 + 0.27 * dice(sig) + 0.20 * (dice(floor(id / 3.0) + 0.7) - 0.5);
          vec4 y = texture2D(years, vec2(a * 1.0, v * 0.55 + 0.17)), w = texture2D(years, vec2(a * 2.0, v * 5.0));
          vec3 c = paper * mix(vec3(0.98, 0.94, 0.86), vec3(0.93, 0.76, 0.53), age * (0.45 + 0.75 * y.r)) * tone;
          c *= 1.0 - age * vec3(0.20, 0.34, 0.46) * smoothstep(0.50, 0.80, y.g) * (0.4 + 0.6 * w.a);
          c *= 1.0 - age * 0.55 * y.b * vec3(0.35, 0.60, 0.80);
          c *= 1.0 + 0.10 * (texture2D(felt, vec2(a * 5.0, v * 9.0)).a - 0.5);
          gl_FragColor = vec4(c, 0.5 + (0.5 - f) * lip * 0.6 + (out_ - 0.5) * 0.25);
        }`,
    });
    this.blank = this.pages[0][0].rt.texture;
  }

  /** Make its programs ready beforehand. */
  async warm() {
    for (const m of [this.page, this.edge]) { this.quad.material = m; await this.renderer.compileAsync(this.scene, this.camera); }
  }

  paint(rt, material) {
    const r = this.renderer, was = r.getRenderTarget();
    this.quad.material = material;
    r.setRenderTarget(rt);
    r.render(this.scene, this.camera);
    r.setRenderTarget(was);
  }

  /** The key of the paper as it is now. */
  stale() { const k = this.sheet.now; this.key = [k.tooth, k.shade, k.age, k.laid, this.sheet.u.wide.value.toFixed(3)].join(); }

  /** The paper of a page. side: 0 right, 1 left */
  of(page, side) {
    const i = (page * 7 + (page >> 2)) % LOOKS, s = this.pages[side][i];
    if (s.done !== this.key) {
      this.page.uniforms.seed.value = i * 5 + side * 3 + 2;
      this.page.uniforms.side.value = side;
      this.page.uniforms.from.value.set(side ? -0.58 : -0.76, 0.44, 0.5);
      this.paint(s.rt, this.page);
      s.done = this.key;
    }
    return s.rt.texture;
  }
  /** One of the sheets that will be wanted later. → true while there are more */
  ahead() {
    for (const side of [0, 1]) for (let p = 0; p < 32; p++) {
      const i = (p * 7 + (p >> 2)) % LOOKS;
      if (this.pages[side][i].done !== this.key) { this.of(p, side); return true; }
    }
    return false;
  }
  /** The edge of a thick book, for those that lie shut: a thin one takes a part of it. */
  stock() {
    this.pile ||= { rt: target(512, 1024, THREE.RepeatWrapping), done: '' };
    if (this.pile.done !== this.key) { this.edge.uniforms.leaves.value = 220; this.paint(this.pile.rt, this.edge); this.pile.done = this.key; }
    return this.pile.rt.texture;
  }
  edges(leaves) {
    const n = Math.min(320, Math.max(8, leaves)), key = `${n} ${this.key}`;
    if (this.cut.done !== key) { this.edge.uniforms.leaves.value = n; this.paint(this.cut.rt, this.edge); this.cut.done = key; }
    return this.cut.rt.texture;
  }
}
