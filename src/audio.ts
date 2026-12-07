// Sound effects: the supplied ElevenLabs recordings (public/sfx/, several takes each, one
// picked at random) with tiny synthesized stand-ins while they load or if they can't.
// Also the quiet beach ambience loop. The AudioContext is only created after a tap or key press.

import { SFX_TAKES, type SfxName } from './sfx-list';

export type Sfx =
  | 'tap'
  | 'add'
  | 'ice'
  | 'remove'
  | 'blend'
  | 'ding'
  | 'coin'
  | 'oops'
  | 'greet'
  | 'cheer'
  | 'buy'
  | 'ready'
  | 'arrive'
  | 'partner'
  | 'pause'
  | 'equip';

const FILE: Record<Sfx, SfxName> = {
  tap: 'tap',
  add: 'fruit_drop',
  ice: 'ice_drop',
  remove: 'fruit_remove',
  blend: 'blend',
  ding: 'bell',
  coin: 'tip_coins',
  oops: 'oops',
  greet: 'greet',
  cheer: 'shift_complete',
  buy: 'buy',
  ready: 'drink_ready',
  arrive: 'customer_arrive',
  partner: 'partner_join',
  pause: 'pause',
  equip: 'equip',
};

/** Mix levels, so a button tap doesn't shout over the music. */
const LEVEL: Record<SfxName, number> = {
  tap: 0.45,
  fruit_drop: 0.75,
  ice_drop: 0.7,
  fruit_remove: 0.6,
  blend: 0.6,
  drink_ready: 0.6,
  customer_arrive: 0.45,
  greet: 0.65,
  tip_coins: 0.75,
  oops: 0.6,
  bell: 0.7,
  partner_join: 0.65,
  pause: 0.6,
  shift_complete: 0.8,
  buy: 0.75,
  equip: 0.7,
};

const LOAD_ORDER: SfxName[] = ['tap', 'fruit_drop', 'ice_drop', 'fruit_remove', 'blend', 'greet', 'tip_coins', 'oops', 'drink_ready', 'customer_arrive', 'bell', 'shift_complete', 'buy', 'equip', 'partner_join', 'pause'];

const base = () => `${import.meta.env.BASE_URL}sfx/`;

class Audio {
  private ctx: AudioContext | null = null;
  private unlocked = false;
  private loading = false;
  private buffers = new Map<SfxName, AudioBuffer[]>();
  private lastTake = new Map<SfxName, number>();
  private amb: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private ambBuffer: AudioBuffer | null = null;
  private ambWanted = false;
  private unlockListeners = new Set<() => void>();
  muted = false;

  /** The shared AudioContext (music plays through it too), once unlocked. */
  context(): AudioContext | null {
    return this.ctx;
  }

  onUnlock(fn: () => void) {
    this.unlockListeners.add(fn);
  }

  /** True once recordings for this sound are ready (used by tests). */
  hasSample(name: SfxName): boolean {
    return this.buffers.has(name);
  }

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
        void this.loadAll();
      }
    } catch {
      /* audio is best-effort */
    }
    this.unlockListeners.forEach((f) => f());
  }

  /** After the app comes back from the background (iOS suspends or "interrupts" audio). */
  wake(): void {
    if (this.ctx && this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
  }

  private async fetchBuffer(file: string): Promise<AudioBuffer | null> {
    try {
      const res = await fetch(base() + file);
      if (!res.ok) return null;
      const data = await res.arrayBuffer();
      return await new Promise<AudioBuffer>((resolve, reject) => this.ctx!.decodeAudioData(data, resolve, reject));
    } catch {
      return null;
    }
  }

  private async loadAll() {
    if (this.loading || !this.ctx) return;
    this.loading = true;
    for (const name of LOAD_ORDER) {
      const takes = await Promise.all(
        Array.from({ length: SFX_TAKES[name] }, (_, i) => this.fetchBuffer(`${name}-${i + 1}.mp3`)),
      );
      const ok = takes.filter((b): b is AudioBuffer => !!b);
      if (ok.length) this.buffers.set(name, ok);
    }
    this.ambBuffer = await this.fetchBuffer('amb_beach.mp3');
    if (this.ambWanted) this.ambience(true);
  }

  /** The quiet beach loop under shifts and decorating. Follows the sound mute. */
  ambience(on: boolean): void {
    this.ambWanted = on;
    const ctx = this.ctx;
    if (!ctx) return;
    if (on && !this.muted && this.ambBuffer && !this.amb) {
      const src = ctx.createBufferSource();
      src.buffer = this.ambBuffer;
      src.loop = true;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0.32, ctx.currentTime + 1.5);
      src.connect(gain).connect(ctx.destination);
      src.start();
      this.amb = { src, gain };
    } else if ((!on || this.muted) && this.amb) {
      const { src, gain } = this.amb;
      this.amb = null;
      gain.gain.cancelScheduledValues(ctx.currentTime);
      gain.gain.setValueAtTime(gain.gain.value, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 0.6);
      src.stop(ctx.currentTime + 0.7);
    }
  }

  setMuted(m: boolean) {
    this.muted = m;
    this.ambience(this.ambWanted);
  }

  private sample(name: SfxName): boolean {
    const list = this.buffers.get(name);
    const ctx = this.ctx;
    if (!list || !ctx) return false;
    // A random take, but never the same one twice in a row.
    let i = Math.floor(Math.random() * list.length);
    if (list.length > 1 && i === this.lastTake.get(name)) i = (i + 1) % list.length;
    this.lastTake.set(name, i);
    const src = ctx.createBufferSource();
    src.buffer = list[i];
    src.playbackRate.value = 0.97 + Math.random() * 0.06;
    const gain = ctx.createGain();
    gain.gain.value = LEVEL[name];
    src.connect(gain).connect(ctx.destination);
    src.start();
    return true;
  }

  // --- synthesized stand-ins ------------------------------------------------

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

  private synth(name: Sfx, pitch: number) {
    switch (name) {
      case 'tap':
      case 'equip':
        return this.tone(660, 0, 0.08, 'sine', 0.12);
      case 'add':
      case 'ice':
        return this.tone(520 + pitch * 60, 0, 0.12, 'triangle', 0.16, 700 + pitch * 60);
      case 'remove':
        return this.tone(500, 0, 0.12, 'triangle', 0.12, 330);
      case 'blend':
        return this.tone(110, 0, 1.2, 'sawtooth', 0.04, 160);
      case 'ding':
        this.tone(1320, 0, 0.5, 'sine', 0.16);
        return this.tone(1760, 0.08, 0.5, 'sine', 0.1);
      case 'coin':
        this.tone(988, 0, 0.12, 'square', 0.07);
        return this.tone(1319, 0.08, 0.3, 'square', 0.07);
      case 'oops':
      case 'pause':
        this.tone(440, 0, 0.16, 'triangle', 0.14);
        return this.tone(349, 0.14, 0.24, 'triangle', 0.14);
      case 'greet':
      case 'arrive':
      case 'partner':
        this.tone(587, 0, 0.12, 'triangle', 0.15);
        return this.tone(784, 0.1, 0.18, 'triangle', 0.15);
      case 'ready':
        return this.tone(1175, 0, 0.3, 'sine', 0.12, 1568);
      case 'cheer':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, i * 0.09, 0.3, 'triangle', 0.13));
        return;
      case 'buy':
        [784, 988, 1175].forEach((f, i) => this.tone(f, i * 0.07, 0.25, 'sine', 0.14));
        return;
    }
  }

  play(name: Sfx, pitch = 0): void {
    if (this.muted || !this.ctx) return;
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
    try {
      if (!this.sample(FILE[name])) this.synth(name, pitch);
    } catch {
      /* audio is best-effort */
    }
  }
}

export const audio = new Audio();
