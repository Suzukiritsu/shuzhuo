// Paper, made on the spot. Nothing plays until the reader has touched the page once.
export class Sound {
  constructor() {
    this.on = false;
  }
  build() {
    const c = (this.c = new (window.AudioContext || window.webkitAudioContext)());
    this.out = c.createGain();
    this.out.gain.value = 0;
    this.out.connect(c.destination);
    // paper: fine crackle inside a rush of air
    const n = c.sampleRate, p = (this.paper = c.createBuffer(1, n, c.sampleRate)), d = p.getChannelData(0);
    let hold = 0;
    for (let i = 0; i < n; i++) {
      if (Math.random() < 0.004) hold = 0.5 + Math.random();
      hold *= 0.995;
      d[i] = (Math.random() * 2 - 1) * (0.22 + hold * 0.5);
    }
  }
  start(on) {
    try {
      if (on && !this.c) this.build();
      this.on = on;
      if (!this.c) return;
      if (on) this.c.resume();
      this.out.gain.cancelScheduledValues(0);
      this.out.gain.setTargetAtTime(on ? 0.55 : 0, this.c.currentTime, 0.5);
    } catch (e) { console.info('sound', e.message); }
  }
  rest(hidden) {
    if (this.c) hidden || !this.on ? this.c.suspend() : this.c.resume();
  }
  sweep(gain, from, to, long) {
    if (!this.on || !this.c) return;
    const c = this.c, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.paper;
    f.type = 'bandpass'; f.Q.value = 0.7;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + long);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + long * 0.4);
    g.gain.exponentialRampToValueAtTime(0.0005, t + long);
    s.connect(f).connect(g).connect(this.out);
    s.start(t, Math.random() * 0.4, long);
  }
  turn(k = 1) { this.sweep(0.16 * k, 1500 + Math.random() * 400, 4200, 0.42); }
  /** The switch of the lamp: two small knocks. */
  click() {
    if (!this.on || !this.c) return;
    for (const [at, f, k] of [[0, 2600, 0.16], [0.045, 1700, 0.10]]) {
      const c = this.c, t = c.currentTime + at, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain();
      s.buffer = this.paper; b.type = 'bandpass'; b.Q.value = 5; b.frequency.value = f;
      g.gain.setValueAtTime(k, t); g.gain.exponentialRampToValueAtTime(0.0004, t + 0.03);
      s.connect(b).connect(g).connect(this.out); s.start(t, Math.random() * 0.5, 0.04);
    }
  }
  land() { this.sweep(0.07, 900, 420, 0.13); }
}
