// A turning leaf as a sheet of paper that bends but does not stretch.
//
// Each leaf is a few horizontal rows; a row is a chain of short segments, described by their angles (0: flat on the
// right, pi: flat on the left), so its length can never change. Every substep solves for the angles that balance
// inertia, bending stiffness, gravity, air drag, contact with the pages below and the pull of the hand (implicit
// Euler, one Newton solve per row). Neighbouring rows are tied by the sheet's resistance to twisting.

export const ROWS = 5;
export const SEGS = 22;
export const STEP = 1 / 240;

export const paper = {
  gravity: 26,
  bend: 1.35, // stiffness: larger is stiffer paper
  twist: 26,
  drag: 13, // air resistance across the sheet
  slip: 0.6, // air resistance along it
  hand: 5200, // how firmly the hand holds
  contact: 9000,
  root: 3,
};

const N = SEGS;
const H = new Float64Array(N * N);
const G = new Float64Array(N);
const C = new Float64Array(N);
const S = new Float64Array(N);

/** The pages the leaves come down on: their height at x, right and left of the spine. Laid out by the book. */
const FINE = 192;
export const ground = { wide: 1, z: [new Float64Array(FINE + 1), new Float64Array(FINE + 1)] };
export function surface(x) {
  const z = ground.z[x < 0 ? 1 : 0], t = Math.min(FINE - 1e-6, (Math.abs(x) / ground.wide) * FINE), i = t | 0;
  return z[i] + (z[i + 1] - z[i]) * (t - i);
}
/** One side of the ground, from a curve of points that runs outwards. */
export function spread(side, x, z, n) {
  const out = ground.z[side];
  let i = 1;
  for (let k = 0; k <= FINE; k++) {
    const at = (k / FINE) * ground.wide;
    while (i < n - 1 && x[i] < at) i++;
    const u = Math.min(1, Math.max(0, (at - x[i - 1]) / (x[i] - x[i - 1] || 1)));
    out[k] = z[i - 1] + (z[i] - z[i - 1]) * u;
  }
}

export class Leaf {
  /** rest: how a leaf lies on the right and on the left. */
  constructor(width, side, rest) {
    this.width = width;
    this.len = width / N;
    this.rest = rest;
    this.home = 0; // how strongly it takes that shape: only as it comes down
    const r = this.rest[side];
    const make = () => Array.from({ length: ROWS }, () => Float64Array.from(r));
    this.a = make(); // angles now
    this.b = make(); // angles one substep ago, to draw between the two
    this.x = Array.from({ length: ROWS }, () => new Float64Array(N + 1));
    this.z = Array.from({ length: ROWS }, () => new Float64Array(N + 1));
    this.u = Array.from({ length: ROWS }, () => new Float64Array(N + 1));
    this.w = Array.from({ length: ROWS }, () => new Float64Array(N + 1));
    for (let k = 0; k < ROWS; k++) this.place(k, this.a[k], this.x[k], this.z[k]);
    this.goal = side;
    this.hand = null; // { s, row, phi, speed, weight }
    this.left = null; // the leaf that must stay to the left of this one
    this.right = null;
    this.speed = 0;
  }

  place(k, a, x, z) {
    x[0] = 0;
    z[0] = surface(0);
    for (let i = 0; i < N; i++) {
      x[i + 1] = x[i] + this.len * Math.cos(a[i]);
      z[i + 1] = z[i] + this.len * Math.sin(a[i]);
    }
  }

  /** Where the hand is, for its angle phi (0 right, pi left). */
  static reach(s, phi) {
    const x = s * Math.cos(phi);
    return [x, surface(x) + 0.010 + 0.66 * s * Math.sin(phi)];
  }

  step() {
    const h = STEP;
    const P = paper;
    let fast = 0;
    for (let k = 0; k < ROWS; k++) this.b[k].set(this.a[k]);
    const old = this._old || (this._old = Array.from({ length: ROWS }, () => [new Float64Array(N + 1), new Float64Array(N + 1)]));
    for (let k = 0; k < ROWS; k++) {
      old[k][0].set(this.x[k]);
      old[k][1].set(this.z[k]);
    }
    for (let sweep = 0; sweep < 2; sweep++)
      for (let q = 0; q < ROWS; q++) {
        const k = sweep ? ROWS - 1 - q : q;
        this.solve(k, old[k][0], old[k][1], h, P);
      }
    for (let k = 0; k < ROWS; k++) {
      const x = this.x[k], z = this.z[k], u = this.u[k], w = this.w[k];
      for (let i = 0; i <= N; i++) {
        u[i] = (x[i] - old[k][0][i]) / h;
        w[i] = (z[i] - old[k][1][i]) / h;
      }
      fast = Math.max(fast, Math.hypot(u[N], w[N]), Math.hypot(u[N >> 1], w[N >> 1]));
    }
    this.speed = fast;
  }

  solve(k, x0, z0, h, P) {
    const a = this.a[k], x = this.x[k], z = this.z[k], u = this.u[k], w = this.w[k], l = this.len;
    const m = 1 / N;
    const inert = m / (h * h);
    const kb = (P.bend * (this.stiff || 1)) / l;
    const hand = this.hand;
    let hw = 0, hx = 0, hz = 0, hi = 0, hf = 0;
    if (hand && hand.weight > 0) {
      const d = hand.row - k;
      hw = P.hand * hand.weight * Math.exp(-d * d * 0.55);
      [hx, hz] = Leaf.reach(hand.s, hand.phi);
      const t = Math.min(N - 1e-6, hand.s / l);
      hi = Math.floor(t);
      hf = t - hi;
    }
    for (let it = 0; it < 2; it++) {
      for (let i = 0; i < N; i++) {
        C[i] = Math.cos(a[i]);
        S[i] = Math.sin(a[i]);
      }
      // suffix sums, from the free edge to the spine: force on a node and its stiffness
      let fx = 0, fz = 0, kxx = 0, kxz = 0, kzz = 0;
      for (let i = N - 1; i >= 0; i--) {
        const j = i + 1;
        const px = x[j], pz = z[j];
        fx += inert * (px - x0[j] - h * u[j]);
        fz += inert * (pz - z0[j] - h * w[j]) + m * P.gravity;
        kxx += inert;
        kzz += inert;
        // air: strong across the sheet, weak along it
        const nx = -S[i], nz = C[i];
        const dn = (px - x0[j]) * nx + (pz - z0[j]) * nz;
        const dt = (px - x0[j]) * nz - (pz - z0[j]) * nx;
        const cn = (m * P.drag) / h, ct = (m * P.slip) / h;
        fx += cn * dn * nx + ct * dt * nz;
        fz += cn * dn * nz - ct * dt * nx;
        kxx += cn * nx * nx + ct * nz * nz;
        kzz += cn * nz * nz + ct * nx * nx;
        kxz += (cn - ct) * nx * nz;
        const gap = pz - surface(px);
        if (gap < 0) {
          fz += P.contact * m * gap * 4;
          kzz += P.contact * m * 4;
        }
        if (hw) {
          const share = j === hi ? 1 - hf : j === hi + 1 ? hf : 0;
          if (share) {
            const ex = x[hi] + (x[hi + 1] - x[hi]) * hf - hx;
            const ez = z[hi] + (z[hi + 1] - z[hi]) * hf - hz;
            fx += hw * share * ex;
            fz += hw * share * ez;
            kxx += hw * share;
            kzz += hw * share;
          }
        }
        const tx = -S[i] * l, tz = C[i] * l;
        G[i] = fx * tx + fz * tz;
        const vx = kxx * tx + kxz * tz, vz = kxz * tx + kzz * tz;
        for (let q = 0; q <= i; q++) H[i * N + q] = vx * -S[q] * l + vz * C[q] * l;
      }
      const up = k > 0 ? this.a[k - 1] : null, dn = k < ROWS - 1 ? this.a[k + 1] : null;
      const rest = this.rest[this.goal], home = this.home;
      const L = this.left && this.left.a[k], R = this.right && this.right.a[k];
      for (let i = 0; i < N; i++) {
        let g = 0, d = 1e-6;
        if (i > 0) { g += kb * (a[i] - a[i - 1]); d += kb; H[i * N + i - 1] -= kb; }
        if (i < N - 1) { g += kb * (a[i] - a[i + 1]); d += kb; }
        if (up) { g += P.twist * (a[i] - up[i]); d += P.twist; }
        if (dn) { g += P.twist * (a[i] - dn[i]); d += P.twist; }
        if (L && a[i] > L[i] - 0.05) { g += 60 * (a[i] - L[i] + 0.05); d += 60; }
        if (R && a[i] < R[i] + 0.05) { g += 60 * (a[i] - R[i] - 0.05); d += 60; }
        if (home) { g += home * (a[i] - rest[i]); d += home; }
        G[i] += g;
        H[i * N + i] += d;
      }
      // Cholesky, then the two triangular solves
      for (let i = 0; i < N; i++) {
        const ri = i * N;
        for (let j = 0; j <= i; j++) {
          const rj = j * N;
          let s = H[ri + j];
          for (let q = 0; q < j; q++) s -= H[ri + q] * H[rj + q];
          if (i === j) H[ri + i] = Math.sqrt(Math.max(s, 1e-9));
          else H[ri + j] = s / H[rj + j];
        }
      }
      for (let i = 0; i < N; i++) {
        let s = -G[i];
        for (let q = 0; q < i; q++) s -= H[i * N + q] * G[q];
        G[i] = s / H[i * N + i];
      }
      for (let i = N - 1; i >= 0; i--) {
        let s = G[i];
        for (let q = i + 1; q < N; q++) s -= H[q * N + i] * G[q];
        G[i] = s / H[i * N + i];
      }
      let most = 0;
      for (let i = 0; i < N; i++) most = Math.max(most, Math.abs(G[i]));
      const cut = most > 0.35 ? 0.35 / most : 1;
      for (let i = 0; i < N; i++) a[i] += cut * G[i];
      this.place(k, a, x, z);
    }
  }

  /** A share of the way to how it will lie. */
  settle(k) {
    const r = this.rest[this.goal];
    this.speed = 0;
    for (let q = 0; q < ROWS; q++) {
      const a = this.a[q];
      this.b[q].set(a);
      this.u[q].fill(0); this.w[q].fill(0);
      for (let i = 0; i < N; i++) a[i] += (r[i] - a[i]) * k;
      this.place(q, a, this.x[q], this.z[q]);
    }
  }

  /** How far it still is from lying flat on its goal side. */
  away() {
    const r = this.rest[this.goal];
    let most = 0;
    for (let k = 0; k < ROWS; k++) for (let i = 2; i < N; i++) most = Math.max(most, Math.abs(this.a[k][i] - r[i]));
    return most;
  }
}

/** The hand that carries a leaf over: a critically damped spring on its angle, letting go before the leaf lands. */
export class Turn {
  constructor(width, side, row, rest) {
    this.leaf = new Leaf(width, side, rest);
    this.leaf.hand = { s: width * 0.965, row, phi: side ? Math.PI : 0, weight: 1 };
    this.speed = 0;
    this.pull = side ? Math.PI : 0; // where the hand is asked to be, before smoothing
    this.held = false;
    this.pace = 8.6;
    this.time = 0;
    this.done = false;
    this.ease = 0;
  }

  /** The finger holds it, at angle phi. */
  hold(phi) {
    this.held = true;
    this.pull = Math.min(Math.PI - 0.02, Math.max(0.02, phi));
    this.leaf.hand.weight = Math.max(this.leaf.hand.weight, 0.02);
  }

  /** Let go: carry on to a side (0 right, 1 left) from the present speed. */
  send(side, speed = this.speed) {
    this.held = this.down = this.done = false;
    this.leaf.goal = side;
    this.speed = speed;
  }

  step() {
    const h = STEP, hand = this.leaf.hand;
    if (this.wait > 0) { // it lies where it was until the leaves before it have gone
      const to = this.leaf.goal;
      this.wait -= h;
      this.leaf.goal = to ? 0 : 1; this.leaf.settle(1 - Math.exp(-h * 24)); this.leaf.goal = to;
      return;
    }
    this.time += h;
    if (this.held) {
      const k = 75; // follows the finger within a frame or two
      const acc = k * k * (this.pull - hand.phi) - 2 * k * this.speed;
      this.speed += acc * h / (1 + 2 * k * h);
      hand.phi += this.speed * h;
      hand.weight = Math.min(1, hand.weight + h * 14);
      this.leaf.home = 0;
    } else {
      const to = this.leaf.goal ? Math.PI : 0;
      this.ease = Math.min(1, this.ease + h / 0.09);
      const w = this.pace * (0.35 + 0.65 * this.ease);
      const acc = w * w * (to - hand.phi) - 2 * w * this.speed;
      this.speed += acc * h;
      hand.phi += this.speed * h;
      const near = Math.abs(to - hand.phi);
      const keep = Math.min(1, Math.max(0, (near - 0.35) / 0.75));
      hand.weight = Math.min(hand.weight + h * 14, keep * keep * (3 - 2 * keep));
      this.leaf.home = 14 * (1 - keep) * (1 - keep);
    }
    // the last of the way: the spine holds the leaf, and it eases into the place it has there
    if (!this.held && hand.weight < 0.02 && this.leaf.speed < 1.6 && this.leaf.away() < 0.45) this.down = true;
    if (this.held || !this.down) { this.down = false; this.leaf.step(); }
    else this.leaf.settle(1 - Math.exp(-h * 24));
    if (this.down && this.leaf.away() < 0.008) this.done = true;
  }
}
