// What a binding looks like: a colour picture and a relief for the board and for the spine. The books that came with the
// room have theirs painted; a brought book has its own stamped here, from undyed cloth and a die. Pictures are shared.
import * as THREE from '../vendor/three.module.js';
import { CLOTHS, face, spine } from './binder.js';

export const COVERS = [];
const url = (n) => new URL(`../covers/${n}.webp`, import.meta.url).href;

export class Looks {
  constructor(renderer) {
    this.renderer = renderer;
    this.kept = new Map(); // key → { users, got: Promise }
  }

  async picture(n) {
    const r = await fetch(url(n));
    if (!r.ok) throw new Error(n);
    return this.texture(await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
  }
  texture(image) {
    const t = new THREE.Texture(image);
    t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8; t.needsUpdate = true;
    this.renderer.initTexture(t);
    return t;
  }

  /** b: the book, shape: how wide its board is for its height, wide: its spine likewise. big: for the middle of the desk. */
  board(b, shape, big) {
    if (b.src) {
      const n = `${b.cover}-${shape < 0.755 ? 'tall' : 'wide'}${big ? '' : '-s'}`;
      return this.take(n, () => Promise.all([this.picture(n), this.picture(`${n}-r`)]));
    }
    const h = big ? 1600 : 480, w = Math.round(h * shape);
    return this.take(`${this.word(b)}|${w}x${h}`, () => this.stamp(b, face({ ...b, note: b.note }, shape, h), shape, false));
  }
  back(b, wide) {
    if (b.src) return this.take(`${b.cover}-spine`, () => Promise.all([this.picture(`${b.cover}-spine`), this.picture(`${b.cover}-spine-r`)]));
    return this.take(`${this.word(b)}|spine ${wide.toFixed(3)}`, () => this.stamp(b, spine(b, 1700, wide), wide, true));
  }
  word(b) { return [b.id, b.title, b.note, b.cloth, b.drawing].join('|'); }
  color(b, out) {
    if (b.src) return out.set(COVERS.find((c) => c.id === b.cover).color).convertSRGBToLinear();
    return out.setRGB(...CLOTHS.find((c) => c.id === b.cloth).dye);
  }

  /** → { key, map, relief }; give() it back when it is no longer worn. */
  async take(key, make) {
    let k = this.kept.get(key);
    if (!k) this.kept.set(key, (k = { users: 0, got: make() }));
    k.users++;
    try {
      const [map, relief] = await k.got;
      return { key, map, relief };
    } catch (e) { this.kept.delete(key); throw e; }
  }
  give(look) {
    const k = look && this.kept.get(look.key);
    if (!k || --k.users > 0) return;
    this.kept.delete(look.key);
    k.got.then((all) => all.forEach((t) => (t.target || t).dispose()));
  }

  /** Dye the cloth and press the die into it, on the graphics chip. */
  async stamp(b, die, shape, turned) {
    const cloth = await (this.cloth ||= this.picture('blank').then((t) => { t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; t.needsUpdate = true; return t; }));
    const { dye, foil, metal } = CLOTHS.find((c) => c.id === b.cloth);
    this.press ||= (() => {
      const m = new THREE.ShaderMaterial({
        depthTest: false, depthWrite: false, blending: THREE.NoBlending,
        uniforms: { cloth: { value: cloth }, die: { value: null }, dye: { value: new THREE.Vector3() }, foil: { value: new THREE.Vector3() }, metal: { value: 0 }, shape: { value: 1 }, turned: { value: 0 }, relief: { value: 0 }, texel: { value: new THREE.Vector2() } },
        vertexShader: 'varying vec2 st; void main() { st = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: /* glsl */ `
          uniform sampler2D cloth; uniform sampler2D die; uniform vec3 dye; uniform vec3 foil; uniform float metal; uniform float shape; uniform float turned; uniform float relief; uniform vec2 texel; varying vec2 st;
          float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y); }
          float cloud(vec2 p) { return noise(p) * 0.5 + noise(p * 2.1 + 7.0) * 0.28 + noise(p * 4.3 + 3.0) * 0.22; }
          vec4 threads(vec2 q, float blurred) { return texture2D(cloth, q, blurred); }
          vec4 weave(float blurred) { // true to size whatever the board's shape, worn at both of its edges
            if (turned > 0.5) return threads(vec2(0.34 + st.y * shape / 0.79, st.x), blurred);
            float k = shape / 0.79, w = smoothstep(0.42, 0.58, st.x);
            return mix(threads(vec2(st.x * k, st.y), blurred), threads(vec2(1.0 - (1.0 - st.x) * k, st.y), blurred), w);
          }
          vec3 toScreen(vec3 c) { return mix(12.92 * c, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
          float pressed(vec2 o) { return texture2D(die, st + o * texel).a; }
          void main() {
            vec4 t = weave(0.0); float g = t.r * t.r * 3.0;
            float d = pressed(vec2(0.0)), soft = d * 0.28;
            for (int i = 0; i < 6; i++) { float a = float(i) * 1.0472; soft += pressed(vec2(cos(a), sin(a)) * 1.6) * 0.12; }
            vec2 p = turned > 0.5 ? vec2(st.x, st.y * shape) : vec2(st.x * shape, st.y);
            float worn = smoothstep(0.62, 0.86, cloud(p * 26.0) * 0.55 + cloud(p * 150.0) * 0.45 + (g - 1.0) * 0.10);
            float hold = d * (1.0 - worn * mix(0.42, 0.60, metal));
            if (relief > 0.5) {
              float h = mix(t.a, weave(4.0).a, 0.74 * soft) - 0.085 * soft;
              gl_FragColor = vec4(vec3(h), hold * metal);
            } else {
              vec3 c = dye * mix(g, 1.0, dye.r > 0.3 ? 0.25 : 0.0);
              vec3 top = foil * (metal > 0.5 ? 0.66 + 0.50 * cloud(p * 34.0) : 0.72 + 0.28 * g);
              gl_FragColor = vec4(toScreen(mix(c, top, hold)), 1.0);
            }
          }`,
      });
      const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m), s = new THREE.Scene();
      q.frustumCulled = false;
      s.add(q);
      return { s, u: m.uniforms, eye: new THREE.Camera() };
    })();
    const { s, u, eye } = this.press, r = this.renderer;
    await (this.pressed ||= r.compileAsync(s, eye));
    const t = this.texture(die);
    u.die.value = t; u.dye.value.set(...dye); u.foil.value.set(...foil); u.metal.value = metal; u.shape.value = shape; u.turned.value = turned ? 1 : 0; u.texel.value.set(1 / die.width, 1 / die.height);
    const out = [0, 1].map((i) => {
      const g = new THREE.WebGLRenderTarget(die.width, die.height, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8 });
      u.relief.value = i;
      r.setRenderTarget(g);
      r.render(s, eye);
      g.texture.target = g;
      g.texture.image = { width: die.width, height: die.height };
      return g.texture;
    });
    r.setRenderTarget(null);
    t.dispose();
    return out;
  }
}
