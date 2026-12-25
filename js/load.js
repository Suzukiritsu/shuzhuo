// Bringing things in without holding up the page: what has arrived is counted, and large pictures go to the graphics chip a
// strip at a time.
import * as THREE from '../vendor/three.module.js';

let parts = {}, done = {};
/** What the opening is made of, and the share of each part. */
export function plan(shares) { parts = shares; done = {}; }
/** How much of a part is there, 0 to 1. */
export function part(name, d = 1) {
  done[name] = Math.max(d, done[name] || 0);
  let all = 0, got = 0;
  for (const [n, w] of Object.entries(parts)) { all += w; got += w * (done[n] || 0); }
  if (all) globalThis.opening?.(got / all);
}

/** A file, as it comes. told(0…1) */
export async function bring(url, told) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url);
  const all = +r.headers.get('content-length') || 0;
  if (!told || !r.body) { const b = await r.blob(); told?.(1); return b; }
  const type = r.headers.get('content-type') || '', got = [], from = r.body.getReader();
  let n = 0;
  for (;;) {
    const { done, value } = await from.read();
    if (done) break;
    got.push(value); n += value.length;
    told(all ? Math.min(1, n / all) : 1 - Math.exp(-n / 5e5));
  }
  told(1);
  return new Blob(got, { type });
}

/** Lets the page draw before going on; a page nobody sees goes straight on. */
export const breath = () => document.hidden ? Promise.resolve() : new Promise((f) => { const t = setTimeout(f, 50); requestAnimationFrame(() => { clearTimeout(t); setTimeout(f, 0); }); });

/** A picture already on the graphics chip when it is handed over. */
export async function painting(renderer, blob, { anisotropy = 4, told } = {}) {
  const small = navigator.deviceMemory <= 4, how = { colorSpaceConversion: 'none' };
  let image = await createImageBitmap(blob, how);
  if (small) { const w = Math.round(image.width * 0.6); image.close(); image = await createImageBitmap(blob, { ...how, resizeWidth: w, resizeQuality: 'high' }); }
  const gl = renderer.getContext(), state = renderer.state, { width: w, height: h } = image, own = gl.createTexture(), rows = 256;
  const store = (k, v) => (state.pixelStorei ? state.pixelStorei(k, v) : gl.pixelStorei(k, v));
  state.activeTexture(gl.TEXTURE0); state.bindTexture(gl.TEXTURE_2D, own);
  gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(w, h))) + 1, gl.RGBA8, w, h);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const e = gl.getExtension('EXT_texture_filter_anisotropic');
  if (e) gl.texParameterf(gl.TEXTURE_2D, e.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(anisotropy, renderer.capabilities.getMaxAnisotropy()));
  for (let y = 0; y < h; y += rows) {
    state.activeTexture(gl.TEXTURE0); state.bindTexture(gl.TEXTURE_2D, own);
    store(gl.UNPACK_FLIP_Y_WEBGL, false); store(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); store(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); store(gl.UNPACK_ALIGNMENT, 4);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, w, Math.min(rows, h - y), gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    told?.((y + rows) / h);
    await breath();
  }
  state.activeTexture(gl.TEXTURE0); state.bindTexture(gl.TEXTURE_2D, own);
  gl.generateMipmap(gl.TEXTURE_2D);
  state.unbindTexture();
  image.close();
  const t = new THREE.ExternalTexture(own);
  t.addEventListener('dispose', () => gl.deleteTexture(own));
  await breath();
  return t;
}
