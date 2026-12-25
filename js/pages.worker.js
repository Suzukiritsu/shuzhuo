// Draws PDF pages away from the main thread, so that a page being drawn never holds up a page being turned.
// Pages go back as plain bytes in strips: strips can be handed to the graphics chip a little per frame.
import * as pdfjsWorker from '../vendor/pdf.worker.min.mjs';
import { getDocument } from '../vendor/pdf.min.mjs';
globalThis.pdfjsWorker = pdfjsWorker;

const STRIP = 128;
let doc = null;
let queue = [];
let busy = null;

class Canvases {
  create(width, height) {
    const canvas = new OffscreenCanvas(Math.max(1, width), Math.max(1, height));
    return { canvas, context: canvas.getContext('2d', { willReadFrequently: true }) };
  }
  reset(pair, width, height) {
    pair.canvas.width = width;
    pair.canvas.height = height;
  }
  destroy(pair) {
    pair.canvas.width = pair.canvas.height = 0;
    pair.canvas = pair.context = null;
  }
}
/** What PDFs may lean on: character maps, all in one file, and the standard fonts. */
let maps = null;
const beside = (p) => new URL(`../vendor/${p}`, import.meta.url).href;
const bytes = async (p) => { const r = await fetch(beside(p)); if (!r.ok) throw new Error(p); return new Uint8Array(await r.arrayBuffer()); };
class Files {
  async fetch({ kind, filename }) {
    if (kind !== 'cMapUrl') return bytes(`${kind === 'wasmUrl' ? 'wasm' : 'standard_fonts'}/${filename}`);
    const all = await (maps ||= bytes('cmaps.bin').catch((e) => { maps = null; throw e; })), n = new DataView(all.buffer).getUint32(0, true);
    const at = JSON.parse(new TextDecoder().decode(all.subarray(4, 4 + n)))[filename];
    if (!at) throw new Error(filename);
    return all.slice(4 + n + at[0], 4 + n + at[0] + at[1]);
  }
}
class Filters {
  addFilter() { return 'none'; }
  addHCMFilter() { return 'none'; }
  addAlphaFilter() { return 'none'; }
  addLuminosityFilter() { return 'none'; }
  addHighlightHCMFilter() { return 'none'; }
  addKnockoutFilter() { return 'none'; }
  createSelectionStyle() { return null; }
  destroy() {}
}
const fakeDocument = { fonts: self.fonts, createElement: () => new OffscreenCanvas(1, 1), documentElement: null };

async function open(data) {
  const old = doc;
  doc = null;
  queue = [];
  if (busy) { busy.dropped = true; busy.cancel?.(); }
  await old?.loadingTask.destroy();
  doc = await getDocument({
    data,
    disableFontFace: true,
    useSystemFonts: false,
    isEvalSupported: false,
    ownerDocument: fakeDocument,
    CanvasFactory: Canvases,
    FilterFactory: Filters,
    enableHWA: true,
    BinaryDataFactory: Files,
    useWorkerFetch: false,
    standardFontDataUrl: beside('standard_fonts/'),
    cMapUrl: beside('cmaps/'),
    cMapPacked: true,
    wasmUrl: beside('wasm/'), // pictures in the packings browsers do not know, as in scanned books
  }).promise;
  const first = await doc.getPage(1);
  const v = first.getViewport({ scale: 1 });
  let title = '', author = '';
  try { const { info } = await doc.getMetadata(); title = info.Title || ''; author = info.Author || ''; } catch {}
  postMessage({ kind: 'open', pages: doc.numPages, width: v.width, height: v.height, title, author });
}

/** The part of the page that is printed on, over a sample of pages: [left, top, right, bottom] as shares of the page. */
async function measure() {
  const n = doc.numPages;
  const box = [1, 1, 0, 0];
  const pick = new Set();
  for (let i = 1; i <= 10; i++) pick.add(Math.min(n, Math.max(1, Math.round((n * i) / 10.7))));
  for (const p of pick) {
    const page = await doc.getPage(p);
    const v0 = page.getViewport({ scale: 1 });
    const v = page.getViewport({ scale: 300 / v0.height });
    const w = Math.round(v.width), h = Math.round(v.height);
    const c = new OffscreenCanvas(w, h);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff';
    g.fillRect(0, 0, w, h);
    await page.render({ canvas: null, canvasContext: g, viewport: v }).promise;
    const d = g.getImageData(0, 0, w, h).data;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (d[(y * w + x) * 4 + 1] < 170) {
          box[0] = Math.min(box[0], x / w);
          box[1] = Math.min(box[1], y / h);
          box[2] = Math.max(box[2], (x + 1) / w);
          box[3] = Math.max(box[3], (y + 1) / h);
        }
  }
  postMessage({ kind: 'box', box: box[2] > box[0] ? box : [0, 0, 1, 1] });
}

/** job: { id, page, w, h, crop: [left, top, right, bottom] } */
async function draw(job) {
  const page = await doc.getPage(job.page);
  const v0 = page.getViewport({ scale: 1 });
  const [l, t, r] = job.crop;
  const scale = job.w / ((r - l) * v0.width);
  const v = page.getViewport({ scale, offsetX: -l * v0.width * scale, offsetY: -t * v0.height * scale });
  const c = new OffscreenCanvas(job.w, job.h);
  const g = c.getContext('2d', { alpha: false, willReadFrequently: true });
  g.fillStyle = '#fff';
  g.fillRect(0, 0, job.w, job.h);
  const t0 = performance.now();
  const task = page.render({ canvas: null, canvasContext: g, viewport: v });
  job.cancel = () => task.cancel();
  await task.promise;
  if (job.dropped) return;
  const strips = [];
  for (let y = 0; y < job.h; y += STRIP) {
    const d = g.getImageData(0, y, job.w, Math.min(STRIP, job.h - y)).data;
    strips.push(new Uint8Array(d.buffer));
  }
  c.width = c.height = 0;
  postMessage({ kind: 'page', id: job.id, page: job.page, w: job.w, h: job.h, strip: STRIP, strips, ms: performance.now() - t0 }, strips.map((s) => s.buffer));
}

/** The first page as a small picture. */
async function face(high) {
  const page = await doc.getPage(1), v = page.getViewport({ scale: high / page.getViewport({ scale: 1 }).height });
  const c = new OffscreenCanvas(Math.round(v.width), Math.round(v.height)), g = c.getContext('2d', { alpha: false });
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvas: null, canvasContext: g, viewport: v }).promise;
  postMessage({ kind: 'face', file: await c.convertToBlob({ type: 'image/webp', quality: 0.9 }) });
}

async function run() {
  if (busy) return;
  while (queue.length) {
    busy = queue.shift();
    try {
      await draw(busy);
    } catch (e) {
      if (!busy.dropped) postMessage({ kind: 'failed', id: busy.id, page: busy.page, why: String(e && e.message || e) });
    }
  }
  busy = null;
}

onmessage = async ({ data: m }) => {
  try {
    if (m.kind === 'open') await open(m.data);
    else if (m.kind === 'measure') await measure();
    else if (m.kind === 'face') await face(m.h);
    else if (m.kind === 'want') {
      // the pages wanted now, nearest first; whatever is no longer wanted is dropped
      const ids = new Set(m.jobs.map((j) => j.id));
      if (busy && !ids.has(busy.id)) {
        busy.dropped = true;
        if (busy.cancel) busy.cancel();
      }
      queue = m.jobs.filter((j) => !busy || busy.dropped || j.id !== busy.id);
      run();
    }
  } catch (e) {
    postMessage({ kind: 'error', name: e?.name, why: String((e && e.stack) || e) });
  }
};
