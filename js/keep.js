// Where handwriting is kept: at once on this device, and a moment later in the owner's account, so that every device has it.
// One record for each page of a book: { at, s: strokes }. The newer record wins, page by page.

let opened = null;
/** The store on this device: ink by page, the books the reader has brought, and the first pages of the papers. */
export const idb = () => (opened ||= new Promise((yes, no) => {
  const r = indexedDB.open('reading-room', 3);
  r.onupgradeneeded = () => {
    for (const n of ['ink', 'books', 'faces']) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, n === 'books' ? { keyPath: 'id' } : undefined);
  };
  r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opened = null; }; yes(r.result); };
  r.onerror = () => { opened = null; no(r.error); };
}));

const Q = 30000; // points are kept as whole numbers; one unit is the height of the page

export function pack(list) {
  return list.map(({ color, wide, p }) => {
    const n = new Int16Array(p.length);
    for (let i = 0; i < p.length; i++) n[i] = Math.max(-32768, Math.min(32767, Math.round(p[i] * Q)));
    const b = new Uint8Array(n.buffer);
    let t = '';
    for (let i = 0; i < b.length; i += 4096) t += String.fromCharCode(...b.subarray(i, i + 4096));
    return { c: color, w: wide ? 1 : 0, p: btoa(t) };
  });
}
export function unpack(list) {
  return list.map(({ c, w, p }) => {
    const n = new Int16Array(Uint8Array.from(atob(p), (x) => x.charCodeAt(0)).buffer);
    return { color: c, wide: !!w, p: Float32Array.from(n, (v) => v / Q) };
  });
}

export class Keep {
  /** got(page, strokes): a newer record has come from another device. told(state): local | saving | saved | failed */
  constructor(book, { got, told }) {
    Object.assign(this, { book, got, told });
    this.at = new Map(); // page → when it was last written
    this.owed = new Map(); // page → strokes the account does not have yet
    this.id = book.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  }

  async load() {
    const out = new Map();
    try {
      const db = await idb();
      await new Promise((yes, no) => {
        const r = db.transaction('ink').objectStore('ink').openCursor(IDBKeyRange.bound(`${this.id}|`, `${this.id}|\uffff`));
        r.onsuccess = () => {
          const c = r.result;
          if (!c) return yes();
          const page = +c.key.split('|')[1];
          this.at.set(page, c.value.at);
          out.set(page, c.value.s);
          c.continue();
        };
        r.onerror = () => no(r.error);
      });
      this.local = true;
      navigator.storage?.persist?.().catch(() => {});
    } catch (e) { console.warn('no store on this device', e); }
    this.join(new Map(out)).catch((e) => { console.warn('account', e); this.say(); });
    return out;
  }

  /** The account, when the page is opened from claude.ai. */
  async join(mine) {
    this.say();
    if (!window.claude?.use) return;
    const db = await window.claude.use('db');
    if (!db) return;
    this.rows = db.collection('ink');
    let first = true;
    if (this.shut) return;
    this.off = this.rows.where('book', '==', this.id).onSnapshot((snap) => {
      const there = new Map();
      for (const d of snap.docs) {
        const v = d.data();
        there.set(v.page, v.at);
        if (v.at <= (this.at.get(v.page) || 0)) continue;
        this.at.set(v.page, v.at);
        const s = unpack(v.s);
        this.put(v.page, { at: v.at, s });
        this.got(v.page, s);
      }
      if (first && !snap.metadata?.fromCache) {
        first = false;
        this.joined = true;
        for (const [page, s] of mine) if ((this.at.get(page) || 0) > (there.get(page) || 0) && !this.owed.has(page)) this.owed.set(page, s);
        this.push();
      }
    }, (e) => { console.warn('account', e); this.failed = true; this.say(); });
  }

  async put(page, v) {
    const db = await idb();
    return new Promise((yes, no) => {
      const t = db.transaction('ink', 'readwrite', { durability: 'strict' });
      t.objectStore('ink').put(v, `${this.id}|${page}`);
      t.oncomplete = yes;
      t.onerror = t.onabort = () => no(t.error);
    });
  }

  async save(page, strokes) {
    const at = Date.now();
    this.at.set(page, at);
    this.owed.set(page, strokes);
    this.say();
    try { await this.put(page, { at, s: strokes }); this.local = true; } catch (e) { console.warn(e); this.local = false; }
    clearTimeout(this.pushT);
    this.pushT = setTimeout(() => this.push(), 1200);
    this.say();
  }

  async push() {
    clearTimeout(this.pushT);
    if (!this.joined || this.busy) return;
    this.busy = true;
    this.failed = false;
    this.say();
    for (const [page, s] of [...this.owed]) {
      try {
        await this.rows.doc(`${this.id}-p${page}`).set({ book: this.id, page, at: this.at.get(page), s: pack(s) });
        if (this.owed.get(page) === s) this.owed.delete(page);
      } catch (e) { console.warn('account', e); this.failed = true; break; }
    }
    this.busy = false;
    this.say();
    if (this.owed.size) this.pushT = setTimeout(() => this.push(), this.failed ? 15000 : 1200);
  }

  /** The book is put away: what is owed is sent, news of it no longer matters. */
  async close() {
    this.shut = true;
    this.off?.();
    await this.push();
    clearTimeout(this.pushT);
  }

  say() {
    if (this.shut) return;
    this.told(this.joined ? (this.failed ? 'failed' : this.owed.size ? 'saving' : 'saved') : this.local === false ? 'failed' : 'local');
  }
}
