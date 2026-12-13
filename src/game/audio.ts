/** Procedural WebAudio sound. No asset files, works inside the APK WebView. */

type Ctx = AudioContext & { _unlocked?: boolean };

export class Sfx {
  private ctx: Ctx | null = null;
  private master: GainNode | null = null;
  private muted = false;
  private volume = 0.55;

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC() as Ctx;
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    this.master.connect(this.ctx.destination);
  }

  resume() {
    this.init();
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  isMuted() {
    return this.muted;
  }

  private now(): number {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  private tone(
    freq: number,
    dur: number,
    type: OscillatorType = 'sine',
    gain = 0.3,
    slideTo?: number,
  ) {
    if (!this.ctx || !this.master || this.muted) return;
    const t = this.now();
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.012, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private noise(dur: number, gain = 0.2, hp = 400, lp = 6000) {
    if (!this.ctx || !this.master || this.muted) return;
    const t = this.now();
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const hpf = this.ctx.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.value = hp;
    const lpf = this.ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.value = lp;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(hpf);
    hpf.connect(lpf);
    lpf.connect(g);
    g.connect(this.master);
    src.start(t);
  }

  deflect(chain = 0) {
    const base = 520 + Math.min(chain, 12) * 46;
    this.tone(base, 0.1, 'triangle', 0.22, base * 1.9);
    this.tone(base * 2, 0.06, 'sine', 0.1);
  }

  deflectBig() {
    this.tone(220, 0.18, 'square', 0.16, 660);
    this.noise(0.09, 0.12, 1200, 8000);
  }

  shoot() {
    this.tone(160, 0.09, 'sawtooth', 0.06, 110);
  }

  enemyHit() {
    this.noise(0.07, 0.14, 900, 7000);
  }

  explode() {
    this.noise(0.34, 0.3, 120, 4200);
    this.tone(90, 0.3, 'sine', 0.22, 34);
  }

  pickup() {
    this.tone(660, 0.08, 'sine', 0.18);
    setTimeout(() => this.tone(990, 0.12, 'sine', 0.16), 70);
  }

  damage() {
    this.tone(210, 0.34, 'sawtooth', 0.26, 60);
    this.noise(0.24, 0.22, 200, 2600);
  }

  bash() {
    this.tone(96, 0.22, 'square', 0.16, 48);
    this.noise(0.26, 0.18, 300, 3200);
  }

  nova() {
    this.tone(140, 0.6, 'sine', 0.24, 900);
    this.noise(0.5, 0.2, 500, 9000);
  }

  win() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => setTimeout(() => this.tone(n, 0.28, 'triangle', 0.2), i * 95));
  }

  lose() {
    const notes = [392, 311, 246, 174];
    notes.forEach((n, i) => setTimeout(() => this.tone(n, 0.34, 'sine', 0.22), i * 130));
  }

  boss() {
    this.tone(70, 1.1, 'sawtooth', 0.16, 55);
    this.tone(140, 1.1, 'sine', 0.08, 110);
  }

  click() {
    this.tone(880, 0.045, 'square', 0.08);
  }

  star(n: number) {
    const base = 660 + n * 220;
    this.tone(base, 0.18, 'triangle', 0.18);
  }
}

export const sfx = new Sfx();
