/** Short sounds synthesised with the Web Audio API. No files, no licences. */

type SoundName = 'place' | 'remove' | 'error' | 'click' | 'dayEnd' | 'cash' | 'warn' | 'win';

const MUTE_KEY = 'ciaw.muted';

class AudioBus {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  muted = localStorage.getItem(MUTE_KEY) === '1';

  /** Browsers only allow audio after a gesture, so the context is made on first use. */
  private ensure(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.22;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0');
    return this.muted;
  }

  private blip(
    freq: number,
    dur: number,
    type: OscillatorType,
    gain = 1,
    slideTo?: number,
    delay = 0,
  ): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  private noise(dur: number, gain = 0.5): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const frames = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < frames; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / frames) ** 2;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = gain;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1400;
    src.connect(filter).connect(g).connect(this.master);
    src.start();
  }

  play(name: SoundName): void {
    switch (name) {
      case 'place':
        this.blip(520, 0.09, 'triangle', 0.6, 740);
        this.blip(880, 0.06, 'sine', 0.22, undefined, 0.04);
        break;
      case 'remove':
        this.noise(0.18, 0.35);
        this.blip(300, 0.1, 'sine', 0.3, 150);
        break;
      case 'error':
        this.blip(150, 0.13, 'square', 0.22, 110);
        break;
      case 'click':
        this.blip(660, 0.04, 'sine', 0.2);
        break;
      case 'cash':
        this.blip(740, 0.07, 'sine', 0.3);
        this.blip(988, 0.09, 'sine', 0.25, undefined, 0.06);
        break;
      case 'warn':
        this.blip(320, 0.14, 'sawtooth', 0.18, 240);
        break;
      case 'dayEnd':
        [392, 523, 659].forEach((f, i) => this.blip(f, 0.3, 'sine', 0.26, undefined, i * 0.08));
        break;
      case 'win':
        [523, 659, 784, 1047].forEach((f, i) => this.blip(f, 0.34, 'triangle', 0.26, undefined, i * 0.1));
        break;
    }
  }
}

export const audio = new AudioBus();
