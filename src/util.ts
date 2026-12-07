/** Absolute URL for a file in public/assets (absolute so it also works inside CSS variables). */
export function asset(file: string): string {
  return new URL(`${import.meta.env.BASE_URL}assets/${file}`, document.baseURI).href;
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function esc(value: unknown): string {
  return String(value).replace(/[&<>"']/g, (c) => ESC[c]);
}

export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function uid(prefix = ''): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return prefix + [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Replace an element's HTML only when it changed, keeping keyboard focus where it was. */
export function patch(el: HTMLElement, html: string): boolean {
  if ((el as HTMLElement & { _html?: string })._html === html) return false;
  const active = document.activeElement as HTMLElement | null;
  const key = active && el.contains(active) ? active.dataset.key : undefined;
  el.innerHTML = html;
  (el as HTMLElement & { _html?: string })._html = html;
  if (key) {
    const again = el.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);
    again?.focus({ preventScroll: true });
  }
  return true;
}

export function formatCountdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
