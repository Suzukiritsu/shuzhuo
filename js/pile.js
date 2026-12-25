// The books that are not being read: they lie in piles at the right of the desk, spines to the reader. One is taken out
// and laid in the middle; the one that lay there goes back on top of the pile. Everything here is in the desk's measure.
import * as THREE from '../vendor/three.module.js';
import { Binding, slab, back, round } from './case.js';
import { block, sewn } from './book.js';
import { Stapled, forget } from './ream.js';

export const DESK = -0.086;
const X = 1.36, STEP = 1.16, FRONT = 0.24; // the first pile, the way to the next, how near the spines come
const HIGH = 6; // books in a pile, before another is begun
const PILES = 3;
const SHEETS = [0.87, -0.33]; // papers lie before the first pile, the newest on top
const TOP = 0.0157; // of a closed book over its own ground
const smooth = (t) => (t = Math.min(1, Math.max(0, t))) * t * t * (t * (6 * t - 15) + 10);
const part = (t, a, b) => Math.min(1, Math.max(0, (t - a) / (b - a)));
const odd = (word, n) => { let h = n * 7919; for (const c of word) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 15; return ((h >>> 0) % 2001) / 1000 - 1; };

const shells = new Map();
/** The shapes of a closed book, shared by all of one size. */
function shell(w, thick) {
  const key = `${w.toFixed(4)}|${thick.toFixed(4)}`;
  if (!shells.has(key)) shells.set(key, { face: slab(w, 1.036, 0.013), under: slab(w - 0.004, 1.036, 0.012), spine: back(1.036, -thick - 0.0115, 0.0135, 0.026), leaves: block(new THREE.BufferGeometry(), 1, w - 0.047, 1, thick), band: sewn(thick) });
  return shells.get(key);
}

/** What of the desk a book covers, for its shadow: written into two vectors. */
function cover({ p, yaw, k }, w, tall, a, b) {
  const c = Math.cos(yaw), s = Math.sin(yaw), h = (w / 2) * k;
  a.set(p.x + c * h, p.y + s * h, h + 0.004, 0.518 * k);
  b.set(c, s, p.z - DESK, p.z - DESK + tall);
}

export class Volume {
  constructor(book, b, size, big = false) {
    this.b = b;
    this.big = big;
    this.binding = new Binding(book.common, book.looks);
    this.group = new THREE.Group();
    this.edge = book.edge();
    const mesh = (m) => { const q = new THREE.Mesh(new THREE.BufferGeometry(), m); this.group.add(q); return q; };
    this.face = mesh(this.binding.cloth); this.under = mesh(this.binding.cloth); this.spine = mesh(this.binding.round); this.leaves = mesh(this.edge); this.band = mesh(book.head.material);
    this.face.position.set(-0.006, 0, 0.0092);
    this.at = { p: new THREE.Vector3(), yaw: 0, k: 1, tip: 0 };
    this.size(size).catch((e) => console.error('cover', e));
  }
  /** { w: the board, thick, k: how large on the desk } */
  size(s) {
    Object.assign(this, { w: s.w, thick: s.thick, k: s.k });
    const g = shell(s.w, s.thick);
    this.face.geometry = g.face; this.under.geometry = g.under; this.spine.geometry = g.spine; this.leaves.geometry = g.leaves; this.band.geometry = g.band;
    this.under.position.z = -s.thick - 0.0052;
    this.foot = s.thick + 0.0112;
    this.edge.uniforms.deep.value = Math.min(1, s.thick / 0.165); this.edge.uniforms.left.value = (s.thick * 97 + s.w * 31) % 1;
    this.tall = (this.foot + TOP) * s.k;
    return this.wear(this.big);
  }
  wear(big) {
    this.big = big;
    return this.binding.wear(this.b, this.w / 1.036, round(this.thick), big);
  }
  /** p: the middle of the spine on whatever it lies on. */
  put({ p, yaw, k = this.k, tip = 0 }) {
    Object.assign(this.at, { yaw, k, tip });
    this.at.p.copy(p);
    this.group.position.set(p.x, p.y, p.z + this.foot * k);
    this.group.rotation.set(0, tip, yaw, 'ZYX');
    this.group.scale.setScalar(k);
  }
  hit(ray, bx, m) {
    m.copy(this.group.matrixWorld).invert();
    const r = ray.clone().applyMatrix4(m);
    bx.min.set(-0.03, -0.518, -this.foot); bx.max.set(this.w, 0.518, TOP);
    const p = r.intersectBox(bx, new THREE.Vector3());
    return p ? p.applyMatrix4(this.group.matrixWorld).distanceTo(ray.origin) : Infinity;
  }
  shadow(a, b) { cover(this.at, this.w, this.tall, a, b); }
  dispose() { this.binding.dispose(); this.edge.dispose(); this.group.removeFromParent(); }
}

export class Piles {
  /** size(b): the measure of a book on the desk. place(b): where the book in the middle lies, { p, yaw, k }. */
  constructor(book, room, { size, place, landed, papers }) {
    Object.assign(this, { book, room, size, place, landed, papers });
    this.sheets = [];
    this.group = new THREE.Group();
    room.group.add(this.group);
    this.all = new Map(); // id → Volume
    this.piles = [[]];
    this.room = room;
    this.boxes = room.u.boxes.value;
    this.turns = room.u.turns.value;
    this.fly = null;
    this.hot = null;
  }

  volume(b, big) {
    let v = this.all.get(b.id);
    if (!v) { this.all.set(b.id, (v = b.kind === 'paper' ? new Stapled(this.book, b, this.size(b), this.papers(b)) : new Volume(this.book, b, this.size(b), big))); this.group.add(v.group); }
    return v;
  }
  /** Every book but the one in the middle. order: the piles as they were left. */
  lay(books, hero, order = [], sheets = this.sheets) {
    this.hero = hero;
    const loose = books.filter((b) => b !== hero && b.kind === 'paper').map((b) => b.id);
    this.sheets = [...sheets.filter((id) => loose.includes(id)), ...loose.filter((id) => !sheets.includes(id))];
    const left = new Map(books.filter((b) => b !== hero && b.kind !== 'paper').map((b) => [b.id, b]));
    this.piles = order.map((p) => p.filter((id) => left.has(id) && left.delete(id))).filter((p) => p.length);
    for (const b of left.values()) this.room_().push(b.id);
    for (const [id, v] of this.all) if (!this.heaps.some((p) => p.includes(id)) && !(this.fly && (this.fly.v === v || this.fly.old === v))) { v.dispose(); this.all.delete(id); }
    for (const p of this.heaps) for (const id of p) this.volume(books.find((b) => b.id === id));
    if (!this.fly) for (const p of this.heaps) for (const id of p) this.all.get(id).put(this.slot(id));
    this.settle();
  }
  /** Its shape is no longer right: made anew when it is next needed. */
  drop(id) { this.all.get(id)?.dispose(); this.all.delete(id); }
  /** The piles, and the papers. */
  get heaps() { return [...this.piles, this.sheets]; }
  /** The pile a new book goes on. */
  room_() {
    const free = this.piles.find((p) => p.length < HIGH);
    if (free) return free;
    if (this.piles.length < PILES) { this.piles.push([]); return this.piles.at(-1); }
    return this.piles.reduce((a, b) => (b.length < a.length ? b : a));
  }
  slot(id, piles = this.piles) {
    const n = this.sheets.indexOf(id);
    if (n >= 0) {
      let z = DESK;
      for (let i = 0; i < n; i++) z += this.all.get(this.sheets[i]).tall;
      const step = Math.min(1, 4 / Math.max(1, this.sheets.length - 1)) * n;
      const far = this.way || 0;
      return { p: new THREE.Vector3(SHEETS[0] + step * 0.045 + odd(id, 3) * 0.014 + far * (1.25 + 0.06 * n), SHEETS[1] - step * 0.062 + odd(id, 5) * 0.012 - far * 0.12, z), yaw: -0.085 + odd(id, 9) * 0.075 - far * 0.22, k: this.all.get(id).k };
    }
    const j = piles.findIndex((p) => p.includes(id)), v = this.all.get(id);
    let z = DESK;
    for (const o of piles[j]) { if (o === id) break; z += this.all.get(o).tall; }
    return { p: new THREE.Vector3(X + j * STEP + odd(id, 3) * 0.035, FRONT + odd(id, 5) * 0.03, z), yaw: Math.PI / 2 + odd(id, 9) * 0.05, k: v.k };
  }
  height(x) {
    const j = Math.min(this.piles.length - 1, Math.max(0, Math.round((x - X) / STEP)));
    return (this.piles[j] || []).reduce((s, id) => s + (this.all.get(id)?.tall || 0), 0);
  }
  get ends() { return [X, X + Math.max(0, this.piles.length - 1) * STEP]; }

  /** Sizes again, after the screen has changed. */
  resize() {
    for (const v of this.all.values()) v.size(this.size(v.b)).catch((e) => console.error('cover', e));
    if (!this.fly) for (const p of this.heaps) for (const id of p) this.all.get(id).put(this.slot(id));
    this.settle();
  }
  settle() {
    this.sheets.forEach((id, i) => { const v = this.all.get(id); if (v) v.ream.loose.value = i < this.sheets.length - 1 ? 0.12 : 1; });
    for (const p of this.piles) p.forEach((id, i) => { const v = this.all.get(id); if (v) v.binding.under.value = i < p.length - 1 ? 1 : 0; });
    this.shadows();
  }

  /** The nearest book under this point of the screen, or null. */
  at(x, y, camera) {
    const r = (this._r ||= new THREE.Raycaster()), bx = (this._b ||= new THREE.Box3()), m = (this._m ||= new THREE.Matrix4());
    r.setFromCamera(new THREE.Vector2(x * 2 - 1, 1 - y * 2), camera);
    let best = null, far = Infinity;
    for (const p of this.heaps) for (const id of p) { const v = this.all.get(id), d = v.hit(r.ray, bx, m); if (d < far) { far = d; best = v; } }
    return best;
  }
  /** The book under the finger comes out a little. */
  touch(v) { this.hot = v; }

  /**
   * Lay another book in the middle. from: 'pile', or 'hand' for one that was just brought. gone: the old one is taken away.
   * The caller hides its own book when this is called, and shows it again at landed().
   */
  swap(b, old, { from = 'pile', gone = false } = {}) {
    const v = this.volume(b), o = old && this.volume(old, true), before = new Map();
    for (const p of this.heaps) for (const id of p) before.set(id, this.slot(id));
    let a;
    if (from === 'pile') a = { p: v.at.p.clone(), yaw: v.at.yaw, k: v.k };
    else a = { p: new THREE.Vector3(0.35, -2.0, 0.95), yaw: 0.35, k: v.k };
    const j = this.piles.findIndex((p) => p.includes(b.id));
    if (j >= 0) this.piles[j] = this.piles[j].filter((id) => id !== b.id);
    this.sheets = this.sheets.filter((id) => id !== b.id);
    if (o && !gone) (o.sheets ? this.sheets : j >= 0 ? this.piles[j] : this.room_()).push(old.id);
    const after = new Map();
    for (const p of this.heaps) for (const id of p) after.set(id, this.slot(id));
    this.hero = b;
    if (o) { o.binding.under.value = 0; o.put(this.place(old)); }
    v.binding.under.value = 0;
    v.put(a);
    v.wear(true).catch((e) => console.error('cover', e));
    this.fly = { t: 0, v, a, b: this.place(b), old: o, oa: o && this.place(old), ob: o && (gone ? { p: new THREE.Vector3(-0.2, -2.3, 0.9), yaw: 0.5, k: o.k } : after.get(old.id)), gone, before, after, hand: from === 'hand', heard: 0 };
    this.shadows();
  }

  /** → true while a book moves. */
  update(dt) {
    let on = false;
    for (const v of this.all.values()) {
      const to = v === this.hot ? 1 : 0;
      if (Math.abs((v.out || 0) - to) > 1e-3) { v.out = (v.out || 0) + (to - (v.out || 0)) * (1 - Math.exp(-dt * 16)); on = true; } else v.out = to;
      if (on && !this.fly) { const s = this.slotOf(v); if (s) { s.p.y -= 0.045 * v.out; if (v.sheets) s.p.z += 0.012 * v.out; v.put({ ...s, up: v.sheets ? 0.012 * v.out : 0 }); } }
    }
    const f = this.fly;
    if (!f) { if (on) this.shadows(); return on; }
    f.t += dt / 1.55;
    const t = f.t, p = (this._p ||= new THREE.Vector3());
    // the book: out of the pile towards the reader, then over to the middle
    if (f.hand) {
      const s = smooth(part(t, 0.12, 0.95));
      p.lerpVectors(f.a.p, f.b.p, s); p.z += Math.sin(Math.PI * s) * 0.10;
      f.v.put({ up: p.z - f.b.p.z, p, yaw: f.a.yaw + (f.b.yaw - f.a.yaw) * s, k: f.v.k, tip: 0.10 * Math.sin(Math.PI * s) });
    } else if (f.v.sheets) { // a few sheets are simply taken up and put down
      const s = smooth(part(t, 0.06, 0.95)), up = Math.sin(Math.PI * s) * 0.26;
      p.lerpVectors(f.a.p, f.b.p, s); p.z += up;
      f.v.put({ p, yaw: f.a.yaw + (f.b.yaw - f.a.yaw) * s, k: f.v.k, tip: -0.10 * Math.sin(Math.PI * s), up });
    } else {
      const s = smooth(part(t, 0, 0.46)), q = smooth(part(t, 0.36, 0.97)), low = f.a.p.z - DESK;
      p.set(f.a.p.x - 0.20 * s, f.a.p.y - 0.84 * s, f.a.p.z);
      p.lerp(f.b.p, q); p.z += Math.sin(Math.PI * Math.min(1, q * 1.08)) * (0.17 - 0.12 * Math.min(1, low / 0.4));
      f.v.put({ p, yaw: f.a.yaw + (f.b.yaw - f.a.yaw) * q, k: f.v.k, tip: -0.09 * Math.sin(Math.PI * q) });
    }
    // the one that lay there: up and over, onto the pile
    if (f.old) {
      const s = smooth(part(t, 0.02, 0.86)), high = f.old.sheets ? 0.30 : Math.max(0.30, f.ob.p.z + 0.34);
      p.lerpVectors(f.oa.p, f.ob.p, s); p.z = f.oa.p.z + (f.ob.p.z - f.oa.p.z) * smooth(s) + Math.sin(Math.PI * Math.pow(s, 0.8)) * high;
      f.old.put({ up: Math.min(p.z - DESK, Math.max(0, p.z - f.ob.p.z) + 1 - s), p, yaw: f.oa.yaw + (f.ob.yaw - f.oa.yaw) * smooth(part(t, 0.10, 0.74)), k: f.old.k, tip: 0.12 * Math.sin(Math.PI * s) });
    }
    // those that lay above it come down
    const d = part(t, 0.40, 0.53);
    for (const [id, to] of f.after) {
      if (f.old && id === f.old.b.id) continue;
      const v = this.all.get(id), was = f.before.get(id);
      p.lerpVectors(was.p, to.p, d * d); v.put({ p, yaw: was.yaw + (to.yaw - was.yaw) * d, k: v.k });
    }
    if (f.heard < 1 && t > 0.84 && f.old && !f.gone) { f.heard = 1; this.landed('pile'); }
    if (t >= 1) {
      this.fly = null;
      if (f.old && !f.gone) f.old.wear(false).catch((e) => console.error('cover', e));
      if (f.gone && f.old) { f.old.dispose(); this.all.delete(f.old.b.id); if (f.old.sheets) forget(f.old.b.id); }
      this.settle();
      this.landed('desk', f.v);
      return true;
    }
    this.shadows();
    return true;
  }
  /** While something is read, the papers are pushed aside, and what lies beyond the edge of the picture is not drawn. o: how far it is open. */
  aside(o) {
    const s = smooth(part(o, 0.05, 0.62));
    this.group.visible = o < 1;
    if (s === this.way || this.fly) return;
    this.way = s;
    for (const id of this.sheets) this.all.get(id).put(this.slot(id));
  }
  slotOf(v) { return this.heaps.some((p) => p.includes(v.b.id)) ? this.slot(v.b.id) : null; }

  /** The boxes whose shadows the desk draws: the book in the middle, those in the air, each pile. */
  shadows() {
    let n = 0;
    const A = this.boxes, B = this.turns, f = this.fly, K = this.room.u.sure.value.fill(1);
    if (f) for (const v of [f.v, f.old]) { if (!v) continue; if (v.sheets) { cover(v.at, v.w, v.tall, A[n], B[n]); K[n] = Math.min(1, v.up / 0.06); } else v.shadow(A[n], B[n]); n++; }
    else if (this.hero) { const s = this.size(this.hero); cover(this.place(this.hero), s.w, (s.thick + 0.0112 + TOP) * s.k, A[n], B[n]);
      const { high = 0 } = this.room, c = this.book.lifted; // taken up, and with its cover over, it shades more of the desk
      B[n].z += high; B[n].w += high; A[n].x += 0.42 * (this.room.fore || 0); A[n].y -= 0.40 * (this.room.fore || 0);
      const over = Math.max(0, -Math.cos(Math.PI * c)) * s.w * s.k / 2; // the cover on the other side of the joint
      A[n].x -= B[n].x * over; A[n].y -= B[n].y * over; A[n].z += over;
      if (this.hero.kind === 'paper') K[n] = Math.min(1, high / 0.06);
      n++;
    }
    for (const p of this.piles) {
      let top = 0, low = null;
      for (const id of p) { const v = this.all.get(id); if (!v || (f && (f.v === v || f.old === v))) continue; low ||= v; top = Math.max(top, v.at.p.z - DESK + v.tall); }
      if (!low || n >= A.length) continue;
      low.shadow(A[n], B[n]); B[n].z = 0; B[n].w = top; n++;
    }
    for (; n < A.length; n++) A[n].z = 0;
  }
  order() { return this.piles.map((p) => [...p]); }
}
