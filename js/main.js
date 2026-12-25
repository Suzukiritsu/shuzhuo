import * as THREE from '../vendor/three.module.js';
import { Book, THICK, light } from './book.js';
import { Pages } from './pages.js';
import { ROWS, surface } from './paper.js';
import { KINDS, DIALS, swatch, like } from './sheet.js';
import { high, face as firstPage } from './ream.js';
import { desk, round } from './case.js';
import { COVERS } from './looks.js';
import { CLOTHS, DRAWINGS, face } from './binder.js';
import { Library } from './library.js';
import { Piles, DESK } from './pile.js';
import { Room, ROOMS } from './room.js';
import { trouble, fact } from './trouble.js';
import { plan, part, breath } from './load.js';
import { Sound } from './sound.js';
import { Ink, PENS } from './ink.js';
import { glass } from './glass.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const ease = (t) => (t = clamp(t, 0, 1)) * t * t * (t * (6 * t - 15) + 10);
const FEW = 20; // pages, up to which a file is first taken for papers and not for a book
const FOV = 26, TILT = 0.40; // how the reader looks at the open book: sitting before it, a little from below
const INNER = 0.086, OUTER = 0.034; // paper left beside the text, at the spine and at the fore-edge, for a page 1 high
const KEEP = 'reading-room.v1';
const saved = (() => { try { return JSON.parse(localStorage.getItem(KEEP)) || {}; } catch { return {}; } })();

const canvas = $('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: false });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // every shader here writes screen colours itself
renderer.setClearColor(0x0a0908, 1);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 60);
const pages = new Pages(renderer, () => wake());
const book = new Book(renderer, pages, () => wake());
scene.add(book.group);
const room = new Room(scene, renderer, book);
const sound = new Sound();

const view = { zoom: 1, x: 0, y: 0 };
const state = {
  open: 0, // 0 the desk … 1 reading
  whole: saved.whole !== false, // on a tablet a book is opened over the whole screen, unless that was last left by the button
  near: 0, nearTo: 0, // 1 before the piles
  x: 1.36, xv: 0, // where along them
  busy: false, // a book is on its way
  wish: false, // to be opened as soon as it can be
  going: 0, // −1 closing, 1 opening
  trim: saved.trim !== false,
  loaded: false,
  built: false, // everything is on the graphics chip, and may be drawn
  look: 0, lookTo: 0,
  shrink: 1, // drawn size while pages move, lowered only if the tablet cannot keep up
};
/** A point of the screen → the page under it, in the page's own measure (one unit: the height of the whole page). */
function where(x, y, on = 0) {
  if (state.open !== 1 || (!on && book.air.length)) return null;
  const [px, py, far] = onto(x, y, on), left = on ? on === book.leftPage(book.cut) : px < 0, A = pages.aspect;
  if (book.flat) {
    const [s, h] = book.under(px, py), page = book.cut + 1;
    if (!on && (s < 0 || s > book.width || Math.abs(h) > 0.5)) return null;
    return { page, X: (s / book.width) * A, Y: 0.5 - h, k: innerHeight / (2 * Math.tan((FOV * Math.PI) / 360) * far) };
  }
  const page = left ? book.leftPage(book.cut) : book.rightPage(book.cut), [l, t, r, b] = cut(page), X = book.over[left ? 1 : 0][0], n = X.length - 1;
  // how far along the leaf
  const d = left ? -px : px;
  let i = 1;
  while (i < n && X[i] < d) i++;
  const s = (i - 1 + (d - X[i - 1]) / (X[i] - X[i - 1])) / n, u = left ? 1 - s : s, v = 0.5 - py;
  if (!on && (page < 1 || page > pages.count || s < 0 || s > 1 || v < 0 || v > 1)) return null;
  return { page, X: (l + u * (r - l)) * A, Y: t + v * (b - t), k: innerHeight / (2 * Math.tan((FOV * Math.PI) / 360) * far * (b - t)) };
}
const ink = new Ink(renderer, pages, { where, changed: () => wake(), told: () => tell() });
book.ink = ink;
const lay = { w: 1, h: 1, vw: 1, vh: 1, crops: [[0, 0, 1, 1], [0, 0, 1, 1]], single: false, far: 3, cx: 0, cy: 0 };
const cut = (page) => lay.crops[lay.single || page % 2 ? 0 : 1];
const library = new Library(() => arrivals());
let hero = null; // the book in the middle of the desk
const paper = (b) => b?.kind === 'paper';
const thick = (b) => (paper(b) ? high(b.pages || 1) : b.src ? THICK : clamp(0.019 + (b.pages || 200) * 0.00015, 0.023, 0.09));
/** A closed book's measure on the desk; one that is wider than the desk has room for is made smaller. */
function closed(b) {
  if (paper(b)) return { w: b.aspect, thick: thick(b), n: b.pages || 1, k: Math.min(1.04, 0.95 / b.aspect) };
  const w = fit(b).width + 0.045;
  return { w, thick: thick(b), k: Math.min(1, 0.95 / w) };
}
const TURN = 0.105;
function spot(b) {
  const { w, k } = closed(b);
  return { p: new THREE.Vector3(paper(b) ? -0.08 - Math.max(0, w * k - 0.76) : -0.1 - (w * k - 0.86) / 2, -0.12, DESK), yaw: TURN, k };
}
const piles = new Piles(book, room, { size: closed, place: spot, landed: (what, v) => landed(what, v), papers: (b) => ({ data: () => library.data(b), look: (piles.look ||= like(book.sheet, stocks.paper)), blank: pages.blank }) });

// ------------------------------------------------------------------ layout
function layout() {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const vw = Math.round(innerWidth * dpr), vh = Math.round(innerHeight * dpr);
  Object.assign(lay, { vw, vh, dpr });
  sizeCanvas(1);
  ink.size(vw, vh);
  camera.aspect = vw / vh;
  camera.updateProjectionMatrix();
  if (!hero) return;
  piles.resize();
  if (!state.busy) sit();
  wake();
}
/** How much of a book's page is shown on this screen. → crops: of a right page and of a left one; width: of the leaf, 1 high. */
function fit({ aspect: A, box: q, kind }) {
  if (kind === 'paper') return { crops: [[0, 0, 1, 1], [0, 0, 1, 1]], width: A, single: true };
  const { vw, vh } = lay, single = vw < vh * 1.05 || A > 1.1, wide = vw / vh;
  let t = 0, b = 1, W = 1;
  if (state.trim) { t = Math.max(0, q[1] - 0.026); b = Math.min(1, q[3] + 0.030); }
  const share = (v) => (v * (b - t)) / A;
  const inner = share(INNER), lo = state.trim ? q[0] - inner : Math.min(0, q[0] - inner), hi = state.trim ? q[2] + inner : Math.max(1, q[2] + inner);
  if (state.trim) {
    W = q[2] - q[0] + inner + share(OUTER);
    // what the screen has room for, less the fore-edges and the boards
    const slot = single ? wide * 0.95 - 0.055 : (wide * 0.95) / 2 - 0.115, most = Math.max(W, 1 - Math.max(0, lo));
    if (slot > (W * A) / (b - t)) W = Math.min(most, share(slot));
    else { const more = Math.min(1, (W * A) / slot) - (b - t); t -= more / 2; b += more / 2; if (t < 0) { b -= t; t = 0; } if (b > 1) { t = Math.max(0, t - b + 1); b = 1; } }
  } else W = 1 - lo;
  return { crops: [[lo, t, lo + W, b], [hi - W, t, hi, b]], width: (W * A) / (b - t), single };
}
/** How far off, and before which point, the eye must be for the whole open book to be on the screen. */
function stand() {
  const out = book.reach(), up = book.thick * 0.7, wide = book.flat ? [-0.012, book.width + 0.012] : lay.single ? [0.004, book.width + 0.034] : [-out, out], P = [];
  for (const x of wide) for (const y of book.flat ? [-0.508, 0.508] : [-0.518, 0.518]) for (const z of [-book.thick, up * 0.6]) P.push([x, y, z]);
  const c = Math.cos(TILT), s = Math.sin(TILT), k = Math.tan((FOV * Math.PI) / 360), a = lay.vw / lay.vh;
  lay.cx = (wide[0] + wide[1]) / 2; lay.cy = 0;
  let far = 3;
  for (let i = 0; i < 40; i++) {
    let x = 0, y0 = 9, y1 = -9;
    for (const [px, py, pz] of P) {
      const d = far - (pz * c - (py - lay.cy) * s), h = (py - lay.cy) * c + pz * s;
      x = Math.max(x, Math.abs(px - lay.cx) / (d * k * a)); y0 = Math.min(y0, h / (d * k)); y1 = Math.max(y1, h / (d * k));
    }
    lay.cy += ((y0 + y1) / 2) * far * k * 0.8;
    far *= Math.max(x / 0.988, (y1 - y0) / 2 / 0.975);
  }
  lay.far = far;
  // the pages are drawn a little finer than the nearest part of them is seen
  lay.h = Math.min(4096, Math.round((lay.vh / (2 * k * (far - 0.2))) * 1.12)); lay.w = Math.round(lay.h * book.width);
}
/** The book in the middle takes its measure. */
function sit() {
  Object.assign(lay, fit(hero));
  const { single } = lay, at = spot(hero);
  book.thick = thick(hero);
  room.set(at.yaw, [at.p.x, at.p.y], at.k, book.thick + (paper(hero) ? 0.0006 : 0.0112));
  book.n = paper(hero) ? hero.pages || 1 : 0;
  if (state.open === 0) book.mark = paper(hero) ? book.mark ?? 0 : null;
  book.shape(lay.width, single, paper(hero));
  stand();
  const s = Math.max(1, book.width); // the lamp stands off a wide page
  light.lamp.value.set(s > 1 ? -0.6 : -1.35, room.light?.side ?? 0.90, 1.05 * s);
  piles.shadows();
  rest();
  fetchPages();
}

function sizeCanvas(k) {
  const w = Math.round(lay.vw * k), h = Math.round(lay.vh * k);
  if (canvas.width === w && canvas.height === h) return;
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
}

let sharp = 1;
function fetchPages() {
  if (!state.loaded) return;
  const k = view.zoom > 1.12 ? Math.min(view.zoom, 2.4, 4096 / lay.h) : 1;
  sharp = k;
  const all = book.wanted();
  if (state.aim) { const c = clamp(book.cutOf(state.aim), 0, book.maxCut); all.splice(2, 0, ...[book.rightPage(c), book.leftPage(c)].filter((p) => p >= 1 && p <= pages.count && !all.includes(p))); } // where the slider is held
  pages.want(k > 1 ? all.slice(0, lay.single ? 3 : 6) : all.slice(0, 10), { w: Math.round(lay.w * k), h: Math.round(lay.h * k), cut });
  ink.near(all);
  book.dress();
}

// ------------------------------------------------------------------ camera
const from = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
const to = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
const m4 = new THREE.Matrix4(), eye = new THREE.Vector3(), aim = new THREE.Vector3(), up = new THREE.Vector3();
const ray = { o: new THREE.Vector3(), d: new THREE.Vector3() };
/** The line of sight through a point of the screen, for the reading eye. */
function look(x, y) {
  const k = Math.tan((FOV * Math.PI) / 360), h = ((innerHeight / 2 - y) / innerHeight) * 2 * k, w = ((x - innerWidth / 2) / innerHeight) * 2 * k, c = Math.cos(TILT), s = Math.sin(TILT), far = lay.far / view.zoom;
  ray.o.set(lay.cx + view.x, lay.cy + view.y - far * s, far * c);
  ray.d.set(w, s + h * c, h * s - c);
  return ray;
}
/** Where it meets the page. → [x, y, distance]; on: a page that is meant even beside its edge */
function onto(x, y, on = 0) {
  const { o, d } = look(x, y), only = on ? (on === book.leftPage(book.cut) ? -1 : 1) : 0;
  let hi = 0.12, lo = -book.thick - 0.02;
  for (let i = 0; i < 24; i++) {
    const z = (hi + lo) / 2, px = o.x + (d.x * (z - o.z)) / d.z;
    if (z > (book.flat ? book.level(px, o.y + (d.y * (z - o.z)) / d.z) : surface(only * px < 0 ? only * 1e-6 : px))) hi = z; else lo = z;
  }
  const t = (hi - o.z) / d.z;
  return [o.x + d.x * t, o.y + d.y * t, t];
}
function rest() { // keep the page on the screen
  const k = Math.tan((FOV * Math.PI) / 360) * (lay.far / view.zoom), w = lay.single ? (book.reach() + (book.flat ? 0.012 : 0.075)) / 2 : book.reach();
  const mx = Math.max(0, w - (k * lay.vw) / lay.vh), my = Math.max(0, 0.518 - k / Math.cos(TILT));
  view.x = clamp(view.x, -mx, mx);
  view.y = clamp(view.y, -my, my);
}
function place() {
  const e = ease(state.open);
  const n = ease(state.near);
  desk.lean.value = n;
  room.pose(from.p, from.q, state.look, lay.vw / lay.vh, n, state.x, state.high || 0);
  to.p.copy(look(0, 0).o);
  to.q.setFromAxisAngle(up.set(1, 0, 0), TILT);
  // a bow in the path: down over the desk first, then flat above the page
  camera.position.lerpVectors(from.p, to.p, e);
  camera.position.z += Math.sin(Math.PI * e) * 0.35;
  camera.quaternion.slerpQuaternions(from.q, to.q, e);
  const f = mix(room.fov(lay.vw / lay.vh, n), FOV, e);
  if (Math.abs(f - camera.fov) > 1e-4) { camera.fov = f; camera.updateProjectionMatrix(); }
  room.show(e);
}

const settle = () => room.settle().then(wake, (e) => console.error('sit', e));

// ------------------------------------------------------------------ the loop: runs only while something moves
let running = false, last = 0, quiet = 0, drawn = 0;
const pace = { gaps: [], base: 16.7, calm: 0, top: 1, beat: 0, was: 0 };
function wake() {
  quiet = 0;
  if (!running) { running = true; last = 0; requestAnimationFrame(frame); }
}
function frame(now) {
  if (!state.built) { running = false; return; }
  const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 120;
  const first = !last;
  last = now;
  let on = false;
  if (state.going) {
    state.open = clamp(state.open + (state.going * dt) / (state.going > 0 ? 1.75 : 1.35), 0, 1);
    opening();
    on = true;
    if (state.open === 0 || state.open === 1) {
      state.going = 0;
      book.cover(state.open);
      if (book.flat) { if (state.open) book.mark = null; else { book.land(); book.cut = 0; book.settle(); } }
      document.body.dataset.mode = state.open ? 'read' : 'desk';
      fetchPages();
    }
  }
  const was = book.air.length;
  const turning = book.update(dt);
  if (was && book.air.length !== was) { fetchPages(); remember(); sound.land(); }
  if (state.then && !book.air.length && state.open === 1) jump(state.then);
  on = turning || on;
  if (Math.abs(state.lookTo - state.look) > 1e-4) { state.look += (state.lookTo - state.look) * (1 - Math.exp(-dt * 7)); on = true; }
  if (glide(dt)) on = true;
  if (state.open < 1) {
    if (state.near !== state.nearTo) state.near = clamp(state.near + (Math.sign(state.nearTo - state.near) * dt) / 0.95, 0, 1);
    piles.update(dt);
    if (state.near > 0) {
      const [a, b] = piles.ends;
      if (!act) { state.x += state.xv * dt; state.xv *= Math.exp(-dt * 4); const to = clamp(state.x, a, b); state.x += (to - state.x) * (1 - Math.exp(-dt * 9)); }
      state.high = (state.high || 0) + (Math.max(0, piles.height(state.x) - 0.3) - (state.high || 0)) * (1 - Math.exp(-dt * 6));
    }
    room.update(now / 1000, dt);
    on = true;
  }
  else if (room.sitting === 2 && room.sharp < 1) { room.update(now / 1000, dt); on = true; }
  // small sips while pages move, large ones when they lie still
  if (pages.send(on ? 2 : 10)) on = true;
  if (pages.fade(dt)) on = true;
  if (!turning && !act && book.bake.ahead()) on = true;
  book.dress();
  // drawn smaller only while something large moves; at rest, and with nothing but steam moving, always at the screen's own size
  const busy = turning || state.going || state.near !== state.nearTo || !!piles.fly;
  if (busy && !first) measure(dt * 1000);
  // steam and breath alone ask for no more than thirty pictures a second
  const calm = state.open === 0 && !busy && !act && Math.abs(state.lookTo - state.look) < 1e-3 && Math.abs(state.xv) < 1e-3;
  if (!calm || now - drawn > 30) {
    drawn = now;
    sizeCanvas(busy ? state.shrink : 1);
    place();
    renderer.render(scene, camera);
    if (!busy && state.open === 0 && !state.near) { const l = room.shows(camera) ? 'in' : 'out'; if (document.body.dataset.lamp !== l) document.body.dataset.lamp = l; }
  }
  if (on) quiet = 0;
  if (on || ++quiet < 2) requestAnimationFrame(frame);
  else { running = false; report(); }
}

function measure(gap) {
  pace.gaps.push(gap);
  if (gap < pace.base && gap > 3) pace.base += (gap - pace.base) * 0.1;
  if (pace.gaps.length % 24) return;
  const mid = pace.gaps.slice(-24).sort((a, b) => a - b)[12];
  // the screen's own beat is the measure: 120 a second on a fast tablet, 60 on others
  // a screen that has slowed its own beat, as tablets do when no finger is down, is no reason to draw smaller
  if (pace.was && mid <= pace.was * 0.85) pace.was = 0; // it helped
  if (pace.was) {
    if (pace.size - state.shrink < 0.29 && state.shrink > 0.6) { state.shrink = pace.top = Math.max(0.6, state.shrink - 0.15); return; }
    pace.beat = Math.min(mid, pace.was); state.shrink = pace.top = pace.size; pace.calm = pace.was = 0; // it did not
    return;
  }
  if (mid > Math.max(10.5, pace.base * 1.45, pace.beat * 1.15)) {
    if (state.shrink > 0.6) Object.assign(pace, { was: mid, size: state.shrink });
    pace.calm = 0; pace.top = Math.max(0.6, state.shrink - 0.15); state.shrink = pace.top;
  }
  else if (++pace.calm >= 6 && state.shrink < 1) { pace.calm = pace.top === state.shrink ? -30 : 0; state.shrink = Math.min(1, state.shrink + 0.15); } // a hitch is not for ever
}
const chip = () => { const gl = renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : ''; };
function report() {
  if (pace.gaps.length < 10) return;
  const g = pace.gaps.slice(2).sort((a, b) => a - b);
  $('fps').textContent = `翻页 ${Math.round(1000 / g[g.length >> 1])} 帧/秒`;
  fact({ frame: { median: +g[g.length >> 1].toFixed(1), p95: +g[Math.floor(g.length * 0.95)].toFixed(1), worst: Math.round(g[g.length - 1]), shrink: state.shrink }, chip: chip() });
  pace.last = { n: g.length, median: g[g.length >> 1], p95: g[Math.floor(g.length * 0.95)], worst: g[g.length - 1], shrink: state.shrink };
  pace.gaps = [];
}

// ------------------------------------------------------------------ opening and closing the book
let flown = 0;
const fold = (o) => ease(clamp((o - 0.03) / 0.5, 0, 1)); // how far the cover is over
function opening() {
  const o = state.open;
  if (book.flat) { // the sheets that were read before go over again, a few at a time
    const far = book.mark || 0, k = Math.min(3, far), when = state.going > 0 ? [0.56, 0.64, 0.72] : [0.98, 0.90, 0.82];
    if (flown < k && (state.going > 0 ? o > when[flown] : o < when[flown])) {
      flown++;
      const t = state.going > 0 ? book.take(1, 2.4, Math.round((far * flown) / k)) : book.take(-1, 2.4, Math.round((far * (k - flown)) / k));
      if (t) { book.send(t, state.going > 0 ? 1 : 0, 0); sound.turn(0.6); fetchPages(); }
    }
  } else if (state.going > 0) {
    for (const [i, at] of [[0, 0.42], [1, 0.49], [2, 0.57]]) if (o > at && flown === i) { flown++; book.flourish(1, i === 0, i === 2); sound.turn(0.5); }
  } else for (const [i, at] of [[0, 0.96], [1, 0.87]]) if (o < at && flown === i) { flown++; book.flourish(-1, i === 0, i === 1); }
  book.cover(fold(o));
  room.raise(0.36 * ease(clamp((o - 0.02) / 0.32, 0, 1)) * (1 - ease(clamp((o - 0.58) / 0.42, 0, 1))), ease(clamp((o - 0.12) / 0.62, 0, 1)));
  piles.aside(o);
  piles.shadows();
}
function go(dir) {
  if (!state.loaded || state.busy || state.near || state.going || (dir > 0 ? state.open === 1 : state.open === 0)) return;
  flown = 0;
  state.going = dir;
  if (book.flat && dir < 0) { book.land(); book.mark = book.cut; book.settle(); }
  Object.assign(view, { zoom: 1, x: 0, y: 0 });
  bar(false);
  document.body.dataset.mode = 'moving';
  wake();
}

// ------------------------------------------------------------------ turning
function turn(dir) {
  const back = book.caught(dir), t = back || book.take(dir);
  if (!t) return;
  book.send(t, dir > 0 ? 1 : 0, back ? t.speed : 0);
  sound.turn(1);
  fetchPages();
  wake();
}
/** To a page far away: all the leaves between go over in one bundle, and the last few run after it. */
function jump(page) {
  const c = clamp(book.cutOf(page), 0, book.maxCut), h = book.heading, n = Math.abs(c - h), dir = Math.sign(c - h);
  state.aim = state.then = 0;
  if (book.air.length) { state.then = page; return; } // once these have landed
  if (!n) return;
  const loose = n > 4 ? 2 : n - 1;
  for (let i = 0; i <= loose; i++) {
    const t = book.take(dir, 2.2 + 0.8 * i, i ? null : c - dir * loose);
    if (!t) break;
    book.send(t, dir > 0 ? 1 : 0, 0);
    if (i) { t.wait = (n > 4 ? 0.10 : 0) + 0.085 * i; setTimeout(() => sound.turn(0.45), t.wait * 1000); }
  }
  sound.turn(1);
  fetchPages();
  wake();
}

// ------------------------------------------------------------------ fingers
const fingers = new Map();
let act = null; // what the fingers are doing
let held = 0;
const world = (x, y) => { // a point of the screen → the page it lies over
  const { o, d } = look(x, y), t = -o.z / d.z;
  return [o.x + d.x * t, o.y + d.y * t];
};
canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  if (e.pointerType === 'pen' && state.open === 1) {
    // a hand that came down with the pen is not turning a page
    if (act && act.kind === 'turn') { act.t.ease = 0.6; book.send(act.t, act.dir > 0 ? 0 : 1, 0); }
    act = null;
    fingers.clear();
    slide.vx = slide.vy = 0;
    bar(false);
    ink.down(e, lay.dpr);
    return;
  }
  if (e.pointerType === 'touch' && state.open === 1 && (ink.now || e.timeStamp - ink.seen < 350 || Math.max(e.width, e.height) > 70)) return;
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: e.timeStamp });
  slide.vx = slide.vy = 0;
  if (state.open !== 1) {
    act = { kind: state.nearTo ? 'along' : 'look', from: state.nearTo ? state.x : state.lookTo };
    if (!state.nearTo && hero && !hero.src && room.hit(e.clientX / innerWidth, e.clientY / innerHeight, camera)) held = setTimeout(() => { held = 0; if (act?.kind === 'look') { act = null; fingers.clear(); card(true); } }, 480); // pressed long, a brought book is given its binding
    if (state.nearTo && !state.busy) { piles.touch(piles.at(e.clientX / innerWidth, e.clientY / innerHeight, camera)); wake(); }
    return;
  }
  if (fingers.size === 1) act = { kind: 'maybe', id: e.pointerId };
  else if (fingers.size === 2) {
    if (act && act.kind === 'turn') letGo(act, 0);
    const [a, b] = [...fingers.values()];
    act = { kind: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), zoom: view.zoom, at: world((a.x + b.x) / 2, (a.y + b.y) / 2) };
  }
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'pen' && state.open === 1) return ink.now ? ink.move(e) : ink.hover(e);
  const f = fingers.get(e.pointerId);
  if (!f) return;
  const px = f.x, py = f.y;
  const dt = Math.max(1, e.timeStamp - (f.t2 || f.t));
  Object.assign(f, { x: e.clientX, y: e.clientY, t2: e.timeStamp });
  if (held && Math.hypot(f.x - f.x0, f.y - f.y0) > 9) { clearTimeout(held); held = 0; }
  f.vx = mix(f.vx || 0, (f.x - px) / dt, Math.min(1, dt / 30));
  f.vy = mix(f.vy || 0, (f.y - py) / dt, Math.min(1, dt / 30));
  if (!act) return;
  if (act.kind === 'look') { state.lookTo = clamp(act.from - (f.x - f.x0) / innerWidth, -0.5, 0.5); return wake(); }
  if (act.kind === 'along') {
    const k = (2 * 1.95 * Math.tan((camera.fov * Math.PI) / 360) * camera.aspect) / innerWidth, [a, b] = piles.ends;
    if (Math.hypot(f.x - f.x0, f.y - f.y0) > 9) piles.touch(null);
    let x = act.from - (f.x - f.x0) * k; const to = clamp(x, a, b);
    state.x = to + (x - to) * 0.3; state.xv = -(f.vx || 0) * 1000 * k; // it gives a little past the last pile
    return wake();
  }
  if (act.kind === 'maybe' && Math.hypot(f.x - f.x0, f.y - f.y0) > 7) {
    const [w0] = world(f.x0, f.y0);
    if (view.zoom > 1.02) act = { kind: 'pan', x: view.x, y: view.y };
    else if (Math.abs(f.x - f.x0) > Math.abs(f.y - f.y0) * 0.8) start(f, f.x < f.x0 ? 1 : -1, w0);
    else act = { kind: 'none' };
  }
  if (act.kind === 'turn') pull(f);
  else if (act.kind === 'pan') {
    const k = pixel();
    view.x = act.x - (f.x - f.x0) * k;
    view.y = act.y + (f.y - f.y0) * k;
    rest();
  } else if (act.kind === 'pinch' && fingers.size === 2) {
    const [a, b] = [...fingers.values()], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    view.zoom = clamp((act.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / act.d, 1, 4);
    const [x, y] = world(mx, my);
    view.x += act.at[0] - x;
    view.y += act.at[1] - y;
    rest();
  }
  wake();
});
function start(f, dir, w0) {
  const row = clamp((0.5 - world(f.x0, f.y0)[1]) * (ROWS - 1), 0.15, ROWS - 1.15);
  // a leaf still in the air near the finger is caught again
  const near = book.air.find((t) => Math.abs(t.leaf.x[2][t.leaf.x[2].length - 1] - w0) < 0.22);
  const back = near || book.caught(dir), t = back || book.take(dir, row);
  if (!t) return (act = { kind: 'none' });
  if (back) back.leaf.hand.row = row;
  const s = t.leaf.hand.s, x0 = s * Math.cos(t.leaf.hand.phi);
  // the finger's way across the screen carries the edge from where it is to the far side
  const end = dir > 0 ? (lay.single ? 0.0 : -s) : s;
  const goal = dir > 0 ? (lay.single ? 0.0 : -s) : s;
  act = { kind: 'turn', t, dir, w0, x0, gain: clamp((goal - x0) / (Math.min(-0.12, (end - w0) * dir * -1) * -dir || 1e-3), 0.9, 2.4), s };
  t.hold(t.leaf.hand.phi);
  sound.turn(0.35);
  fetchPages();
}
function pull(f) {
  const a = act, [x] = world(f.x, f.y);
  // the edge is nearer the eye than the page is: put it exactly under the finger
  let goal = a.x0 + (x - a.w0) * a.gain;
  const o = look(f.x, f.y).o, flat = goal;
  for (let i = 0; i < 3; i++) {
    const z = 0.66 * Math.sqrt(Math.max(0, a.s * a.s - goal * goal));
    goal = o.x + (flat - o.x) * ((o.z - z) / o.z);
  }
  a.t.hold(Math.acos(clamp(goal / a.s, -0.9995, 0.9995)));
}
function letGo(a, v) {
  const t = a.t, x = a.s * Math.cos(t.leaf.hand.phi);
  const mid = lay.single ? 0.38 * a.s : 0;
  const far = x + v * 0.16; // where it is headed
  const side = Math.abs(v) > 0.55 ? (v < 0 ? 1 : 0) : far < mid ? 1 : 0;
  const speed = clamp(-v / Math.max(0.3, Math.sin(t.leaf.hand.phi)) / a.s, -14, 14);
  t.ease = 0.6;
  book.send(t, side, mix(t.speed, speed, 0.5));
  fetchPages();
}
const pixel = () => (2 * Math.tan((FOV * Math.PI) / 360) * lay.far) / view.zoom / innerHeight; // of the screen, on the page
const slide = { vx: 0, vy: 0 };
function glide(dt) {
  if (Math.hypot(slide.vx, slide.vy) < 0.01) return false;
  view.x += slide.vx * dt; view.y += slide.vy * dt;
  slide.vx *= Math.exp(-dt * 5); slide.vy *= Math.exp(-dt * 5);
  rest();
  return true;
}
/** Is this the bare desk around the open book? */
function beside(x, y) {
  const { o, d } = look(x, y), t = (-book.thick - o.z) / d.z, px = o.x + d.x * t, py = o.y + d.y * t, w = book.width + 0.085;
  if (book.flat) return Math.abs(py) > 0.54 || px > book.width + 0.10 || (px < -0.03 && (!book.cut || px < -book.width - 0.2 || py < 0.09 * px - 0.52));
  return Math.abs(px) > w || Math.abs(py) > 0.56;
}
/** The part of the reader's page that was touched: −1 back, 1 on, 0 the middle. */
function part_(x, y) {
  if (!book.flat) return x / innerWidth < 0.28 ? -1 : x / innerWidth > 0.72 ? 1 : 0;
  const s = onto(x, y)[0] / book.width;
  return s < 0.26 ? -1 : s > 0.74 ? 1 : 0;
}
let tapped = null, tapT = 0;
function lift(e, off) {
  if (e.pointerType === 'pen' && state.open === 1) return ink.up(e, off);
  clearTimeout(held); held = 0;
  const f = fingers.get(e.pointerId);
  if (!f) return;
  fingers.delete(e.pointerId);
  const a = act;
  if (!a) return;
  if (a.kind === 'pinch') {
    if (fingers.size) { const g = [...fingers.values()][0]; Object.assign(g, { x0: g.x, y0: g.y }); act = view.zoom > 1.02 ? { kind: 'pan', x: view.x, y: view.y } : { kind: 'none' }; }
    else act = null;
    if (view.zoom < 1.06) Object.assign(view, { zoom: 1, x: 0, y: 0 });
    fetchPages();
    return wake();
  }
  act = fingers.size ? a : null;
  const still = e.timeStamp - (f.t2 || f.t) > 90;
  const k = pixel();
  if (a.kind === 'turn') { letGo(a, still ? 0 : (f.vx || 0) * 1000 * k * a.gain); return wake(); }
  if (a.kind === 'pan') { if (!still) { slide.vx = -(f.vx || 0) * 1000 * k; slide.vy = (f.vy || 0) * 1000 * k; } return wake(); }
  if (state.open === 0) {
    const hot = piles.hot, x = f.x / innerWidth, y = f.y / innerHeight;
    piles.touch(null); wake();
    if (still) state.xv = 0;
    if (off || state.busy || Math.hypot(f.x - f.x0, f.y - f.y0) > 9) return;
    if (state.nearTo) return hot ? choose(hot.b) : close(false);
    if (document.body.dataset.card === 'on') return card(false);
    const it = piles.at(x, y, camera);
    if (it?.sheets) { if (state.whole && matchMedia('(pointer: coarse)').matches) fullscreen(true); sound.start(saved.sound !== false); choose(it.b); state.wish = true; return; } // papers are taken up and read
    if (it) return close(true);
    if (room.lamp(x, y, camera)) return lights();
    if (room.hit(x, y, camera)) enter();
    return;
  }
  if (off || Math.hypot(f.x - f.x0, f.y - f.y0) > 9 || e.timeStamp - f.t > 450) return;
  if (state.open !== 1) return;
  if (view.zoom < 1.02 && beside(f.x, f.y)) { bar(false); return go(-1); }
  const side = part_(f.x, f.y);
  if (side && view.zoom < 1.02) { bar(false); return turn(side); }
  // twice in the middle: closer, or back
  if (tapped && e.timeStamp - tapT < 280) {
    clearTimeout(tapped); tapped = null;
    return zoomTo(view.zoom > 1.05 ? 1 : 1.7, f.x, f.y);
  }
  tapT = e.timeStamp;
  tapped = setTimeout(() => { tapped = null; bar(); }, 230);
}
canvas.addEventListener('pointerup', (e) => lift(e, false));
canvas.addEventListener('pointercancel', (e) => lift(e, true));
canvas.addEventListener('pointerleave', (e) => { if (e.pointerType === 'pen') ink.show(e, false); });
canvas.addEventListener('contextmenu', (e) => { if (!ink.now && e.timeStamp - ink.seen < 1500) ink.barrel = e.timeStamp; }); // the side button, pressed
for (const k of ['touchstart', 'touchmove', 'gesturestart', 'contextmenu', 'wheel']) canvas.addEventListener(k, (e) => e.preventDefault(), { passive: false });
canvas.addEventListener('wheel', (e) => {
  if (state.open !== 1) return;
  if (e.ctrlKey) { zoomBy(Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY); clearTimeout(zoomBy.t); zoomBy.t = setTimeout(fetchPages, 160); }
}, { passive: false });
function zoomBy(k, x, y) {
  const at = world(x, y);
  view.zoom = clamp(view.zoom * k, 1, 4);
  const now = world(x, y);
  view.x += at[0] - now[0]; view.y += at[1] - now[1];
  rest(); wake();
}
function zoomTo(z, x, y) {
  const z0 = view.zoom, t0 = performance.now(), at = world(x, y);
  const tick = (now) => {
    const t = ease((now - t0) / 260);
    view.zoom = Math.exp(mix(Math.log(z0), Math.log(z), t));
    const n = world(x, y);
    view.x += at[0] - n[0]; view.y += at[1] - n[1];
    rest(); wake();
    if (t < 1) requestAnimationFrame(tick); else fetchPages();
  };
  requestAnimationFrame(tick);
}
addEventListener('keydown', (e) => {
  if (e.target.matches('input')) return;
  if (e.key === 'Escape' && state.nearTo) return close(false);
  if (state.open === 0 && (e.key === 'Enter' || e.key === ' ')) return enter();
  if (['ArrowRight', 'PageDown', ' '].includes(e.key)) turn(1);
  else if (['ArrowLeft', 'PageUp'].includes(e.key)) turn(-1);
  else if (e.key === 'Escape') go(-1);
});

// ------------------------------------------------------------------ the bar
let barT = 0;
function bar(on = document.body.dataset.bar !== 'on') {
  document.body.dataset.bar = on ? 'on' : 'off';
  if (on) tell(); else { document.body.dataset.panel = 'off'; $('stock').setAttribute('aria-expanded', false); }
  clearTimeout(barT);
  if (on) barT = setTimeout(() => bar(false), 6000);
}
for (const id of ['bar', 'tools', 'panel']) $(id).addEventListener('pointerdown', () => { clearTimeout(barT); barT = setTimeout(() => bar(false), 20000); });
function tell() {
  for (const b of $('tools').querySelectorAll('[data-pen]')) {
    const i = +b.dataset.pen;
    b.setAttribute('aria-pressed', i === ink.pen && !ink.eraser);
    b.querySelector('.line').setAttribute('stroke-width', (PENS[i].wide ? [2.6, 4.2, 6] : [1, 1.9, 3.2])[PENS[i].size]);
  }
  $('rub').setAttribute('aria-pressed', ink.eraser);
  $('lens').style.setProperty('--y', ink.eraser ? PENS.length : ink.pen);
  $('undo').disabled = !ink.past.length;
  $('at').max = pages.count;
  $('at').value = book.page;
  leafed(book.page);
  $('trim').hidden = paper(hero);
  $('trim').setAttribute('aria-pressed', state.trim);
  $('hush').setAttribute('aria-pressed', sound.on);
  for (const k of [$('full'), $('wide')]) { k.setAttribute('aria-pressed', !!document.fullscreenElement); k.hidden = !document.documentElement.requestFullscreen; }
}
/** The number beside the ribbon, and how far the ribbon has come. */
function leafed(n) {
  $('page').innerHTML = `<b>${n}</b> / ${pages.count}`;
  $('at').style.setProperty('--p', `${((n - 1) / Math.max(1, pages.count - 1)) * 100}%`);
}
// ------------------------------------------------------------------ paper
const kinds = $('kinds'), dials = $('dials');
const stocks = { book: saved.paper && !(saved.paper.id === 'old' && saved.paper.age === 0.55) ? saved.paper : KINDS[0], paper: saved.print || KINDS.find((k) => k.id === 'copy') };
function stock(k, moved = true) {
  stocks[paper(hero) ? 'paper' : 'book'] = k;
  if (paper(hero) && piles.look) like(book.sheet, k, piles.look);
  if (book.sheet.set(k) && moved && state.loaded) book.shape();
  for (const b of kinds.children) b.setAttribute('aria-pressed', b.dataset.kind === k.id);
  for (const d of DIALS) { const i = $(`d-${d.id}`); i.value = k[d.id]; i.style.setProperty('--p', `${((k[d.id] - d.min) / (d.max - d.min)) * 100}%`); i.nextElementSibling.textContent = d.show(k[d.id]); }
  wake();
}
for (const k of KINDS) {
  const b = document.createElement('button');
  b.dataset.kind = k.id;
  b.append(k.name);
  b.addEventListener('click', () => { stock(k); remember(); });
  kinds.append(b);
}
async function samples() { for (const k of KINDS) { const c = await swatch(renderer, book.sheet, k); [...kinds.children].find((b) => b.dataset.kind === k.id).prepend(c); await breath(); } }
for (const d of DIALS) {
  const l = document.createElement('label');
  l.innerHTML = `<span>${d.name}</span><input id="d-${d.id}" type="range" min="${d.min}" max="${d.max}" step="${d.step}"><output></output>`;
  dials.append(l);
  const i = l.querySelector('input');
  i.addEventListener('input', () => stock({ ...book.sheet.now, id: 'own', [d.id]: +i.value }, false));
  i.addEventListener('change', () => { if (d.id === 'weight') book.shape(); remember(); wake(); });
}
stock(stocks.book, false);
$('stock').addEventListener('click', () => {
  const on = document.body.dataset.panel !== 'on';
  document.body.dataset.panel = on ? 'on' : 'off';
  $('stock').setAttribute('aria-expanded', on);
});
const tools = $('tools');
glass($('bar'), tools, $('near'), $('light'));
PENS.forEach((p, i) => {
  const b = document.createElement('button');
  b.dataset.pen = i;
  b.setAttribute('aria-label', p.name);
  b.className = 'key';
  b.title = p.name;
  b.style.setProperty('--own', `var(--${['nib', 'blue', 'red', 'mark'][i]})`);
  b.innerHTML = `<svg class="i" viewBox="0 0 24 24"><path class="line own" d="${p.wide ? 'M9.5 19.5H20' : 'M8 20.3H20'}" style="stroke:${i ? 'var(--own)' : 'currentColor'}" ${p.wide ? 'stroke-linecap="butt" ' : ''}/>${p.wide
    ? '<path d="m7.600 13.600 8.800-9a1.600 1.600 0 0 1 2.300 0l.7.7a1.600 1.600 0 0 1 0 2.300l-9 8.800z"/><path d="m7.600 13.600 2.800 2.800-2 2H4.200z" style="fill:var(--own)"/>'
    : '<path d="M8.300 17.200 4.200 18l.8-4.100L15.400 3.500a1.700 1.700 0 0 1 2.400 0l.9.9a1.700 1.700 0 0 1 0 2.400z"/><path d="M8.300 17.200 4.200 18l.8-4.100z" style="fill:var(--own)"/>'}</svg>`;
  b.addEventListener('click', () => {
    if (ink.pen === i && !ink.eraser) p.size = (p.size + 1) % 3; // again: the next width
    ink.pen = i; ink.eraser = false; remember();
  });
  tools.insertBefore(b, $('rub'));
});
$('rub').addEventListener('click', () => { ink.eraser = !ink.eraser; tell(); });
$('undo').addEventListener('click', () => ink.undo());
if (saved.pens) saved.pens.forEach((v, i) => PENS[i] && (PENS[i].size = v));
ink.pen = saved.pen || 0;
function remember() {
  if (state.loaded && hero) library.seen(hero.id, book.page);
  try { localStorage.setItem(KEEP, JSON.stringify({ book: hero?.id, covers: chosen.covers, piles: piles.order(), sheets: piles.sheets, room: chosen.room, trim: state.trim, sound: sound.on, whole: state.whole, paper: stocks.book, print: stocks.paper, pen: ink.pen, pens: PENS.map((p) => p.size) })); } catch {}
  tell();
}
// ------------------------------------------------------------------ on the desk: another binding, another room
const chosen = { covers: saved.covers || {}, room: ROOMS.includes(saved.room) ? saved.room : saved.room === 'black' ? 'night' : 'day' };
canvas.addEventListener('pointermove', (e) => { // a mouse shows what can be touched
  if (e.pointerType !== 'mouse' || e.buttons) return;
  const x = e.clientX / innerWidth, y = e.clientY / innerHeight;
  const hot = state.open === 1 ? view.zoom < 1.02 && beside(e.clientX, e.clientY) : state.open === 0 && !state.nearTo && !!(room.lamp(x, y, camera) || room.hit(x, y, camera) || piles.at(x, y, camera));
  canvas.style.cursor = hot || state.nearTo ? 'pointer' : 'default';
});
function move(ready) { room.enter(ready); const pale = room.id === 'day'; Object.assign(document.documentElement.dataset, { room: room.id, tone: pale ? 'light' : 'dark' }); document.querySelector('[name=theme-color]').content = pale ? '#d3cdc4' : '#0d0d0d'; sit(); }
let turned = 0;
addEventListener('resize', () => { // another shape of window may want the other paintings
  clearTimeout(turned);
  turned = setTimeout(async () => { if (room.id && room.roomy() !== room.large) try { move(await room.fetch(room.id)); if (state.near) room.closer(); settle(); wake(); } catch (e) { console.error('room', e); } }, 600);
});
/** The lamp on the desk is the switch between the rooms. The old one stays in front as a picture, and goes slowly. */
let lit = false;
const beyond = () => ROOMS[(ROOMS.indexOf(room.id) + 1) % ROOMS.length];
async function lights() {
  if (lit) return;
  lit = true;
  sound.click();
  $('light').setAttribute('aria-busy', 'true');
  const id = beyond(), was = $('was');
  try {
    const ready = await room.fetch(id);
    const small = Math.min(1, 2560 / Math.max(canvas.width, canvas.height));
    was.width = Math.round(canvas.width * small); was.height = Math.round(canvas.height * small);
    renderer.render(scene, camera);
    was.getContext('2d', { alpha: false }).drawImage(canvas, 0, 0, was.width, was.height);
    was.style.opacity = 1;
    move(ready);
    chosen.room = id;
    await renderer.compileAsync(scene, camera);
    wake();
    for (let i = 0; i < 4; i++) await breath(); // the new room is drawn behind it, and steady, before anything is seen of it
    await was.animate({ opacity: [1, 0] }, { duration: 1100, easing: 'cubic-bezier(.45,.05,.35,1)' }).finished;
    remember();
  } catch (e) { console.error(id, e); }
  was.style.opacity = 0;
  was.width = was.height = 0;
  $('light').removeAttribute('aria-busy');
  lit = false;
  settle();
  ahead();
}
/** What the next room is made of, brought before it is asked for. */
const ahead = () => (window.requestIdleCallback || setTimeout)(() => room.scout(beyond()));
$('light').addEventListener('click', lights);
const dress = async () => {
  if (paper(hero)) { const b = hero, t = await firstPage(b.id, () => library.data(b)); if (b === hero) { book.first = t; wake(); } return; }
  book.first = null;
  const { w } = closed(hero); return book.case.wear(hero, w / 1.036, round(book.thick), true).then(wake);
};
/** A small picture of a brought book's cover. */
function mini(b, high, c = document.createElement('canvas')) {
  const cloth = CLOTHS.find((k) => k.id === b.cloth), shape = clamp(closed(b).w / 1.036, 0.6, 1.4), die = face(b, shape, high * 2), g = die.getContext('2d');
  g.resetTransform();
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = `#${new THREE.Color().setRGB(...cloth.foil).getHexString(THREE.SRGBColorSpace)}`;
  g.fillRect(0, 0, die.width, die.height);
  c.width = die.width; c.height = die.height;
  const put = () => { const q = c.getContext('2d'); q.drawImage(image, 0, 0, c.width, c.height); q.drawImage(die, 0, 0); };
  const image = (mini[b.cloth] ||= Object.assign(new Image(), { src: `thumbs/cloth-${b.cloth}.webp` }));
  if (image.complete) put(); else image.addEventListener('load', put, { once: true });
  return c;
}
// the slip on which a brought book is given its name and its binding
let sayT = 0;
function card(on) {
  document.body.dataset.card = on ? 'on' : 'off';
  if (!on) return document.activeElement?.blur?.();
  const b = hero;
  as_();
  $('title').value = b.title; $('author').value = b.note || '';
  $('gone').textContent = '移除'; $('gone').dataset.sure = '';
  looks();
  where_();
}
function where_() { if (hero && !hero.src) $('held').textContent = { account: '已存到账号', sending: '正在存到账号', large: '超过 32 MB，只存在这台设备', local: '已存在这台设备' }[library.state(hero)]; }
function looks() {
  const b = hero;
  for (const [row, list, key] of [[$('cloths'), CLOTHS, 'cloth'], [$('drawings'), DRAWINGS, 'drawing']])
    row.replaceChildren(...list.map(({ id, name }) => {
      const k = document.createElement('button');
      k.setAttribute('aria-label', name); k.setAttribute('aria-pressed', b[key] === id); k.title = name;
      if (key === 'cloth') k.style.backgroundImage = `url(thumbs/cloth-${id}.webp)`; else k.append(mini({ ...b, drawing: id }, 96));
      k.addEventListener('click', () => rebind({ [key]: id }));
      return k;
    }));
}
/** A book, or papers: whichever the reader says. */
function as_() {
  $('card').dataset.kind = paper(hero) ? 'paper' : 'book';
  for (const k of $('as').children) k.setAttribute('aria-pressed', (k.dataset.kind === 'paper') === paper(hero));
}
for (const k of $('as').children) k.addEventListener('click', async () => {
  const b = hero, on = k.dataset.kind === 'paper';
  if (!b || b.src || on === paper(b) || state.busy || state.open) return;
  library.change(b, { kind: on ? 'paper' : 'book' });
  as_();
  piles.drop(b.id);
  book.first = null;
  book.mark = on ? 0 : null; book.cut = 0;
  stock(stocks[on ? 'paper' : 'book'], false);
  sit();
  seat();
  sound.land();
  await dress().catch((e) => console.error('cover', e));
  fetchPages(); remember();
});
let bindT = 0;
function rebind(what, later = 0) {
  library.change(hero, what);
  clearTimeout(bindT);
  bindT = setTimeout(() => { looks(); dress().catch((e) => console.error('cover', e)); }, later);
}
$('title').addEventListener('input', () => { const t = $('title').value.trim(); if (t) rebind({ title: t }, 260); });
$('author').addEventListener('input', () => rebind({ note: $('author').value.trim() }, 260));
for (const id of ['title', 'author']) $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
$('done').addEventListener('click', () => card(false));
$('gone').addEventListener('click', () => {
  const k = $('gone');
  if (!k.dataset.sure) { k.dataset.sure = 'yes'; k.textContent = '确定移除'; clearTimeout(sayT); sayT = setTimeout(() => { k.dataset.sure = ''; k.textContent = '移除'; }, 3500); return; }
  const b = hero, next = library.get(piles.piles.at(0)?.at(-1)) || library.books.find((k) => k !== b);
  if (!next) return;
  card(false);
  choose(next, { gone: true });
  library.remove(b).catch((e) => { console.error(e); note('没有移除，再试一次'); });
});

// ------------------------------------------------------------------ choosing a book
let noteT = 0;
function note(text, long = 5000) {
  $('note').textContent = text || $('note').textContent;
  document.body.dataset.note = text ? 'on' : 'off';
  clearTimeout(noteT);
  if (text && long) noteT = setTimeout(() => note(''), long);
}
/** Up to the piles, or back to the desk. */
function close(on) {
  state.nearTo = on ? 1 : 0;
  state.xv = 0;
  if (on) { state.x = piles.ends[0]; room.closer().catch((e) => console.error('near', e)); sound.start(saved.sound !== false); }
  card(false);
  document.body.dataset.mode = on ? 'shelf' : 'desk';
  wake();
}
/** Another book for the middle of the desk. */
async function choose(b, { from = 'pile', gone = false, data = null } = {}) {
  if (state.busy || state.open || b === hero) return;
  const old = hero;
  Object.assign(state, { busy: true, loaded: false, wish: false, lookTo: 0 });
  close(false);
  if (from === 'hand') await piles.volume(b).size(closed(b)).catch((e) => console.error('cover', e));
  const reading = data ? Promise.resolve() : pull_(b);
  hero = b;
  piles.swap(b, old, { from, gone });
  book.group.visible = false;
  sound.turn(0.5);
  wake();
  state.reading = reading.then(() => ink.load(b.id, kept));
  state.reading.catch(() => {});
}
/** The pages of a book, ready to be drawn. */
async function pull_(b) {
  const r = await pages.open(await library.data(b), b);
  b.pages = r.pages;
}
const kept = (k) => { $('kept').textContent = { local: '笔迹已存在本机', saving: '正在保存', saved: '笔迹已存到账号', failed: '笔迹没有存上' }[k]; document.body.dataset.kept = k; };
async function landed(what, v) {
  sound.land();
  if (what !== 'desk') return;
  const b = hero;
  book.land();
  book.cut = 0;
  book.mark = paper(b) ? 0 : null;
  book.first = null;
  stock(stocks[paper(b) ? 'paper' : 'book'], false);
  sit();
  book.cover(0);
  try { await dress(); } catch (e) { console.error('cover', e); }
  book.group.visible = true;
  piles.lay(library.books, b, piles.order());
  state.busy = false;
  wake();
  await ready(b);
  if (v.b.fresh) { delete v.b.fresh; card(true); }
}
/** Wait for the pages; then the book can be opened. */
async function ready(b) {
  try { await state.reading; } catch (e) { console.error('book', e); if (b === hero) note(why(e), 0); return; }
  if (b !== hero || state.busy) return;
  state.loaded = true;
  sit();
  seat();
  note('');
  remember();
  fetchPages();
  wake();
  if (state.wish) { state.wish = false; go(1); }
}
/** The book lies closed, and knows where the reader was. */
function seat() {
  const c = clamp(book.cutOf(library.place(hero.id)), 0, book.maxCut);
  if (book.flat) { book.mark = c; book.cut = 0; } else book.cut = c;
  book.shape();
  book.cover(0);
}
const why = (e) => (e.name === 'PasswordException' ? '这个 PDF 有密码，打不开' : e.message === 'not a pdf' ? '这不是 PDF 文件' : e.message === 'missing' ? '这本书的文件不在这台设备上' : '这本书打不开');

/** Books have come from another device, or gone, or been read further there. */
function arrivals() {
  if (!hero || state.busy) return;
  piles.lay(library.books, hero, piles.order());
  where_();
  if (state.loaded && state.open === 0 && !state.going && library.place(hero.id) !== book.page) { seat(); fetchPages(); }
  wake();
}
async function bring(file) {
  if (!file || state.busy || state.open) return;
  const k = $('bring'), old = hero;
  k.setAttribute('aria-busy', true);
  state.busy = true; state.loaded = false;
  note('正在打开', 0);
  let b = null, known = false;
  try {
    const n = library.books.length;
    b = await library.add(file);
    known = library.books.length === n;
    if (b === hero) { state.busy = false; state.loaded = true; note(''); close(false); return; }
    const r = await pages.open(await library.data(b), known ? b : {});
    if (!known) {
      const own = (r.title || '').trim(), code = !/[\u2e80-\u9fff]/.test(b.title) && (!/\s/.test(b.title) || /^\W*\d/.test(b.title));
      const good = own.length > 3 && !/^(microsoft|untitled|无标题|slide)|\.(docx?|pptx?|tex|pdf|dvi|indd)$/i.test(own);
      await library.change(b, { aspect: r.width / r.height, box: pages.box, pages: r.pages, ...(r.pages <= FEW ? { kind: 'paper' } : {}), note: (r.author || '').trim().slice(0, 60), ...(good && code ? { title: own.slice(0, 120) } : {}) });
      b.fresh = true;
    }
    b.pages = r.pages;
    if (paper(b)) await firstPage(b.id, () => library.data(b)).catch((e) => console.warn('face', e));
    note('');
    state.busy = false;
    await choose(b, { from: known ? 'pile' : 'hand', data: true });
  } catch (e) {
    console.error('import', e);
    if (b && !known) library.remove(b).catch(() => {});
    state.busy = false;
    state.reading = pull_(old).then(() => ink.load(old.id, kept));
    await ready(old);
    note(e.name === 'QuotaExceededError' ? '这台设备的空间不够' : why(e));
  } finally { k.removeAttribute('aria-busy'); }
}
$('file').addEventListener('change', () => { const f = $('file').files[0]; $('file').value = ''; bring(f); });
$('bring').addEventListener('click', () => $('file').click());
$('back').addEventListener('click', () => close(false));
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); bring(e.dataTransfer.files[0]); });

async function fullscreen(on) {
  try {
    if (on && !document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    else if (!on && document.fullscreenElement) await document.exitFullscreen();
  } catch (e) { console.info('fullscreen', e.message); }
}
function enter() {
  if (state.whole && matchMedia('(pointer: coarse)').matches) fullscreen(true);
  sound.start(saved.sound !== false);
  if (!state.loaded) { state.wish = true; note('正在打开', 0); return; }
  card(false);
  go(1);
}
$('desk').addEventListener('click', () => go(-1));
let aimT = 0;
$('at').addEventListener('input', () => { leafed(+$('at').value); clearTimeout(aimT); aimT = setTimeout(() => { state.aim = +$('at').value; fetchPages(); wake(); }, 110); });
$('at').addEventListener('change', () => { clearTimeout(aimT); jump(+$('at').value); });
$('trim').addEventListener('click', () => { state.trim = !state.trim; layout(); dress(); remember(); });
$('hush').addEventListener('click', () => { sound.start(!sound.on); remember(); });
for (const k of [$('full'), $('wide')]) k.addEventListener('click', () => { state.whole = !document.fullscreenElement; fullscreen(state.whole); remember(); });
document.addEventListener('fullscreenchange', () => { tell(); layout(); });
let sizeT = 0;
addEventListener('resize', () => { clearTimeout(sizeT); sizeT = setTimeout(layout, 60); });
addEventListener('pagehide', () => ink.flush().then(() => ink.kept?.push()));
document.addEventListener('visibilitychange', () => { if (document.hidden && ink.kept) ink.flush().then(() => ink.kept.push()); sound.rest(document.hidden); if (!document.hidden) wake(); });
canvas.addEventListener('webglcontextlost', () => { // the graphics chip was taken away: what is written is kept first, then all is brought anew
  trouble('context lost', JSON.stringify({ mode: document.body.dataset.mode, room: room.id, pen: !!ink.now, ...renderer.info.memory }));
  Promise.race([ink.flush(), new Promise((f) => setTimeout(f, 700))]).finally(() => setTimeout(() => location.reload(), 900));
});

// ------------------------------------------------------------------ start
async function begin() {
  await library.load();
  for (const b of library.books) if (b.src && b.covers.includes(chosen.covers[b.id])) b.cover = chosen.covers[b.id];
  hero = library.get(saved.book) || library.books[0];
  layout();
  piles.lay(library.books, hero, saved.piles || [], saved.sheets || []);
  stock(stocks[paper(hero) ? 'paper' : 'book'], false);
  plan({ code: 8, full: 28, bare: 28, bin: 8, cover: 8, paper: 4, light: 12, first: 4 });
  part('code');
  const desk_ = room.fetch(chosen.room, part).then(move);
  state.reading = pull_(hero).then(() => ink.load(hero.id, kept));
  state.reading.catch(() => {});
  await Promise.all([desk_, dress().then(() => part('cover')), book.sheet.made.then(() => part('paper'))]);
  book.cover(0);
  await renderer.compileAsync(scene, camera);
  await book.bake.warm();
  part('light');
  state.built = true;
  wake();
  await breath(); await breath();
  part('first');
  document.body.dataset.ready = 'yes';
  setTimeout(() => settle().then(ahead), 900);
  setTimeout(() => samples().catch((e) => console.error('samples', e)), 2200);
  if (room.large) setTimeout(() => room.closer().catch((e) => console.error('near', e)), 4000);
  await ready(hero);
}
begin().catch((e) => { console.error(e); document.body.dataset.stuck = 'yes'; note('没有载入，刷新再试', 0); });

// for measuring from outside
window.__rr = { library, piles, choose, close, bring, card, get hero() { return hero; }, fold, place, ink, where, fetchPages, scene, renderer, room, state, view, lay, book, pages, pace, turn, go, jump, layout, wake, camera, room, light };
