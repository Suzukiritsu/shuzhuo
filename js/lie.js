// How an open book lies. The spine has come down on the desk; every leaf leaves it steeply, rolls over and runs out to
// the fore-edge. A lower leaf has the shorter way over the roll, so it reaches further out: the fore-edge slants.
import { SEGS } from './paper.js';

export const ROW = 8; // leaves worked out on each side, from the lowest to the top one
const UP = 1.12; // how steeply the leaves leave the spine when the book is open in the middle
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** The angles of one leaf. from: height at the spine, to: height at the fore-edge, h: how much paper lies under it. */
function leaf(out, width, h, up, sag, from, to) {
  const l = width / SEGS, roll = Math.max(0.028, (h + 0.014) * Math.abs(up) * 1.3), run = 0.6 * width;
  const base = [], lift = [];
  for (let i = 0; i < SEGS; i++) {
    const s = (i + 0.5) * l;
    base.push(up * (0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, s / roll))) - sag * smooth(0.10 * width, 0.5 * width, s));
    lift.push(Math.sin(Math.PI * Math.min(1, s / run)) ** 2);
  }
  let d = 0;
  for (let k = 0; k < 7; k++) {
    let z = from, dz = 0;
    for (let i = 0; i < SEGS; i++) { const a = base[i] + d * lift[i]; z += l * Math.sin(a); dz += l * Math.cos(a) * lift[i]; }
    d = clamp(d - (z - to) / dz, -1.1, 1.1);
  }
  for (let i = 0; i < SEGS; i++) out[i] = base[i] + d * lift[i];
}

/**
 * width: of a page, thick: all the leaves together, floor: the height of the boards, share: how much of the paper lies on
 * the left. → root: the height where the pages meet; sides[0] right, sides[1] left:
 * { rows: [{ x, z, a }], out: how far from the middle the lowest leaf leaves the spine, h } ; angles are those of the right side.
 */
export function lie(width, thick, floor, share) {
  const less = Math.min(share, 1 - share), t = Math.min(1, less / 0.32), g = 1 - (1 - t) * (1 - t);
  const H = [thick * (1 - share), thick * share], big = H[0] >= H[1] ? 0 : 1;
  const up = [0, 0];
  up[big] = UP * g;
  up[1 - big] = -0.30 * smooth(0, 0.004, less) * (1 - g) + UP * g;
  const root = floor + H[big] * Math.cos(up[big]);
  const sides = [0, 1].map((side) => {
    const h = H[side], sag = Math.min(0.02 + 0.075 * g, (0.5 * h) / width) * smooth(0, 0.03, less);
    const low = { x: h * Math.sin(Math.max(0, up[side])), z: Math.max(floor, root - h * Math.cos(up[side])) };
    const rows = [];
    for (let k = 0; k < ROW; k++) {
      const q = k / (ROW - 1), a = new Float64Array(SEGS);
      const x = low.x * (1 - q), z = root + (low.z - root) * (1 - q);
      leaf(a, width, h * q, up[side], sag * q, z, floor + q * (h - sag * 0.55 * width));
      rows.push({ x, z, a });
    }
    return { rows, out: low.x, h };
  });
  return { root, floor, sides, g };
}
