// Background music: the supplied Suno songs, one per screen, cross-faded.
// One <audio> element is reused for every song: iOS only lets an element play sound after a
// tap, so swapping its source keeps music working when the screen changes later.
// It plays through the shared AudioContext so the volume works on iPhone too.

import { audio } from './audio';

export type Track = 'theme' | 'shift' | 'decorate' | 'lobby';

const LEVEL: Record<Track, number> = { theme: 0.55, shift: 0.32, decorate: 0.42, lobby: 0.42 };

class Music {
  private el: HTMLAudioElement | null = null;
  private gain: GainNode | null = null;
  private current: Track | null = null;
  private wanted: Track | null = null;
  private enabled = true;
  private switching = 0;

  constructor() {
    audio.onUnlock(() => this.sync());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.el?.pause();
      else this.sync(true);
    });
  }

  get on() {
    return this.enabled;
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    this.sync();
  }

  /** Which song this screen wants (null for silence). */
  want(track: Track | null) {
    this.wanted = track;
    this.sync();
  }

  private ensure(): boolean {
    if (this.el) return true;
    const ctx = audio.context();
    if (!ctx) return false; // not unlocked by a tap yet
    const el = new Audio();
    el.loop = true;
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    this.el = el;
    try {
      this.gain = ctx.createGain();
      this.gain.gain.value = 0;
      ctx.createMediaElementSource(el).connect(this.gain).connect(ctx.destination);
    } catch {
      this.gain = null; // fall back to the element's own volume
      el.volume = 0;
    }
    return true;
  }

  private ramp(to: number, seconds: number) {
    const ctx = audio.context();
    if (this.gain && ctx) {
      const g = this.gain.gain;
      g.cancelScheduledValues(ctx.currentTime);
      g.setValueAtTime(g.value, ctx.currentTime);
      g.linearRampToValueAtTime(to, ctx.currentTime + seconds);
    } else if (this.el) {
      this.el.volume = Math.max(0, Math.min(1, to));
    }
  }

  private sync(resume = false) {
    const target = this.enabled ? this.wanted : null;
    if (!this.ensure()) return;
    const el = this.el!;
    if (target === this.current) {
      if (target && (el.paused || resume) && document.visibilityState === 'visible') void el.play().catch(() => {});
      return;
    }
    const token = ++this.switching;
    const was = this.current;
    this.current = target;
    this.ramp(0, was ? 0.5 : 0.01);
    window.setTimeout(
      () => {
        if (token !== this.switching) return;
        if (!target) {
          el.pause();
          return;
        }
        el.src = `${import.meta.env.BASE_URL}music/${target}.mp3`;
        el.currentTime = 0;
        void el.play().catch(() => {});
        this.ramp(LEVEL[target], 1.2);
      },
      was ? 520 : 0,
    );
  }
}

export const music = new Music();
