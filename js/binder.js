// Bindings made for the books a reader brings: a dyed cloth, a stamped title and a drawing.
export const CLOTHS = [
  { id: 'pine', name: '松绿', dye: [0.0085, 0.030, 0.026], foil: [0.86, 0.60, 0.27], metal: 1 },
  { id: 'rust', name: '赤陶', dye: [0.30, 0.078, 0.034], foil: [0.78, 0.68, 0.50], metal: 0 },
  { id: 'oat', name: '燕麦', dye: [0.50, 0.42, 0.30], foil: [0.012, 0.012, 0.013], metal: 0 },
  { id: 'slate', name: '石板蓝', dye: [0.030, 0.052, 0.092], foil: [0.86, 0.60, 0.27], metal: 1 },
  { id: 'ochre', name: '赭黄', dye: [0.35, 0.205, 0.078], foil: [0.020, 0.015, 0.011], metal: 0 },
  { id: 'plum', name: '梅紫', dye: [0.075, 0.016, 0.028], foil: [0.88, 0.62, 0.40], metal: 1 },
];
export const DRAWINGS = [
  { id: 'lines', name: '竖线' }, { id: 'dots', name: '网点' }, { id: 'hills', name: '等高线' }, { id: 'waves', name: '波纹' }, { id: 'rings', name: '圆环' }, { id: 'roots', name: '正多边形' },
  { id: 'steps', name: '台阶' }, { id: 'cantor', name: '康托集' }, { id: 'lattice', name: '格' }, { id: 'tree', name: '树' }, { id: 'flow', name: '流线' }, { id: 'none', name: '只有书名' },
];
const FACE = '"Nunito Sans", "Avenir Next", "Noto Sans SC", "PingFang SC", system-ui, sans-serif';

/** A row of numbers that is always the same for the same word. */
function dice(word) {
  let h = 2166136261;
  for (const c of word) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
}
/** Words that can be parted from the next: Latin words whole, Chinese between any two characters. */
const parts = (t) => t.match(/[\u2e80-\u9fff\uff00-\uffef]|[^\s\u2e80-\u9fff\uff00-\uffef]+\s*/g) || [t];
function lines(g, title, size, wide, most) {
  for (; ; size *= 0.92) {
    g.font = `600 ${size}px ${FACE}`;
    const out = [''];
    for (const p of parts(title)) {
      if (out.at(-1) && g.measureText((out.at(-1) + p).trimEnd()).width > wide) out.push('');
      out[out.length - 1] += p;
    }
    const fits = out.every((l) => g.measureText(l.trimEnd()).width <= wide);
    if ((out.length <= most && fits) || size < 22) return { size, rows: out.slice(0, most + 1).map((l) => l.trimEnd()) };
  }
}

const draw = {
  none() {},
  lines(g, r, x, y, w, h) {
    const hills = Array.from({ length: 3 }, () => [0.12 + 0.76 * r(), 0.05 + 0.14 * r(), 0.4 + 0.6 * r()]), n = Math.round(w / 11.2);
    const at = (t) => hills.reduce((s, [m, d, a]) => s + a * Math.exp(-(((t - m) / d) ** 2) / 2), 0.012);
    let top = 0;
    for (let i = 0; i <= 200; i++) top = Math.max(top, at(i / 200));
    g.lineWidth = 2.3;
    for (let i = 0; i <= n; i++) { const t = i / n; g.beginPath(); g.moveTo(x + w * t, y + h); g.lineTo(x + w * t, y + h - Math.max(2, (h * 0.86 * at(t)) / top)); g.stroke(); }
  },
  dots(g, r, x, y, w, h) {
    const s = 33, nx = Math.floor(w / s), ny = Math.floor(h / (s * 0.86)), a = r() * 3.14, k = 3 + 3 * r(), o = r() * 6.28, ca = Math.cos(a), sa = Math.sin(a), u0 = 0.25 + 0.5 * r(), v0 = 0.25 + 0.5 * r();
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      const u = i / nx - u0, v = (j / ny - v0) * (h / w), q = 0.5 + 0.5 * Math.sin((u * ca + v * sa) * k * 1.7 + o), e = Math.exp(-(u * u + v * v) * 3.2);
      g.beginPath(); g.arc(x + (w - nx * s) / 2 + i * s, y + j * s * 0.86, 1.5 + 11.5 * (q * e) ** 0.9, 0, 6.2832); g.fill();
    }
  },
  hills(g, r, x, y, w, h) {
    const s = 7, nx = Math.floor(w / s) + 1, ny = Math.floor(h / s) + 1, top = Array.from({ length: 3 }, (_, i) => [(0.2 + 0.3 * i + 0.1 * r()) * w, (0.22 + 0.56 * r()) * h, (0.13 + 0.10 * r()) * Math.min(w, h * 1.2), (0.13 + 0.10 * r()) * Math.min(w, h * 1.2), 0.6 + 0.4 * r(), (r() - 0.5) * 0.9]);
    const f = Array.from({ length: ny }, (_, j) => Float64Array.from({ length: nx }, (_, i) => top.reduce((q, [a, b, c, d, k, e]) => { const u = (i * s - a) / c, v = (j * s - b) / d; return q + k * Math.exp(-(u * u + v * v + e * u * v) / 2); }, 0)));
    for (let n = 1; n < 26; n++) {
      const v = 0.07 + n * 0.042; g.lineWidth = n % 5 ? 1.9 : 3.5; g.beginPath();
      for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
        const c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], P = [];
        for (let k = 0; k < 4; k++) { const [a, b] = c[k], [d, e] = c[(k + 1) % 4], p = f[b][a], q = f[e][d]; if (p > v !== q > v) { const t = (v - p) / (q - p); P.push([x + (a + (d - a) * t) * s, y + (b + (e - b) * t) * s]); } }
        for (let k = 0; k + 1 < P.length; k += 2) { g.moveTo(...P[k]); g.lineTo(...P[k + 1]); }
      }
      g.stroke();
    }
  },
  waves(g, r, x, y, w, h) {
    const n = Math.floor(h / 26), W = Array.from({ length: 4 }, () => [2 + 9 * r(), r() * 6.28, 0.35 + 0.65 * r(), (r() - 0.5) * 0.5]);
    g.lineWidth = 2.4;
    for (let k = 3; k <= n; k++) {
      const b = y + k * 26, line = () => { for (let i = 0; i <= 160; i++) { const t = i / 160, e = Math.exp(-(((t - 0.5) / 0.23) ** 2)), v = W.reduce((s, [f, p, a, d]) => s + a * Math.sin(f * t * 3.1 + p + k * d), 0); g[i ? 'lineTo' : 'moveTo'](x + w * t, b - 34 * e * Math.max(0, v + 0.8)); } };
      g.save(); g.globalCompositeOperation = 'destination-out'; g.beginPath(); line(); g.lineTo(x + w, b + 40); g.lineTo(x, b + 40); g.fill(); g.restore();
      g.beginPath(); line(); g.stroke();
    }
  },
  rings(g, r, x, y, w, h) {
    const R = Math.min(w, h) / 2; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    for (const [a, b, d] of [[0.30 + 0.12 * r(), 0.36 + 0.2 * r(), 15], [0.62 + 0.12 * r(), 0.5 + 0.2 * r(), 15 + 6 * r()]]) for (let k = 1; k * d < R * 1.02; k++) { g.lineWidth = k % 6 ? 2 : 4; g.beginPath(); g.arc(x + w * a, y + h * b, k * d, 0, 6.2832); g.stroke(); }
    g.restore();
  },
  /** The n-th roots of one, and every chord between them. */
  roots(g, r, x, y, w, h) {
    const n = [13, 15, 17, 19][Math.floor(r() * 4)], R = Math.min(w, h) / 2 - 8, a = x + w / 2, b = y + h / 2, P = Array.from({ length: n }, (_, i) => [a + R * Math.sin((i * 2 * Math.PI) / n), b - R * Math.cos((i * 2 * Math.PI) / n)]);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { g.lineWidth = j - i === 1 || j - i === n - 1 ? 3 : 1.15; g.beginPath(); g.moveTo(...P[i]); g.lineTo(...P[j]); g.stroke(); }
    for (const [p, q] of P) { g.beginPath(); g.arc(p, q, 7.5, 0, 6.2832); g.fill(); }
  },
  /** A curve, and the simple functions below it. */
  steps(g, r, x, y, w, h) {
    const o = r() * 0.5, at = (t) => 0.16 + 0.80 * Math.exp(-(((t - 0.62) / 0.27) ** 2)) + 0.26 * Math.exp(-(((t - 0.17 - 0.1 * o) / 0.11) ** 2)), n = 27, d = w / n;
    g.lineWidth = 1.6;
    for (let i = 0; i < n; i++) {
      let low = 9; for (let k = 0; k <= 8; k++) low = Math.min(low, at((i + k / 8) / n));
      const v = h * 0.93 * low; g.strokeRect(x + i * d, y + h - v, d, v);
      if (i % 3 === 1) { g.save(); g.globalAlpha = 1; for (let q = y + h - v + 6; q < y + h - 2; q += 6) { g.beginPath(); g.moveTo(x + i * d, q); g.lineTo(x + (i + 1) * d, q); g.stroke(); } g.restore(); }
    }
    g.lineWidth = 4; g.beginPath(); for (let i = 0; i <= 160; i++) g[i ? 'lineTo' : 'moveTo'](x + (w * i) / 160, y + h - h * 0.93 * at(i / 160) - 1); g.stroke();
  },
  /** The middle third taken out, again and again. */
  cantor(g, r, x, y, w, h) {
    const n = 7, d = h / (n - 0.35);
    const cut = (a, b, k) => { if (k === n) return; g.fillRect(a, y + k * d, Math.max(1.3, b - a), d * 0.62); cut(a, a + (b - a) / 3, k + 1); cut(b - (b - a) / 3, b, k + 1); };
    cut(x, x + w, 0);
  },
  /** The subsets of a set, each joined to those with one thing more. */
  lattice(g, r, x, y, w, h) {
    const n = 5, row = Array.from({ length: n + 1 }, () => []);
    for (let s = 0; s < 1 << n; s++) row[s.toString(2).replaceAll('0', '').length].push(s);
    const at = new Map(); row.forEach((q, i) => q.forEach((s, j) => at.set(s, [x + w / 2 + (j - (q.length - 1) / 2) * (w * 0.94) / 9.4, y + h - 12 - ((h - 24) * i) / n])));
    g.lineWidth = 1.5;
    for (const [s, p] of at) for (let k = 0; k < n; k++) if (!(s & (1 << k))) { g.beginPath(); g.moveTo(...p); g.lineTo(...at.get(s | (1 << k))); g.stroke(); }
    for (const [p, q] of at.values()) { g.beginPath(); g.arc(p, q, 9, 0, 6.2832); g.fill(); }
  },
  tree(g, r, x, y, w, h) {
    const n = 7, d = (h - 14) / (n - 1);
    const go = (a, b, k) => {
      const m = (a + b) / 2, q = y + 7 + k * d;
      if (k < n - 1) for (const c of [a, m]) { const e = c + (b - a) / 4; g.lineWidth = 3.4 - k * 0.4; g.beginPath(); g.moveTo(m, q); g.bezierCurveTo(m, q + d * 0.55, e, q + d * 0.4, e, q + d); g.stroke(); go(c, c + (b - a) / 2, k + 1); }
      g.beginPath(); g.arc(m, q, 7.5 - k * 0.75, 0, 6.2832); g.fill();
    };
    go(x, x + w, 0);
  },
  /** A stream about a round stone. */
  flow(g, r, x, y, w, h) {
    const a = x + w * (0.44 + 0.12 * r()), b = y + h * 0.5, R = Math.min(w, h) * 0.19, n = Math.round(h / 17);
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    for (let i = 0; i <= n; i++) {
      const s = (i / n - 0.5) * h * 0.98 || 0.5; g.lineWidth = i % 4 ? 1.9 : 3.4; g.beginPath();
      for (let k = 0; k <= 200; k++) { const u = x + (w * k) / 200 - a; let v = s; for (let q = 0; q < 14; q++) v = Math.sign(s) * Math.max(Math.sqrt(Math.max(0, R * R - u * u)), Math.abs(s) + (R * R * Math.abs(v)) / Math.max(R * R, u * u + v * v)); g[k ? 'lineTo' : 'moveTo'](a + u, b + v); }
      g.stroke();
    }
    g.beginPath(); g.arc(a, b, R * 0.93, 0, 6.2832); g.lineWidth = 4; g.stroke(); g.restore();
  },
};

/** The die of a front cover, white on nothing. shape: how wide the board is for its height. */
export function face({ title, note = '', drawing = 'lines', id }, shape, high = 1500, c = document.createElement('canvas')) {
  const W = 1000 * shape, H = 1000, m = Math.min(62, W * 0.085);
  c.width = Math.round(high * shape); c.height = high;
  const g = c.getContext('2d');
  g.scale(high / H, high / H);
  g.fillStyle = g.strokeStyle = '#fff'; g.lineJoin = g.lineCap = 'round';
  const { size, rows } = lines(g, title, /^[\u2e80-\u9fff]{1,4}$/.test(title) ? 112 : 60, W - 2 * m, 4), under = 76 + size * 0.75 + (rows.length - 1) * size * 1.14;
  const top = Math.max(300, under + 70), foot = H - (note ? 128 : 84);
  if (foot - top > 160) draw[drawing]?.(g, dice(id + drawing), m, top, W - 2 * m, foot - top);
  g.font = `600 ${size}px ${FACE}`;
  rows.forEach((t, i) => g.fillText(t, m - 3, 76 + size * 0.75 + i * size * 1.14));
  if (note) { g.font = `600 25px ${FACE}`; let t = note; while (t.length > 2 && g.measureText(t).width > W - 2 * m) t = `${t.replace(/…$/, '').slice(0, -1)}…`; g.fillText(t, m - 1, H - 62); }
  return c;
}
/** The die of a spine, lying on its side. */
export function spine({ title, note = '' }, long = 1700, wide = 0.125, c = document.createElement('canvas')) {
  const L = 1000, W = L * wide, m = 62, s = Math.min(30, W * 0.29), k = long / L;
  c.width = long; c.height = Math.max(8, Math.round(W * k));
  const g = c.getContext('2d');
  g.scale(k, k);
  g.fillStyle = '#fff';
  const cut = (t, w) => { while (t.length > 2 && g.measureText(t).width > w) t = `${t.replace(/…$/, '').slice(0, -1)}…`; return t; };
  const mid = (t) => { const q = g.measureText(t); return W * 0.43 + (q.actualBoundingBoxAscent - q.actualBoundingBoxDescent) / 2; }; // whatever the script, in the middle
  g.font = `600 ${s * 0.83}px ${FACE}`;
  const n = note ? cut(note, 260) : '', nw = n ? g.measureText(n).width + 40 : 0;
  g.fillText(n, L - m - nw + (n ? 40 : 0), mid('H'));
  g.font = `600 ${s}px ${FACE}`;
  g.fillText(cut(title, L - 2 * m - nw), m, mid(/[\u3000-\u9fff]/.test(title) ? '国' : 'H'));
  return c;
}
/** The look a new book is given: of the cloths and drawings, one that the fewest of the others have. */
export function firstLook(id, others) {
  const r = dice(id), rare = (list, key) => {
    const n = list.map((k) => others.filter((b) => b[key] === k.id).length + r() * 0.9);
    return list[n.indexOf(Math.min(...n))].id;
  };
  return { cloth: rare(CLOTHS, 'cloth'), drawing: rare(DRAWINGS.slice(0, -1), 'drawing') };
}
