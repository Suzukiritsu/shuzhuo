// The pages as pictures on the graphics chip: asked for from the worker, sent up in strips, kept while they are near.
import * as THREE from '../vendor/three.module.js';

export class Pages {
  constructor(renderer, changed) {
    this.renderer = renderer;
    this.gl = renderer.getContext();
    this.changed = changed;
    this.count = 1;
    this.kept = new Map(); // key → { page, texture, fade, ready, strips }
    this.now = new Map(); // page → the best picture there is
    this.size = null;
    this.tint = new THREE.Color(1.0, 0.972, 0.915);
    this.blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    this.blank.needsUpdate = true;
    this.worker = new Worker(new URL('./pages.worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e) => this.heard(e.data);
    this.worker.onerror = (e) => console.error('pages worker', e.message, e.filename, e.lineno);
    this.wait = {};
    this.ms = [];
  }

  ask(kind, rest = {}, move = []) {
    return new Promise((yes, no) => {
      this.wait[kind === 'measure' ? 'box' : kind] = yes;
      this.wait.error = no;
      this.worker.postMessage({ kind, ...rest }, move);
    });
  }

  /** Another book. what: { aspect, box } when they are known from before. */
  async open(data, what = {}) {
    this.epoch = (this.epoch || 0) + 1;
    this.worker.postMessage({ kind: 'want', jobs: [] });
    for (const id of [...this.kept.keys()]) this.drop(id);
    this.keep = new Set();
    const r = await this.ask('open', { data }, [data]);
    this.count = r.pages;
    this.aspect = r.width / r.height;
    this.title = r.title;
    this.box = what.box || (await this.ask('measure')).box;
    return r;
  }

  heard(m) {
    if (m.kind === 'page') return this.arrived(m);
    if (m.kind === 'failed') return console.warn('page', m.page, m.why);
    if (this.wait[m.kind]) this.wait[m.kind](m.kind === 'error' ? Object.assign(new Error(m.why), { name: m.name || 'Error' }) : m);
  }

  key(page) {
    const s = this.size;
    return `${this.epoch}/${page}:${s.w}x${s.h}:${s.cut(page).map((v) => v.toFixed(4))}`;
  }

  /** Ask for these pages at this size. size: { w, h, cut(page): the part of the page that is shown } */
  want(pages, size) {
    this.size = size;
    const jobs = [];
    const keep = new Set();
    for (const p of pages) {
      const id = this.key(p);
      keep.add(id);
      if (!this.kept.has(id)) jobs.push({ id, page: p, w: size.w, h: size.h, crop: size.cut(p) });
      else if (this.kept.get(id).ready) this.now.set(p, this.kept.get(id));
    }
    const near = new Set(pages);
    for (const [id, t] of this.kept)
      if (!keep.has(id) && (!near.has(t.page) || (this.now.get(t.page) !== t))) this.drop(id);
    this.keep = keep;
    this.worker.postMessage({ kind: 'want', jobs });
  }

  drop(id) {
    const t = this.kept.get(id);
    this.kept.delete(id);
    if (this.now.get(t.page) === t) this.now.delete(t.page);
    this.renderer.state.unbindTexture();
    this.gl.deleteTexture(t.name);
  }

  arrived(m) {
    if (this.kept.has(m.id) || (this.keep && !this.keep.has(m.id))) return;
    const gl = this.gl;
    const name = gl.createTexture();
    this.renderer.state.activeTexture(gl.TEXTURE0);
    this.renderer.state.bindTexture(gl.TEXTURE_2D, name);
    const levels = Math.floor(Math.log2(Math.max(m.w, m.h))) + 1;
    gl.texStorage2D(gl.TEXTURE_2D, levels, gl.SRGB8_ALPHA8, m.w, m.h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const ext = this.renderer.extensions.get('EXT_texture_filter_anisotropic');
    if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    this.ms.push(m.ms);
    this.kept.set(m.id, { page: m.page, name, texture: new THREE.ExternalTexture(name), w: m.w, h: m.h, strip: m.strip, strips: m.strips, sent: 0, ready: false, fade: 0 });
    this.changed();
  }

  /** Send some strips up. → true while there are more, or a page is still fading in. */
  send(most) {
    const gl = this.gl;
    let more = false;
    for (const t of this.kept.values()) {
      if (!t.strips) continue;
      if (most <= 0) return true;
      this.renderer.state.activeTexture(gl.TEXTURE0);
      this.renderer.state.bindTexture(gl.TEXTURE_2D, t.name);
      const store = this.renderer.state.pixelStorei ? (a, b) => this.renderer.state.pixelStorei(a, b) : (a, b) => gl.pixelStorei(a, b);
      store(gl.UNPACK_FLIP_Y_WEBGL, false);
      store(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      store(gl.UNPACK_ALIGNMENT, 4);
      while (most > 0 && t.sent < t.strips.length) {
        const y = t.sent * t.strip, s = t.strips[t.sent];
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, t.w, s.length / (4 * t.w), gl.RGBA, gl.UNSIGNED_BYTE, s);
        t.strips[t.sent++] = null;
        most--;
      }
      if (t.sent === t.strips.length) {
        gl.generateMipmap(gl.TEXTURE_2D);
        t.strips = null;
        t.ready = true;
        const was = this.now.get(t.page);
        t.fade = was ? 1 : 0;
        this.now.set(t.page, t);
        if (was && was !== t) for (const [id, q] of this.kept) if (q === was) this.drop(id);
        if (this.now.get(t.page) !== t) this.now.set(t.page, t);
      }
      more = true;
    }
    return more;
  }

  fade(dt) {
    let on = false;
    for (const t of this.now.values())
      if (t.fade < 1) {
        t.fade = Math.min(1, t.fade + dt / 0.12);
        on = true;
      }
    return on;
  }

  get(page) {
    return this.now.get(page);
  }
}
