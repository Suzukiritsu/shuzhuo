// The unevenness of paper, worked out once at the start, away from the page.
const N = 1024;
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/** Smooth noise that repeats after n cells, over a picture of N×N. */
function noise(cells, power = 1) {
  const g = Float32Array.from({ length: cells * cells }, rnd), out = new Float32Array(N * N), s = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < N; y++) {
    const v = (y / N) * cells, j = Math.floor(v), fv = s(v - j), a = (j % cells) * cells, b = ((j + 1) % cells) * cells;
    for (let x = 0; x < N; x++) {
      const u = (x / N) * cells, i = Math.floor(u), fu = s(u - i), p = i % cells, q = (i + 1) % cells;
      out[y * N + x] = power * ((g[a + p] * (1 - fu) + g[a + q] * fu) * (1 - fv) + (g[b + p] * (1 - fu) + g[b + q] * fu) * fv);
    }
  }
  return out;
}
const sum = (...l) => l.reduce((a, b) => { for (let i = 0; i < a.length; i++) a[i] += b[i]; return a; });

/** Felt of fibres: slopes in r and g, how thick the pulp lies in b, single fibres in a. */
function felt() {
  const c = new OffscreenCanvas(N, N), g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#808080';
  g.fillRect(0, 0, N, N);
  g.lineCap = 'round';
  for (let i = 0; i < 21000; i++) {
    const x = rnd() * N, y = rnd() * N, a = rnd() * 6.283, l = 6 + rnd() * 34 * rnd(), k = (rnd() - 0.5) * 1.4;
    g.strokeStyle = rnd() < 0.55 ? `rgba(255,255,255,${0.05 + rnd() * 0.16})` : `rgba(0,0,0,${0.05 + rnd() * 0.16})`;
    g.lineWidth = 0.6 + rnd() * 1.3;
    for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) {
      const X = x + ox, Y = y + oy;
      if (X < -40 || X > N + 40 || Y < -40 || Y > N + 40) continue;
      g.beginPath();
      g.moveTo(X, Y);
      g.quadraticCurveTo(X + Math.cos(a) * l * 0.5, Y + Math.sin(a) * l * 0.5, X + Math.cos(a + k) * l, Y + Math.sin(a + k) * l);
      g.stroke();
    }
  }
  const d = g.getImageData(0, 0, N, N).data, h = new Float32Array(N * N);
  const grain = sum(noise(256, 0.30), noise(512, 0.24), noise(80, 0.22)), cloud = sum(noise(20, 0.46), noise(46, 0.32), noise(120, 0.22));
  for (let i = 0; i < h.length; i++) h[i] = d[i * 4] / 255 + grain[i];
  const out = new Uint8Array(N * N * 4), at = (x, y) => h[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const o = (y * N + x) * 4;
      out[o] = 128 + (at(x + 1, y) - at(x - 1, y)) * 260;
      out[o + 1] = 128 + (at(x, y + 1) - at(x, y - 1)) * 260;
      out[o + 2] = cloud[y * N + x] * 255;
      out[o + 3] = d[o];
    }
  return out;
}

/** The years: clouds large and small in r and g, foxing in b, scuffs in a. */
function years() {
  const big = sum(noise(3, 0.5), noise(7, 0.28), noise(17, 0.14), noise(41, 0.08));
  const small = sum(noise(12, 0.45), noise(29, 0.3), noise(70, 0.25));
  const scuff = sum(noise(90, 0.5), noise(200, 0.3), noise(480, 0.2));
  const fox = new Float32Array(N * N);
  for (let i = 0; i < 90; i++) {
    const x = rnd() * N, y = rnd() * N, r = 2.4 + 17 * rnd() ** 3.4, s = 0.35 + 0.65 * rnd();
    const R = Math.ceil(r * 2.4);
    for (let v = -R; v <= R; v++) for (let u = -R; u <= R; u++) {
      const X = (Math.round(x) + u + N) % N, Y = (Math.round(y) + v + N) % N, o = Y * N + X;
      const d = Math.hypot(u, v) / (r * (0.7 + 0.65 * small[o]));
      fox[o] = Math.max(fox[o], s * Math.max(0, 1 - Math.max(0, d - 0.35) / 1.2) ** 1.6);
    }
  }
  const out = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    out[i * 4] = big[i] * 255;
    out[i * 4 + 1] = small[i] * 255;
    out[i * 4 + 2] = fox[i] * 255;
    out[i * 4 + 3] = scuff[i] * 255;
  }
  return out;
}


const out = { felt: felt(), years: years() };
postMessage(out, [out.felt.buffer, out.years.buffer]);
