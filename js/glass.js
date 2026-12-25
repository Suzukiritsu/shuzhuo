// Clear glass for the controls: what lies behind bends at the rim, as it does through a thick pane. The rest is CSS.
const NS = 'http://www.w3.org/2000/svg', bends = !!window.chrome; // elsewhere a filter over what is behind draws nothing at all
let defs = null;
/** How far each point of a pane w by h with corners r pushes the picture behind it: nothing in the middle, most at the rim. */
function map(w, h, r) {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = c.getContext('2d'), d = g.createImageData(w, h), rim = 13;
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const x = i + 0.5, y = j + 0.5, qx = Math.min(Math.max(x, r), w - r), qy = Math.min(Math.max(y, r), h - r), o = (j * w + i) * 4;
      let nx = x - qx, ny = y - qy, far = Math.hypot(nx, ny);
      let deep = r - far;
      if (!far) { const e = [[x, -1, 0], [w - x, 1, 0], [y, 0, -1], [h - y, 0, 1]].sort((a, b) => a[0] - b[0])[0]; [deep, nx, ny] = e; far = 1; }
      const k = deep < rim ? (1 - Math.max(0, deep) / rim) ** 2 : 0;
      d.data.set([128 - (nx / far) * k * 127, 128 - (ny / far) * k * 127, 128, 255], o);
    }
  g.putImageData(d, 0, 0);
  return c.toDataURL();
}
function pane(el) {
  const w = el.offsetWidth, h = el.offsetHeight, id = `bend-${el.id}`, key = `${w} ${h}`;
  if (!w || !h || el._pane === key) return;
  el._pane = key;
  let f = document.getElementById(id);
  if (!f) {
    f = document.createElementNS(NS, 'filter');
    f.id = id;
    for (const [k, v] of Object.entries({ x: 0, y: 0, width: '100%', height: '100%', 'color-interpolation-filters': 'sRGB' })) f.setAttribute(k, v);
    f.innerHTML = '<feImage result="m" preserveAspectRatio="none"/><feDisplacementMap in="SourceGraphic" in2="m" scale="30" xChannelSelector="R" yChannelSelector="G"/>';
    defs.append(f);
  }
  const m = f.firstChild;
  m.setAttribute('href', map(w, h, Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, w / 2, h / 2)));
  m.setAttribute('width', w);
  m.setAttribute('height', h);
  el.style.setProperty('--bend', `url(#${id})`);
}
export function glass(...els) {
  if (!bends) return;
  defs = document.createElementNS(NS, 'svg');
  defs.setAttribute('width', 0); defs.setAttribute('height', 0); defs.style.position = 'absolute';
  document.body.append(defs);
  const seen = new ResizeObserver((l) => l.forEach((e) => pane(e.target)));
  for (const e of els) seen.observe(e);
}
