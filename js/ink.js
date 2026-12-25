// Handwriting. The pen writes and only writes; fingers turn pages.
//
// The stroke under the pen is drawn straight onto a canvas over the page, from every sample the pen reports, with a
// short guess ahead of it. When the pen lifts, the stroke goes into the page's own ink picture and is part of the page.
// Strokes are kept as points on the page (one unit is the height of the whole page), so they stay sharp at any size.
import * as THREE from '../vendor/three.module.js';
import { Keep } from './keep.js';

export const PENS = [
  { id: 'black', name: '黑笔', color: '#1b1c22', size: 1 },
  { id: 'blue', name: '蓝笔', color: '#1c3f9e', size: 1 },
  { id: 'red', name: '红笔', color: '#b3261e', size: 1 },
  { id: 'mark', name: '荧光笔', color: '#ffe066', size: 1, wide: true },
];
const SIZES = [0.0014, 0.0021, 0.0033];
const MARKS = [0.012, 0.018, 0.026];

// ---------------------------------------------------------------- the feel of the pen
/** Pressure → how wide the line is, from a hair to about twice the nib. */
const press = (p) => 0.34 + 1.28 * Math.pow(Math.min(1, Math.max(0, p)), 0.78);

class Nib {
  constructor(pen, k) {
    this.pen = pen;
    this.k = k; // screen pixels for one unit of the page
    this.base = (pen.wide ? MARKS : SIZES)[pen.size] * k;
    this.at = null;
  }
  /** One sample → { x, y, w } in screen pixels, steadied a little: more when the pen is slow, hardly when it is quick. */
  take(x, y, p, tilt, t) {
    const a = this.at;
    let w = this.pen.wide ? this.base : this.base * press(p) * (1 + 0.5 * Math.max(0, tilt - 0.55));
    if (!a) return (this.at = { x, y, w: this.pen.wide ? w : w * 0.75, t, v: 0 });
    const dt = Math.max(1, t - a.t), d = Math.hypot(x - a.x, y - a.y), v = d / dt;
    const speed = a.v + (v - a.v) * 0.3;
    const keep = Math.min(1, 0.5 + speed * 0.55);
    // a quick line runs a little thinner, as ink does
    if (!this.pen.wide) w *= 1 - 0.2 * Math.min(1, speed / 5);
    const soft = 1 - Math.exp(-dt / 11);
    return (this.at = { x: a.x + (x - a.x) * keep, y: a.y + (y - a.y) * keep, w: a.w + (w - a.w) * soft, t, v: speed });
  }
}

/** A smooth ribbon through points [x, y, w, …], from point i0 on: a run of overlapping discs and the quads between them. */
function ribbon(g, P, i0, i1) {
  const n = P.length / 3;
  g.beginPath();
  const disc = (x, y, w) => { g.moveTo(x + w / 2, y); g.arc(x, y, w / 2, 0, 6.2832); };
  if (n === 1) disc(P[0], P[1], P[2]);
  let px, py, pw;
  for (let i = Math.max(1, i0); i <= Math.min(n - 1, i1); i++) {
    // from the middle of the last piece to the middle of this one, bent towards the point between
    const a = (i - 1) * 3, b = i * 3, z = Math.max(0, i - 2) * 3;
    const x0 = i === 1 ? P[a] : (P[z] + P[a]) / 2, y0 = i === 1 ? P[a + 1] : (P[z + 1] + P[a + 1]) / 2, w0 = i === 1 ? P[a + 2] : (P[z + 2] + P[a + 2]) / 2;
    const end = i === n - 1 && i1 >= n - 1;
    const x2 = end ? P[b] : (P[a] + P[b]) / 2, y2 = end ? P[b + 1] : (P[a + 1] + P[b + 1]) / 2, w2 = end ? P[b + 2] : (P[a + 2] + P[b + 2]) / 2;
    const len = Math.hypot(P[a] - x0, P[a + 1] - y0) + Math.hypot(x2 - P[a], y2 - P[a + 1]);
    const steps = Math.max(1, Math.min(24, Math.ceil(len / 2.5)));
    px = x0; py = y0; pw = w0;
    disc(px, py, pw);
    for (let s = 1; s <= steps; s++) {
      const t = s / steps, q = 1 - t;
      const x = q * q * x0 + 2 * q * t * P[a] + t * t * x2, y = q * q * y0 + 2 * q * t * P[a + 1] + t * t * y2, w = w0 + (w2 - w0) * t;
      const dx = x - px, dy = y - py, l = Math.hypot(dx, dy);
      if (l > 1e-3) {
        const nx = -dy / l / 2, ny = dx / l / 2;
        // wound the same way as the discs, so that overlaps fill
        g.moveTo(px - nx * pw, py - ny * pw);
        g.lineTo(x - nx * w, y - ny * w);
        g.lineTo(x + nx * w, y + ny * w);
        g.lineTo(px + nx * pw, py + ny * pw);
        g.closePath();
      }
      disc(x, y, w);
      px = x; py = y; pw = w;
    }
  }
  g.fill();
}

// ---------------------------------------------------------------- the ink of the book
export class Ink {
  /** where(x, y, page): a point of the screen in CSS pixels → { page, X, Y, k } on the page, or null; with a page, on that page or just beside it. changed(): draw again. */
  constructor(renderer, pages, { where, changed, told }) {
    Object.assign(this, { renderer, pages, where, changed, told });
    this.gl = renderer.getContext();
    this.strokes = new Map(); // page → [{ pen, color, wide, p: Float32Array of X, Y, W }]
    this.pictures = new Map(); // page → { canvas, g, texture, name, w, h, crop }
    this.pen = 0;
    this.eraser = false;
    this.past = [];
    this.white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    this.white.needsUpdate = true;
    // ordinary canvases: a low latency one over the whole screen can lose its clearness on a tablet, and then all is black
    this.live = document.getElementById('live').getContext('2d');
    this.tail = document.getElementById('tail').getContext('2d');
    this.over(false);
    this.ring = document.getElementById('ring');
    this.now = null;
    this.barrel = 0; // when the side button was last seen held while the pen hovered
    this.seen = 0; // when the pen was last near the screen
    this.dirty = new Set();
  }

  async load(book, kept) {
    if (this.kept) { await this.flush(); this.kept.close().catch((e) => console.warn(e)); }
    for (const p of [...this.pictures.keys()]) this.drop(p);
    this.strokes = new Map();
    this.past = [];
    const mine = this.kept = new Keep(book, {
      told: kept,
      got: (page, strokes) => {
        this.strokes.set(page, strokes);
        if (this.pictures.has(page)) this.repaint(page);
        this.changed();
      },
    });
    const strokes = await mine.load();
    if (this.kept === mine) this.strokes = strokes;
  }

  size(w, h) {
    for (const g of [this.live, this.tail]) if (g.canvas.width !== w || g.canvas.height !== h) { g.canvas.width = w; g.canvas.height = h; }
  }

  /** The canvases over the page are there only while something is written on them. */
  over(on) { for (const g of [this.live, this.tail]) g.canvas.style.visibility = on ? 'visible' : 'hidden'; }

  // ------------------------------------------------------------ the pen
  /** The pen above the screen. Android tells of the side button only here, as a pressed button without any pressure. */
  hover(e) {
    this.seen = e.timeStamp;
    if (e.buttons) this.barrel = e.timeStamp;
    else if (e.type === 'pointermove') this.barrel = 0;
    this.show(e, !!e.buttons);
    const at = this.where(e.clientX, e.clientY); // the page under it is made ready to be written on
    if (at && !this.pictures.has(at.page) && this.pages.size) { this.repaint(at.page); this.changed(); }
  }
  rubbing(e) {
    return this.eraser || e.button === 5 || (e.buttons & 34) !== 0 || (this.barrel > 0 && e.timeStamp - this.barrel < 450);
  }
  show(e, on) {
    this.ring.style.opacity = on ? 1 : 0;
    if (on) this.ring.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
  }

  down(e, dpr) {
    const at = this.where(e.clientX, e.clientY);
    this.seen = e.timeStamp;
    if (!at) return false;
    this.dpr = dpr;
    if (this.rubbing(e)) {
      this.now = { rub: true, id: e.pointerId, was: new Map(), x: e.clientX, y: e.clientY };
      this.show(e, true);
      this.rub(e.clientX, e.clientY);
      return true;
    }
    const pen = PENS[this.pen];
    this.now = { id: e.pointerId, pen, page: at.page, at, nib: new Nib(pen, at.k * dpr), P: [], drawn: 0 };
    for (const c of [this.live, this.tail]) {
      c.fillStyle = pen.color;
      c.canvas.style.mixBlendMode = pen.wide ? 'multiply' : '';
    }
    this.over(true);
    this.sample(e);
    this.trace();
    return true;
  }

  sample(e) {
    const n = this.now, tilt = Math.min(1, Math.hypot(e.tiltX || 0, e.tiltY || 0) / 70);
    const q = n.nib.take(e.clientX * this.dpr, e.clientY * this.dpr, e.pressure || 0.5, tilt, e.timeStamp);
    const P = n.P, l = P.length;
    if (l && Math.hypot(q.x - P[l - 3], q.y - P[l - 2]) < 0.6) { P[l - 1] = Math.max(P[l - 1], q.w); return; }
    P.push(q.x, q.y, q.w);
  }

  move(e) {
    const n = this.now;
    if (!n || n.id !== e.pointerId) return;
    this.seen = e.timeStamp;
    const all = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    if (n.rub) {
      for (const c of all.length ? all : [e]) this.rub(c.clientX, c.clientY);
      this.show(e, true);
      return;
    }
    for (const c of all.length ? all : [e]) this.sample(c);
    this.trace(e);
  }

  /** Draw what is new, and a guess of where the pen will be when this reaches the eye. */
  trace(e) {
    const n = this.now, count = n.P.length / 3;
    if (count - 1 > n.drawn) {
      ribbon(this.live, n.P, n.drawn, count - 2);
      n.drawn = Math.max(1, count - 1);
    }
    const g = this.tail;
    if (n.box) g.clearRect(...n.box);
    const Q = n.P.slice(-9);
    const x = Q[Q.length - 3], y = Q[Q.length - 2], w = Q[Q.length - 1];
    let ahead = e && e.getPredictedEvents ? e.getPredictedEvents() : [];
    for (const p of ahead.slice(0, 2)) {
      const px = p.clientX * this.dpr, py = p.clientY * this.dpr;
      if (Math.hypot(px - x, py - y) < 40 * this.dpr) Q.push(px, py, w * 0.92);
    }
    ribbon(g, Q, 1, 99);
    let x0 = 1e9, y0 = 1e9, x1 = 0, y1 = 0;
    for (let i = 0; i < Q.length; i += 3) { x0 = Math.min(x0, Q[i]); x1 = Math.max(x1, Q[i]); y0 = Math.min(y0, Q[i + 1]); y1 = Math.max(y1, Q[i + 1]); }
    const m = 4 + 2 * w;
    n.box = [Math.floor(x0 - m), Math.floor(y0 - m), Math.ceil(x1 - x0 + 2 * m), Math.ceil(y1 - y0 + 2 * m)];
  }

  up(e, off) {
    const n = this.now;
    if (!n || n.id !== e.pointerId) return;
    this.now = null;
    this.seen = e.timeStamp;
    if (n.rub) {
      this.show(e, false);
      if (n.was.size) this.keep(n.was);
      return;
    }
    if (n.box) this.tail.clearRect(...n.box);
    if (off && n.P.length < 12) return this.wipe();
    // onto the page, point by point, as the page curves away under the pen
    const p = new Float32Array(n.P.length);
    for (let i = 0; i < p.length; i += 3) {
      const a = this.where(n.P[i] / this.dpr, n.P[i + 1] / this.dpr, n.page);
      p[i] = a.X; p[i + 1] = a.Y; p[i + 2] = n.P[i + 2] / (a.k * this.dpr);
    }
    const s = { color: n.pen.color, wide: !!n.pen.wide, p };
    const list = this.strokes.get(n.page) || [];
    this.keep(new Map([[n.page, list]]));
    this.strokes.set(n.page, [...list, s]);
    this.paint(n.page, s);
    this.save(n.page);
    this.changed();
    // the page shows it from the next frame on; then the canvas over it can be cleared
    requestAnimationFrame(() => requestAnimationFrame(() => { if (!this.now) this.wipe(); else this.stale = true; }));
  }
  wipe() {
    this.live.clearRect(0, 0, this.live.canvas.width, this.live.canvas.height);
    this.tail.clearRect(0, 0, this.tail.canvas.width, this.tail.canvas.height);
    this.over(!!this.now && !this.now.rub);
  }

  /** Take away every stroke the eraser touches on its way here. */
  rub(x, y) {
    const n = this.now, steps = Math.max(1, Math.ceil(Math.hypot(x - n.x, y - n.y) / 5));
    for (let i = 1; i <= steps; i++) {
      const at = this.where(n.x + ((x - n.x) * i) / steps, n.y + ((y - n.y) * i) / steps);
      if (!at) continue;
      const list = this.strokes.get(at.page);
      if (!list || !list.length) continue;
      const r = 7 / at.k;
      const left = list.filter((s) => !touches(s, at.X, at.Y, r));
      if (left.length === list.length) continue;
      if (!n.was.has(at.page)) n.was.set(at.page, list);
      this.strokes.set(at.page, left);
      this.bare(at.page, list.filter((s) => !left.includes(s)));
      this.save(at.page);
    }
    n.x = x; n.y = y;
  }

  /** Where strokes have gone, the page is drawn again: only there, and once for each picture on the screen. */
  bare(page, gone) {
    const b = (this.gaps ||= new Map()).get(page) || [1e9, 1e9, -1e9, -1e9];
    for (const s of gone) { const [x0, y0, x1, y1] = bounds(s); b[0] = Math.min(b[0], x0); b[1] = Math.min(b[1], y0); b[2] = Math.max(b[2], x1); b[3] = Math.max(b[3], y1); }
    if (!this.gaps.size) requestAnimationFrame(() => {
      const all = this.gaps; this.gaps = new Map();
      for (const [page, box] of all) this.repaint(page, box);
      this.changed();
    });
    this.gaps.set(page, b);
  }

  // ------------------------------------------------------------ undo
  keep(was) {
    this.past.push(was);
    if (this.past.length > 60) this.past.shift();
    this.told();
  }
  undo() {
    const was = this.past.pop();
    if (!was) return;
    for (const [page, list] of was) { this.strokes.set(page, list); this.repaint(page); this.save(page); }
    this.told();
    this.changed();
  }

  save(page) {
    this.dirty.add(page);
    clearTimeout(this.saveT);
    this.saveT = setTimeout(() => this.flush(), 250);
  }
  async flush() {
    clearTimeout(this.saveT);
    const kept = this.kept, strokes = this.strokes;
    const pages = [...this.dirty];
    this.dirty.clear();
    for (const p of pages) await kept.save(p, strokes.get(p) || []);
  }

  // ------------------------------------------------------------ pictures of the ink, one for each page that has any
  get(page) {
    const list = this.strokes.get(page), s = this.pages.size;
    if (!page || !s || (!this.pictures.has(page) && !(list && list.length))) return this.white;
    let q = this.pictures.get(page);
    if (!q || q.key !== this.key(s, page)) { this.repaint(page); q = this.pictures.get(page); }
    return q.texture;
  }
  key(s, page) { return `${s.w}x${s.h}:${s.cut(page)}`; }

  sheet(page) {
    const s = this.pages.size, key = this.key(s, page), gl = this.gl;
    let q = this.pictures.get(page);
    if (q && q.key === key) return q;
    if (q) this.drop(page);
    const canvas = new OffscreenCanvas(s.w, s.h), g = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
    g.fillStyle = '#fff'; g.fillRect(0, 0, s.w, s.h);
    const name = gl.createTexture(), st = this.renderer.state;
    st.activeTexture(gl.TEXTURE0); st.bindTexture(gl.TEXTURE_2D, name);
    gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(s.w, s.h))) + 1, gl.SRGB8_ALPHA8, s.w, s.h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    q = { key, canvas, g, name, texture: new THREE.ExternalTexture(name), w: s.w, h: s.h, crop: s.cut(page), fresh: true };
    this.pictures.set(page, q);
    return q;
  }
  drop(page) {
    const q = this.pictures.get(page);
    if (!q) return;
    this.renderer.state.unbindTexture();
    this.gl.deleteTexture(q.name);
    this.pictures.delete(page);
  }
  /** Let go of pictures of pages far away. */
  near(pages) {
    for (const p of this.pictures.keys()) if (!pages.includes(p)) this.drop(p);
  }

  paint(page, s) {
    const had = this.pictures.has(page), q = this.sheet(page);
    if (!had || q.fresh) return this.repaint(page);
    this.send(q, this.draw(q, s));
  }
  /** box: only this part of the page, in its own measure. */
  repaint(page, box) {
    const q = this.sheet(page), g = q.g, A = this.pages.aspect, [l, t, r, b] = q.crop, kx = q.w / ((r - l) * A), ky = q.h / (b - t);
    let part = [0, 0, q.w, q.h];
    if (box && !q.fresh) {
      const x = Math.max(0, Math.floor((box[0] - l * A) * kx) - 3), y = Math.max(0, Math.floor((box[1] - t) * ky) - 3);
      part = [x, y, Math.min(q.w, Math.ceil((box[2] - l * A) * kx) + 3) - x, Math.min(q.h, Math.ceil((box[3] - t) * ky) + 3) - y];
      if (part[2] <= 0 || part[3] <= 0) return;
    } else box = null;
    q.fresh = false;
    g.save();
    g.beginPath(); g.rect(...part); g.clip();
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#fff';
    g.fillRect(...part);
    for (const s of this.strokes.get(page) || []) {
      if (box) { const [x0, y0, x1, y1] = bounds(s); if (x1 < box[0] - 0.004 || x0 > box[2] + 0.004 || y1 < box[1] - 0.004 || y0 > box[3] + 0.004) continue; }
      this.draw(q, s);
    }
    g.restore();
    this.send(q, part);
  }
  draw(q, s) {
    const A = this.pages.aspect, [l, t, r, b] = q.crop, kx = q.w / ((r - l) * A), ky = q.h / (b - t);
    const P = new Float32Array(s.p.length);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, m = 0;
    for (let i = 0; i < P.length; i += 3) {
      P[i] = (s.p[i] - l * A) * kx; P[i + 1] = (s.p[i + 1] - t) * ky; P[i + 2] = s.p[i + 2] * ky;
      x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); y0 = Math.min(y0, P[i + 1]); y1 = Math.max(y1, P[i + 1]); m = Math.max(m, P[i + 2]);
    }
    q.g.globalCompositeOperation = 'multiply';
    q.g.fillStyle = s.color;
    ribbon(q.g, P, 1, 1e9);
    m = m / 2 + 3;
    const X = Math.max(0, Math.floor(x0 - m)), Y = Math.max(0, Math.floor(y0 - m));
    return [X, Y, Math.min(q.w, Math.ceil(x1 + m)) - X, Math.min(q.h, Math.ceil(y1 + m)) - Y];
  }
  send(q, [x, y, w, h]) {
    if (w <= 0 || h <= 0) return;
    const gl = this.gl, st = this.renderer.state, d = q.g.getImageData(x, y, w, h).data;
    st.activeTexture(gl.TEXTURE0); st.bindTexture(gl.TEXTURE_2D, q.name);
    st.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); st.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); st.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(d.buffer));
    gl.generateMipmap(gl.TEXTURE_2D);
  }
}

/** The room a stroke takes on the page. */
const rooms = new WeakMap();
function bounds(s) {
  let b = rooms.get(s);
  if (b) return b;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (let i = 0; i < s.p.length; i += 3) { const x = s.p[i], y = s.p[i + 1], w = s.p[i + 2] / 2; x0 = Math.min(x0, x - w); x1 = Math.max(x1, x + w); y0 = Math.min(y0, y - w); y1 = Math.max(y1, y + w); }
  rooms.set(s, b = [x0, y0, x1, y1]);
  return b;
}
function touches(s, x, y, r) {
  const p = s.p, [x0, y0, x1, y1] = bounds(s);
  if (x < x0 - r || x > x1 + r || y < y0 - r || y > y1 + r) return false;
  if (p.length === 3) return Math.hypot(p[0] - x, p[1] - y) < r + p[2] / 2;
  for (let i = 3; i < p.length; i += 3) {
    const ax = p[i - 3], ay = p[i - 2], bx = p[i] - ax, by = p[i + 1] - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * bx + (y - ay) * by) / (bx * bx + by * by || 1)));
    if (Math.hypot(ax + bx * t - x, ay + by * t - y) < r + p[i + 2] / 2) return true;
  }
  return false;
}
