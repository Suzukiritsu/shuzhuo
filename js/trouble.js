// What went wrong on a device, and how well it draws: one record for each device in the owner's own account, and nowhere else.
const seen = [], KEY = 'reading-room.device';
let rows = null, timer = 0, facts = {};
const id = (() => { try { let v = localStorage.getItem(KEY); if (!v) localStorage.setItem(KEY, (v = Math.random().toString(36).slice(2, 10))); return v; } catch { return 'unkept'; } })();
function send() {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    try {
      if (!window.claude?.use) return;
      rows ||= (await window.claude.use('db'))?.collection('trouble');
      await rows?.doc(id).set({ at: Date.now(), agent: navigator.userAgent, screen: [innerWidth, innerHeight, devicePixelRatio], ...facts, seen: seen.slice(-20) });
    } catch (e) { console.info('trouble', e.message); }
  }, 1500);
}
export function trouble(what, more = '') {
  const last = seen[seen.length - 1];
  if (last && last.what === what && Date.now() - last.at < 4000) { last.times = (last.times || 1) + 1; return; }
  seen.push({ at: Date.now(), what, more: String(more).slice(0, 300) });
  send();
}
export function fact(o) { Object.assign(facts, o); send(); }
addEventListener('error', (e) => trouble('error', `${e.message} ${e.filename?.split('/').pop()}:${e.lineno}`));
addEventListener('unhandledrejection', (e) => trouble('promise', e.reason?.stack || e.reason));
