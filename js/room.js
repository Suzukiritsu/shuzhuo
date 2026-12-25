// A desk, by day or at night. It was painted from the place where the eye rests, and again from close to the piles of books; the
// paintings are laid back over the same shapes, so the eye can move. Alive here: the steam, and the shadows of the books.
import * as THREE from '../vendor/three.module.js';
import { desk, PANES } from './case.js';
import { light } from './book.js';
import { bring, painting } from './load.js';

/** The light of each room. key: its colour, power: how strong, fill, air: the rest of the room. page, sky: the same for the
 * open pages, kept even enough to read by. side: is the light beyond the book (1) or on the reader's side (-1). fall: where the
 * open book's shadow goes. dim: how much darker the desk is while reading. steam: its colour, and how much is seen. */
const LIGHTS = {
  day: { wall: 0xd3cdc4, key: [1.0, 0.90, 0.77], power: 118, fill: [0.20, 0.215, 0.23], air: [0.30, 0.32, 0.345], plain: 0.85, page: [1.0, 0.965, 0.912], sky: [0.284, 0.282, 0.276], side: -0.75, dim: 0.06, fall: [0.050, 0.026], steam: [1, 1, 1, 0.16] },
  night: { wall: 0x0d0d0d, key: [1.0, 0.86, 0.70], power: 2.9, fill: [0.20, 0.185, 0.165], air: [0.055, 0.054, 0.054], plain: 0.45, page: [1.0, 0.945, 0.86], sky: [0.272, 0.258, 0.238], side: 0.90, dim: 0.08, fall: [0.055, -0.040], steam: [0.95, 0.90, 0.84, 0.26] },
  oak: { wall: 0x120d09, key: [1.0, 0.80, 0.55], power: 3.7, fill: [0.23, 0.190, 0.145], air: [0.080, 0.067, 0.054], plain: 0.45, page: [1.0, 0.920, 0.790], sky: [0.272, 0.244, 0.205], side: 0.90, dim: 0.08, fall: [0.055, -0.040], steam: [0.95, 0.86, 0.74, 0.24] },
};
export const ROOMS = Object.keys(LIGHTS);
const url = (p) => new URL(`../scene/${p}`, import.meta.url).href;
const FIRST = Math.tan((18.5 * Math.PI) / 180);

const VERT = `uniform mat4 room; uniform mat4 painted; uniform mat4 painted2; uniform mat4 painted3; varying vec4 vQ3; varying vec2 vUv; varying vec3 vP; varying vec4 vQ; varying vec4 vQ2; varying vec3 vR;
void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; vec4 q = room * w; vQ = painted * q; vQ2 = painted2 * q; vQ3 = painted3 * q; vR = q.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const LOOK = `uniform sampler2D map; uniform float dim; varying vec2 vUv; varying vec3 vP; varying vec4 vQ; varying vec4 vQ2; varying vec3 vR;
vec3 seen() { vec2 s = vQ.xy / vQ.w * 0.5 + 0.5; s = 1.0 - abs(1.0 - abs(s)); return texture2D(map, vec2(s.x, 1.0 - s.y)).rgb; }`;
// from close by, where the second painting reaches
const CLOSE = `uniform sampler2D near; uniform float drawn;
vec3 close(vec3 c) {
  if (drawn <= 0.0) return c;
  vec2 s = vQ2.xy / vQ2.w * 0.5 + 0.5, e = min(s, 1.0 - s);
  return mix(c, texture2D(near, vec2(s.x, 1.0 - s.y)).rgb, drawn * smoothstep(0.0, 0.08, min(e.x, e.y)) * step(0.0, vQ2.w));
}`;
const SHADOW = `${PANES} uniform vec4 win; uniform vec4 win2; uniform vec4 boxes[6]; uniform vec4 turns[6]; uniform float sure[6]; uniform vec3 lamp; uniform float soft_;
// how far outside a box, seen from above
float away(vec2 p, vec4 a, vec4 b) { p -= a.xy; p = vec2(dot(p, b.xy), dot(p, vec2(-b.y, b.x))); vec2 d = abs(p) - a.zw + 0.012; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - 0.012; }
float shaded(vec3 q, float deep) {
  float all = 1.0; vec3 up = lamp - q; deep *= panes(dot(win, vec4(q, 1.0)), dot(win2, vec4(q, 1.0)));
  for (int i = 0; i < 6; i++) {
    vec4 a = boxes[i], b = turns[i];
    if (a.z <= 0.0) continue;
    float t0 = b.z / up.z, t1 = min(b.w / up.z, 0.9), dark = 0.0;
    // where the way to the lamp comes nearest to the book, while it is as high: there is one such place, and it is closed in on
    float lo = t0, hi = t1, x = hi - 0.618 * (hi - lo), y = lo + 0.618 * (hi - lo), fx = away(q.xy + up.xy * x, a, b), fy = away(q.xy + up.xy * y, a, b);
    for (int k = 0; k < 6; k++) {
      if (fx < fy) { hi = y; y = x; fy = fx; x = hi - 0.618 * (hi - lo); fx = away(q.xy + up.xy * x, a, b); }
      else { lo = x; x = y; fx = fy; y = lo + 0.618 * (hi - lo); fy = away(q.xy + up.xy * y, a, b); }
    }
    float t = 0.5 * (lo + hi), w = 0.006 + 0.15 * t * soft_;
    dark = smoothstep(w, -w, min(min(fx, fy), min(away(q.xy + up.xy * t0, a, b), away(q.xy + up.xy * t1, a, b))));
    float low = b.z, d = away(q.xy, a, b), touch = exp(-max(d, 0.0) / (0.045 + low)) * 0.55 / (1.0 + low * 14.0);
    all *= mix(1.0, (1.0 - deep * dark) * (1.0 - touch), sure[i]);
  }
  return all;
}`;

export class Room {
  constructor(scene, renderer, book) {
    this.scene = scene;
    this.renderer = renderer;
    this.book = book;
    this.group = new THREE.Group();
    this.group.matrixAutoUpdate = false;
    scene.add(this.group);
    this.parts = {};
    this.u = {
      time: { value: 0 },
      foot: { value: new THREE.Vector4(-0.05, 0.75, 0.52, 0) }, // the opened cover on the desk: left, right, half its height, how open
      dim: { value: 1 },
      soft_: { value: 1 },
      fall: { value: new THREE.Vector2(0.055, -0.040) },
      win: { value: new THREE.Vector4() }, win2: { value: new THREE.Vector4() },
      room: { value: new THREE.Matrix4() },
      painted: { value: new THREE.Matrix4() },
      painted2: { value: new THREE.Matrix4() },
      painted3: { value: new THREE.Matrix4() },
      sit: { value: null }, sat: { value: 0 }, // the desk around the open book, and how much of that painting is seen
      near: { value: null },
      lamp: { value: new THREE.Vector3(-1, 0.8, 0.9) },
      boxes: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) }, sure: { value: new Float32Array(6).fill(1) },
      turns: { value: Array.from({ length: 6 }, () => new THREE.Vector4(1, 0, 0, 0)) },
      drawn: { value: 0 }, // how much of the second painting is seen
    };
    this.eye = new THREE.Vector3(0.24, -2.34, 1.6);
    this.set(0.105, [-0.1, -0.12]);
  }
  /** How the book lies on the desk; the book itself never moves, the desk is laid out around it. k: its size there, foot: its own depth. */
  set(turn, [x, y], k = 1, foot = 0.0862) {
    Object.assign(this, { turn, spot: [x, y], k, foot });
    this.lay();
  }
  /** The book is taken up from the desk to be read, and passes over what stands there. */
  raise(high, fore = 0) {
    if (high === this.high && fore === this.fore) return;
    this.high = high;
    this.fore = fore; // how far it has been drawn towards the reader
    this.lay();
  }
  lay() {
    const { spot, k, foot, high = 0, fore = 0 } = this, turn = this.turn * (1 - 0.6 * fore), x = spot[0] + 0.42 * fore, y = spot[1] - 0.40 * fore;
    const m = (this._l ||= new THREE.Matrix4()).makeRotationZ(turn).scale(new THREE.Vector3(k, k, k)).setPosition(x, y, -0.086 + foot * k + high);
    this.u.room.value.copy(m);
    this.group.matrix.copy(m).invert();
    this.group.matrixWorldNeedsUpdate = true;
    desk.unit.value = 1 / (k * k);
    if (!this.plan) return;
    desk.bulb.value.fromArray(this.plan.lamp).applyMatrix4(this.group.matrix);
    const t = (this._t ||= new THREE.Matrix4()).copy(m).transpose(); // planes of the desk, as the book sees them
    desk.pane.value.copy(this.u.win.value).applyMatrix4(t);
    desk.pane2.value.copy(this.u.win2.value).applyMatrix4(t);
  }

  /** A wide screen with room for them takes the larger paintings. */
  roomy() { return innerWidth > innerHeight && !matchMedia('(pointer: coarse)').matches && this.renderer.capabilities.maxTextureSize >= 8192; }

  async picture(n, told) {
    return painting(this.renderer, await bring(url(n), told && ((d) => told(d * 0.7))), { told: told && ((d) => told(0.7 + 0.3 * d)) });
  }
  /** Bring a room's pictures and shapes; enter() then steps into it. */
  async fetch(id, told) {
    const large = this.roomy(), tex = (n) => this.picture(`${id}/${n}${large ? '-l' : ''}.webp`, told && ((d) => told(n, d)));
    const [plan, bin, full, bare] = await Promise.all([fetch(url(`${id}/room.json`)).then((r) => r.json()), bring(url(`${id}/room.bin`), told && ((d) => told('bin', d))).then((r) => r.arrayBuffer()), tex('full'), tex('bare')]);
    return { id, large, plan, bin, full, bare };
  }

  enter({ id, large, plan, bin, full, bare }) {
    const gone = [...Object.values(this.parts), this.steam].filter(Boolean), spent = this.old || [];
    this.group.remove(...gone);
    this.old = [full, bare];
    this.u.near.value = bare; this.nearly = 0;
    this.large = large;
    const l = (this.light = LIGHTS[id]);
    desk.power.value = l.power; desk.plain.value = l.plain;
    desk.key.value.setRGB(...l.key); desk.fill.value.setRGB(...l.fill); desk.air.value.setRGB(...l.air);
    light.lampColor.value.setRGB(...l.page); light.sky.value.setRGB(...l.sky);
    this.u.fall.value.fromArray(l.fall);
    this.u.soft_.value = plan.window ? 3 : 1; // the sun is far away, and small
    const [win, win2] = plan.window || [[0, 0, 0, 0], [0, 0, 0, 0]];
    this.u.win.value.fromArray(win); this.u.win2.value.fromArray(win2);
    this.plan = plan;
    this.eye.fromArray(plan.eye);
    this.id = id;
    this.u.lamp.value.fromArray(plan.lamp);
    this.set(this.turn, this.spot, this.k, this.foot);
    const [kx, ky] = large ? [1 / plan.large[0], 1 / plan.large[1]] : [1 / plan.tan, 1 / plan.tan];
    this.u.painted.value.set(kx, 0, 0, 0, 0, ky, 0, 0, 0, 0, -1, 0, 0, 0, -1, 0).multiply(new THREE.Matrix4().set(...plan.view.flat()));
    const [nx, ny] = large ? [1 / plan.large[2], 1 / plan.large[3]] : [1 / plan.near.tan, 2 / plan.near.tan];
    this.u.painted2.value.set(nx, 0, 0, 0, 0, ny, 0, 0, 0, 0, -1, 0, 0, 0, -1, 0).multiply(new THREE.Matrix4().set(...plan.near.view.flat()));

    if (plan.sit) { const m = 1 / plan.sit.tan; this.u.painted3.value.set(m / 1.6, 0, 0, 0, 0, m, 0, 0, 0, 0, -1, 0, 0, 0, -1, 0).multiply(new THREE.Matrix4().set(...plan.sit.view.flat())); }
    this.u.sit.value = bare; this.sitting = 0;
    const mats = {
      desk: new THREE.ShaderMaterial({
        uniforms: { map: { value: bare }, ...this.u }, vertexShader: VERT,
        fragmentShader: `${LOOK} ${CLOSE} ${SHADOW} uniform vec2 fall; uniform vec4 foot; uniform sampler2D sit; uniform float sat; varying vec4 vQ3;
          float box(vec2 p, vec2 a, vec2 b) { vec2 d = max(a - p, p - b); return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
          void main() {
            vec3 c = vec3(0.0); float dark = 1.0, own = 0.0;
            if (sat > 0.0) { vec2 s = vQ3.xy / vQ3.w * 0.5 + 0.5, e = min(s, 1.0 - s); own = sat * smoothstep(0.0, 0.04, min(e.x, e.y)); c = texture2D(sit, vec2(s.x, 1.0 - s.y)).rgb; }
            if (own < 1.0) { c = mix(close(seen()), c, own); dark = mix(shaded(vR, 0.70 - 0.32 * drawn), 1.0, own); }
            // the open book: dark where it touches, and its shadow falling away from the lamp
            float touch = box(vP.xy, vec2(foot.x, -foot.z), vec2(foot.y, foot.z)), thrown = box(vP.xy - fall, vec2(foot.x, -foot.z), vec2(foot.y, foot.z));
            dark *= 1.0 - foot.w * 0.62 * exp(-max(touch, 0.0) / 0.012);
            dark *= 1.0 - foot.w * 0.66 * smoothstep(0.035, -0.045, thrown);
            dark *= 1.0 - foot.w * 0.30 * exp(-max(touch, 0.0) / 0.085);
            c = pow(c, vec3(2.2)) * dark; c = pow(c, vec3(1.0 / 2.2));
            gl_FragColor = vec4(c * dim, 1.0);
          }`,
      }),
    };
    const plain = `${LOOK} void main() { gl_FragColor = vec4(seen() * dim, 1.0); }`;
    mats.room = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { map: { value: bare }, ...this.u }, vertexShader: VERT, fragmentShader: `${LOOK} ${CLOSE} void main() { gl_FragColor = vec4(close(seen()) * dim, 1.0); }` });
    mats.things = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { map: { value: full }, ...this.u }, vertexShader: VERT, fragmentShader: plain });
    for (const name of ['desk', 'room', 'things']) {
      const q = plan[name], g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(new Uint16Array(bin, q.at, q.points * 4), 4), 3, 0, true));
      g.setIndex(new THREE.BufferAttribute(new Uint32Array(bin, q.index, q.corners), 1));
      const m = new THREE.Mesh(g, mats[name]);
      m.scale.fromArray(q.size); m.position.fromArray(q.lo); m.frustumCulled = false;
      this.parts[name] = m;
      this.group.add(m);
    }
    this.group.add((this.steam = this.vapour(plan.mug)));
    this.renderer.setClearColor(l.wall, 1);
    for (const m of gone) { m.geometry.dispose(); m.material.dispose(); } // last, so that what both rooms draw with is kept
    spent.forEach((t) => t.dispose());
  }
  /** Only the files, for the browser to keep. */
  async scout(id) {
    if (navigator.connection?.saveData) return;
    const e = this.roomy() ? '-l' : '';
    for (const n of ['room.json', 'room.bin', `full${e}.webp`, `bare${e}.webp`]) await fetch(url(`${id}/${n}`), { priority: 'low' }).then((r) => r.blob()).catch(() => {});
  }

  /** The second painting, brought when it is first needed. */
  async closer() {
    if (this.nearly) return;
    this.nearly = 1;
    const id = this.id, t = await this.picture(`${id}/near${this.large ? '-l' : ''}.webp`);
    if (id !== this.id) return t.dispose();
    this.u.near.value = t; this.nearly = 2; this.old.push(t);
  }

  /** The desk as it is seen while reading, brought once the first pictures are up. */
  async settle() {
    if (this.sitting) return;
    this.sitting = 1;
    const id = this.id, t = await this.picture(`${id}/sit${this.large ? '-l' : ''}.webp`);
    if (id !== this.id) return t.dispose();
    this.u.sit.value = t; this.sitting = 2; this.old.push(t);
  }

  /** A little steam over the mug. */
  vapour([x, y, z]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.62, 1, 1), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { ...this.u, years: this.book.sheet.u.years },
      vertexShader: VERT,
      fragmentShader: `uniform sampler2D years; uniform float time; uniform float dim; varying vec2 vUv;
        void main() {
          float h = vUv.y, t = time;
          float x = vUv.x - 0.5 + (texture2D(years, vec2(0.13, h * 0.32 - t * 0.021)).r - 0.5) * 0.75 * h;
          float a = texture2D(years, vec2(x * 0.42 + 0.3, h * 0.24 - t * 0.034)).r, b = texture2D(years, vec2(x * 0.62 + 0.7, h * 0.36 - t * 0.052 + a * 0.12)).r;
          float wisp = smoothstep(0.44, 0.80, a * 0.5 + b * 0.62);
          float body = exp(-pow(x / (0.10 + 0.20 * h), 2.0)) * smoothstep(0.0, 0.16, h) * smoothstep(1.0, 0.25, h);
          gl_FragColor = vec4(vec3(${this.light.steam.slice(0, 3).map((q) => q.toFixed(2))}), wisp * body * ${this.light.steam[3].toFixed(2)} * dim);
        }`,
    }));
    m.rotation.x = Math.PI / 2 - 0.35;
    m.position.set(x, y + 0.08, z + 0.21 + 0.29);
    m.renderOrder = 5;
    return m;
  }

  /** Where the eye is: at the desk, or (lean 1) before the piles, at x along them. top: how high the pile there is. */
  pose(p, q, look, aspect, lean, x, top) {
    const t = this.u.time.value, m = (this._m ||= new THREE.Matrix4()), aim = (this._a ||= new THREE.Vector3()), up = (this._u ||= new THREE.Vector3()), at = (this._e ||= new THREE.Vector3());
    // it breathes a little, and the gilt with it
    const bx = Math.sin(t * 0.31) * 0.010, bz = Math.sin(t * 0.23 + 1.0) * 0.006, tall = Math.min(1, Math.max(0, (1.45 - aspect) / 0.8));
    p.set(this.eye.x + look * 0.32 + bx, this.eye.y, this.eye.z + bz);
    aim.set(0.21 + 0.08 * tall + look * 0.10, 0.34, 0.20 - 0.06 * tall);
    if (lean > 0) {
      p.lerp(at.set(x - 0.24 + bx * 0.5, -1.42, 0.90 + top * 0.45 + bz * 0.5), lean);
      aim.lerp(at.set(x + 0.02, 0.46, -0.02 + top * 0.42), lean);
    }
    p.applyMatrix4(this.group.matrix); aim.applyMatrix4(this.group.matrix); up.set(0, 0, 1);
    m.lookAt(p, aim, up);
    q.setFromRotationMatrix(m);
  }
  fov(aspect, lean) {
    const f = Math.max(FIRST, 0.285 / aspect), n = Math.max(0.285, 0.31 / aspect);
    return (Math.atan(f + (n - f) * lean) * 360) / Math.PI;
  }

  /** e: 0 at the desk … 1 reading */
  show(e) {
    const b = this.book, open = b.lifted, on = Math.min(1, Math.max(0, (open - 0.55) / 0.4));
    if (b.flat) b.ream.strong.value = Math.max(0, 1 - (this.high || 0) / 0.05);
    this.u.foot.value.set(-b.reach() , b.reach(), 0.518, on * Math.max(0, 1 - (this.high || 0) / 0.12));
    this.u.dim.value = 1 - (this.light?.dim || 0) * e * e;
    this.way = Math.min(1, Math.max(0, (e - 0.35) / 0.55));
    desk.here.value = 1 - e;
    const read = e > 0.995;
    for (const m of [this.steam, this.parts.room, this.parts.things]) if (m) m.visible = !read;
  }
  update(t, dt) {
    this.u.time.value = t % 3600;
    this.seen = this.nearly === 2 ? Math.min(1, (this.seen || 0) + dt * 2.5) : 0;
    this.u.drawn.value = desk.lean.value * this.seen;
    this.sharp = this.sitting === 2 ? Math.min(1, (this.sharp || 0) + dt * 2.5) : 0;
    this.u.sat.value = (this.way || 0) * this.sharp;
  }

  /** Is the book under this point of the screen? */
  hit(x, y, camera) {
    const r = (this._r ||= new THREE.Raycaster());
    r.setFromCamera(new THREE.Vector2(x * 2 - 1, 1 - y * 2), camera);
    const o = r.ray.origin, d = r.ray.direction, t = -o.z / d.z;
    const px = o.x + d.x * t, py = o.y + d.y * t;
    return t > 0 && px > -0.12 && px < this.book.width + 0.12 && py > -0.62 && py < 0.62;
  }
  /** Is enough of the lamp in the picture for a finger to find it? */
  shows(camera) {
    const g = this.plan?.globe;
    if (!g) return true;
    const v = new THREE.Vector3(g[0], g[1], g[2]).applyMatrix4(this.group.matrix).project(camera);
    return Math.abs(v.x) < 1 && Math.abs(v.y) < 1;
  }
  /** Is the lamp under this place on the screen? Its globe, its stem or its foot. */
  lamp(x, y, camera) {
    const { globe, foot } = this.plan || {};
    if (!globe) return false;
    const see = (px, py, pz) => { const v = new THREE.Vector3(px, py, pz).applyMatrix4(this.group.matrix).project(camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; };
    const [gx, gy] = see(...globe), [ex] = see(globe[0] + globe[3], globe[1], globe[2]), [fx, fy] = see(...foot), r = Math.abs(ex - gx), X = x * innerWidth, Y = y * innerHeight;
    return Math.hypot(X - gx, Y - gy) < r * 1.12 || (Y > gy && Y < fy + r * 0.45 && Math.abs(X - (gx + (fx - gx) * (Y - gy) / (fy - gy))) < r * 0.75);
  }
}
