// Phone and tablet niceties: no accidental zooming, screen stays awake during a shift,
// small vibrations on devices that support them, and "add to home screen" help.

import { audio } from './audio';

export function installTouchGuards(): void {
  // iOS Safari ignores user-scalable=no; block pinch zoom and double-tap zoom ourselves.
  const stop = (e: Event) => e.preventDefault();
  document.addEventListener('gesturestart', stop, { passive: false });
  document.addEventListener('dblclick', stop, { passive: false });
  // No long-press copy/share menus on the game itself (text fields still work).
  document.addEventListener('contextmenu', (e) => {
    if (!(e.target as HTMLElement).closest('input, textarea')) e.preventDefault();
  });
  // Two-finger touchmove zoom on older iOS versions.
  document.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length > 1) e.preventDefault();
    },
    { passive: false },
  );
}

/** Keeps the screen from dimming while a shift or co-op lobby is open (where supported). */
class Awake {
  private lock: { release(): Promise<void> } | null = null;
  private wanted = false;
  constructor() {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.wanted) void this.grab();
    });
  }
  private async grab() {
    const wl = (navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock;
    if (!wl || this.lock) return;
    try {
      this.lock = await wl.request('screen');
      (this.lock as unknown as EventTarget).addEventListener?.('release', () => (this.lock = null));
    } catch {
      this.lock = null;
    }
  }
  on() {
    this.wanted = true;
    void this.grab();
  }
  off() {
    this.wanted = false;
    const l = this.lock;
    this.lock = null;
    void l?.release().catch(() => {});
  }
}

export const awake = new Awake();

const PATTERNS = { tap: 8, coin: [12, 40, 12], oops: [30, 50, 30], bell: [20, 60, 20], done: [20, 40, 20, 40, 60] } as const;

/** A tiny buzz on phones that support it (Android). Off when sound is muted. */
export function haptic(kind: keyof typeof PATTERNS): void {
  if (audio.muted || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(PATTERNS[kind] as number | number[]);
  } catch {
    /* ignore */
  }
}

export function isStandalone(): boolean {
  return (
    matchMedia('(display-mode: standalone)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function isIos(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

// Android/Chrome lets us offer our own install button.
type InstallPrompt = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };
let deferred: InstallPrompt | null = null;
const installListeners = new Set<() => void>();
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferred = e as InstallPrompt;
  installListeners.forEach((f) => f());
});
window.addEventListener('appinstalled', () => {
  deferred = null;
  installListeners.forEach((f) => f());
});

export const install = {
  get canPrompt() {
    return !!deferred;
  },
  async prompt() {
    const d = deferred;
    if (!d) return;
    deferred = null;
    await d.prompt();
    installListeners.forEach((f) => f());
  },
  onChange(fn: () => void) {
    installListeners.add(fn);
    return () => installListeners.delete(fn);
  },
};

const TIP_KEY = 'capycafe.homeTipDismissed';
export function homeTipWanted(): boolean {
  if (isStandalone()) return false;
  try {
    if (localStorage.getItem(TIP_KEY)) return false;
  } catch {
    return false;
  }
  return isIos() || install.canPrompt;
}
export function dismissHomeTip(): void {
  try {
    localStorage.setItem(TIP_KEY, '1');
  } catch {
    /* ignore */
  }
}
