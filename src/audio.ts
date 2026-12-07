// Tiny synthesized sound effects (no audio files needed). The AudioContext is
// only created after the first tap or key press, as browsers require.

type Sfx = 'tap' | 'add' | 'remove' | 'blend' | 'ding' | 'coin' | 'oops' | 'greet' | 'cheer' | 'buy';

class Audio {
  private ctx: AudioContext | null = null;
  private unlocked = false;
  muted = false;

  /**
   * Call from user gesture handlers (tap, click, key). iOS only unlocks audio on the end of a
   * touch, so this is safe to call repeatedly: it creates, resumes and primes the context.
   */
  unlock(): void {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    try {
      if (!this.ctx) this.ctx = new Ctor();
      if (this.ctx.state !== 'running') void this.ctx.resume();
      if (!this.unlocked) {
        // Play one silent sample: older iOS needs a sound started inside the gesture.
        const buf = this.ctx.createBuffer(1, 1, 22050);
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.connect(this.ctx.destination);
        src.start(0);
        this.unlocked = true;
      }
    } catch {
      /* audio is best-effort */
    }
  }

  /** After the app comes back from the background (iOS suspends or "interrupts" audio). */
  wake(): void {
    if (this.ctx && this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
  }

  private tone(freq: number, start: number, dur: number, type: OscillatorType = 'triangle', vol = 0.18, slideTo?: number) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + start;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private noise(dur: number, vol = 0.08) {
    const ctx = this.ctx!;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 900;
    filter.Q.value = 0.8;
    const gain = ctx.createGain();
    gain.gain.value = vol;
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start();
  }

  play(name: Sfx, pitch = 0): void {
    if (this.muted || !this.ctx) return;
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
    try {
      switch (name) {
        case 'tap':
          return this.tone(660, 0, 0.08, 'sine', 0.12);
        case 'add':
          return this.tone(520 + pitch * 60, 0, 0.12, 'triangle', 0.16, 700 + pitch * 60);
        case 'remove':
          return this.tone(500, 0, 0.12, 'triangle', 0.12, 330);
        case 'blend':
          this.noise(1.2, 0.07);
          return this.tone(110, 0, 1.2, 'sawtooth', 0.04, 160);
        case 'ding':
          this.tone(1320, 0, 0.5, 'sine', 0.16);
          return this.tone(1760, 0.08, 0.5, 'sine', 0.1);
        case 'coin':
          this.tone(988, 0, 0.12, 'square', 0.07);
          return this.tone(1319, 0.08, 0.3, 'square', 0.07);
        case 'oops':
          this.tone(440, 0, 0.16, 'triangle', 0.14);
          return this.tone(349, 0.14, 0.24, 'triangle', 0.14);
        case 'greet':
          this.tone(587, 0, 0.12, 'triangle', 0.15);
          return this.tone(784, 0.1, 0.18, 'triangle', 0.15);
        case 'cheer':
          [523, 659, 784, 1047].forEach((f, i) => this.tone(f, i * 0.09, 0.3, 'triangle', 0.13));
          return;
        case 'buy':
          [784, 988, 1175].forEach((f, i) => this.tone(f, i * 0.07, 0.25, 'sine', 0.14));
          return;
      }
    } catch {
      /* audio is best-effort */
    }
  }
}

export const audio = new Audio();
