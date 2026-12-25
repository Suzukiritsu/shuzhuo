// The books: a few that came with the room and the ones the reader has brought. A brought book is kept on this device.
import { idb } from './keep.js';
import { firstLook } from './binder.js';

const BOX = [0.118, 0.043, 0.882, 0.95];
// What lies on the desk before the reader has brought anything. It can be bound anew or taken away like the reader's own.
const GIVEN = [
  { id: 'own-c02deed80465e2f1', web: 'samples/axler-measure.pdf', title: 'Measure, Integration & Real Analysis', note: 'Sheldon Axler', aspect: 0.589622641509434, box: [0.0564972, 0.0333333, 0.9435028, 0.9666667], cloth: 'slate', drawing: 'steps', size: 3476952, pages: 426, start: 160 },
  { id: 'own-5c43ea0bf4ec190b', web: 'samples/milne-galois.pdf', title: 'Fields and Galois Theory', note: 'J. S. Milne', aspect: 0.6372549019607844, box: [0.0785340, 0.0066667, 0.9790576, 0.99], cloth: 'plum', drawing: 'roots', size: 1853550, pages: 144, start: 42 },
  { id: 'own-bf61abf94567715f', web: 'samples/axler-linear-algebra.pdf', title: 'Linear Algebra Done Right', note: 'Sheldon Axler', aspect: 0.589622641509434, box: [0.0508475, 0.0333333, 0.9435028, 0.9566667], cloth: 'oat', drawing: 'flow', size: 2795269, pages: 404 },
  { id: 'own-b8bac872423413a1', web: 'samples/cevher-generalization.pdf', title: 'Generalization in Deep Learning', note: 'Volkan Cevher', aspect: 1.777777342249469, box: [0.0187617, 0.06, 0.9774859, 0.9933333], cloth: 'ochre', drawing: 'tree', size: 6423029, pages: 98, start: 32, kind: 'paper' },
  { id: 'own-78ea994f611d080a', web: 'samples/mit-18102-a6.pdf', title: 'Assignment 6', note: 'Casey Rodriguez', aspect: 0.7727272727272727, box: [0.1163793, 0.0466667, 0.8836207, 0.95], cloth: 'plum', drawing: 'rings', size: 181924, pages: 3, kind: 'paper' },
  { id: 'own-228055a089d8bc8c', web: 'samples/mit-18103-ps3.pdf', title: 'Problem Set 3', note: 'David Jerison', aspect: 0.7070709950231028, box: [0.1037736, 0.07, 0.9103774, 0.5733333], cloth: 'oat', drawing: 'roots', size: 104130, pages: 2, kind: 'paper' },
];
const LEFT = 'reading-room.given'; // given ones that were taken away or changed: id → what was changed, or 0
const MOST = 32 * 1024 * 1024; // the account takes no larger file
const SEEN = 'reading-room.places';

const run = async (mode, f) => {
  const db = await idb();
  return new Promise((yes, no) => { const t = db.transaction('books', mode), r = f(t.objectStore('books')); t.oncomplete = () => yes(r?.result); t.onerror = t.onabort = () => no(t.error); });
};
const plain = (b) => { const { file, ...rest } = b; return rest; };

export class Library {
  /** changed(): books have come or gone, or a place was moved from another device. */
  constructor(changed) {
    this.changed = changed;
    try { this.left = JSON.parse(localStorage.getItem(LEFT)) || {}; } catch { this.left = {}; }
    this.books = GIVEN.filter((b) => this.left[b.id] !== 0).map((b) => ({ ...b, ...this.left[b.id], at: 1 }));
    try { this.places = JSON.parse(localStorage.getItem(SEEN)) || {}; } catch { this.places = {}; }
  }
  get(id) { return this.books.find((b) => b.id === id); }

  async load() {
    try { for (const b of await run('readonly', (s) => s.getAll())) if (!this.get(b.id)) this.books.push({ ...plain(b), here: true }); } catch (e) { console.warn('no store on this device', e); }
    this.join().catch((e) => console.warn('account', e));
  }

  /** The book's file, as bytes. */
  async data(b) {
    if (b.web) { const r = await fetch(b.web); if (!r.ok) throw new Error(`${r.status}`); return r.arrayBuffer(); }
    const kept = await run('readonly', (s) => s.get(b.id)).catch(() => null);
    if (kept?.file) return kept.file.arrayBuffer();
    if (!b.asset) throw new Error('missing');
    const r = await fetch(`/_blob/${b.asset}`);
    if (!r.ok) throw new Error(`${r.status}`);
    const file = await r.blob();
    run('readwrite', (s) => s.put({ ...plain(b), file })).then(() => (b.here = true), (e) => console.warn(e));
    return file.arrayBuffer();
  }

  /** → the book; the same file is never taken twice. */
  async add(file) {
    const bytes = await file.arrayBuffer();
    if (!new TextDecoder('latin1').decode(bytes.slice(0, 1024)).includes('%PDF-')) throw new Error('not a pdf');
    const id = `own-${[...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].slice(0, 8).map((x) => x.toString(16).padStart(2, '0')).join('')}`;
    const old = this.get(id);
    if (old) return old;
    const title = file.name.replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').replace(/\s*\((?:z-?lib|1lib|z-library)[^)]*\)/gi, '').replace(/\s+/g, ' ').trim() || 'PDF';
    const b = { id, title, note: '', aspect: 0.707, box: BOX, ...firstLook(id, this.books), size: file.size, at: Date.now() };
    await run('readwrite', (s) => s.put({ ...b, file: new Blob([bytes], { type: 'application/pdf' }) }));
    navigator.storage?.persist?.().catch(() => {}); // so that the browser does not clear it when room is short
    b.here = true;
    this.books.push(b);
    this.send(b);
    return b;
  }
  /** Something about a brought book has changed: its name, its look, its measure. */
  async change(b, what) {
    Object.assign(b, what);
    if (b.web) { Object.assign((this.left[b.id] ||= {}), what); this.note(); return; }
    b.at = Date.now();
    clearTimeout(this._t);
    await run('readwrite', (s) => { const q = s.get(b.id); q.onsuccess = () => q.result && s.put({ ...q.result, ...plain(b) }); }).catch((e) => console.warn(e));
    this._t = setTimeout(() => this.send(b), 900);
  }
  async remove(b) {
    this.books = this.books.filter((k) => k !== b);
    if (b.web) { this.left[b.id] = 0; this.note(); return; }
    await run('readwrite', (s) => s.delete(b.id)).catch((e) => console.warn(e));
    if (this.rows) { await this.rows.doc(b.id).set({ id: b.id, gone: true, at: Date.now() }); if (b.asset) await this.assets?.delete(b.asset); }
  }
  note() { try { localStorage.setItem(LEFT, JSON.stringify(this.left)); } catch {} }
  /** Where a brought book is kept: account, sending, large, local. */
  state(b) { return b.asset ? 'account' : b.sending ? 'sending' : b.size > MOST ? 'large' : 'local'; }

  async send(b) {
    if (!this.rows || b.sending || !this.get(b.id)) return;
    try {
      if (!b.asset) {
        if (!this.assets || b.size > MOST) return;
        b.sending = true; this.changed();
        const file = (await run('readonly', (s) => s.get(b.id)))?.file;
        if (file) b.asset = (await this.assets.upload(file)).id;
        await run('readwrite', (s) => { const q = s.get(b.id); q.onsuccess = () => q.result && s.put({ ...q.result, asset: b.asset }); });
      }
      const { here, sending, ...row } = plain(b);
      await this.rows.doc(b.id).set(row);
    } catch (e) { console.warn('account', e); } finally { b.sending = false; this.changed(); }
  }

  // ------------------------------------------------------------ where the reader is in each book
  place(id) { return this.places[id]?.page || this.get(id)?.start || 1; }
  seen(id, page) {
    if (this.place(id) === page) return;
    this.places[id] = { page, at: Date.now() };
    try { localStorage.setItem(SEEN, JSON.stringify(this.places)); } catch {}
    clearTimeout(this._p);
    this._p = setTimeout(() => this.tell(id), 2500);
  }
  tell(id) { this.spots?.doc(id).set({ id, ...this.places[id] }).catch((e) => console.warn('account', e)); }

  async join() {
    if (!window.claude?.use) return;
    const [db, assets] = await Promise.all([window.claude.use('db'), window.claude.use('assets')]);
    if (!db) return;
    this.assets = assets;
    this.rows = db.collection('books');
    this.spots = db.collection('places');
    let first = true;
    this.rows.onSnapshot((snap) => {
      for (const d of snap.docs) {
        const v = d.data(), b = this.get(v.id);
        if (v.gone) { if (b && !(b.at > v.at)) { this.books = this.books.filter((k) => k !== b); run('readwrite', (s) => s.delete(v.id)).catch(() => {}); } }
        else if (!b) this.books.push({ ...v });
        else if (v.at > b.at) Object.assign(b, v);
      }
      if (first && !snap.metadata?.fromCache) { first = false; for (const b of this.books) if (!b.src && !snap.docs.some((d) => d.data().id === b.id && d.data().at >= b.at)) this.send(b); }
      this.changed();
    }, (e) => console.warn('account', e));
    this.spots.onSnapshot((snap) => {
      for (const d of snap.docs) { const v = d.data(); if (v.at > (this.places[v.id]?.at || 0)) this.places[v.id] = { page: v.page, at: v.at }; }
      this.changed();
    }, (e) => console.warn('account', e));
  }
}
