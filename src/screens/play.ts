// The shift screen: café scene with customers, the Blender station and the Counter station.
// Solo shows both stations behind two big tabs; co-op shows only your own station.

import { CUSTOMERS, INGREDIENTS, INGREDIENT_IDS, RECIPES, type IngredientId } from '../../shared/data';
import {
  BLEND_MS,
  applyAction,
  patienceLeft,
  stationStatus,
  stationWork,
  visibleOrders,
  type GameAction,
  type GameEvent,
  type Order,
  type RuleError,
  type ShiftState,
  type Station,
} from '../../shared/rules';
import { reviewLine } from '../../shared/shop';
import type { App, Screen } from '../app';
import { avatar, bellIcon, blenderIcon, cafeScene, coinIcon, counterIcon, cupIcon, ingredientIcon } from '../art';
import { audio } from '../audio';
import { awake, haptic } from '../mobile';
import type { PlaySession, SessionChange } from '../session';
import { esc, formatCountdown, patch, prefersReducedMotion } from '../util';

interface Guide {
  text: string;
  target: string;
}

const STATION_LABEL: Record<Station, string> = { blender: 'Blender', counter: 'Counter' };

export class PlayScreen implements Screen {
  el = document.createElement('div');
  music = 'shift' as const;
  ambience = true;
  private readyDrinks = new Set<string>();
  private wasPaused = false;
  private tab: Station;
  private selectedDrink: string | null = null;
  private hint: { text: string; tone: 'info' | 'oops' | 'yay' } | null = null;
  private hintTimer: number | undefined;
  private blendAnim: { color: string; until: number } | null = null;
  private bellFlash: { orderId: string; until: number } | null = null;
  private optimistic: ShiftState | null = null;
  private slots = new Map<string, number>();
  private seen = new Set<string>();
  private lastRects = new Map<string, DOMRect>();
  private ticker: number | undefined;
  private unsub: () => void;
  private ending = false;
  private r: Record<'top' | 'scene' | 'coach' | 'station' | 'tabs' | 'overlay', HTMLElement>;
  private fx: HTMLElement;

  constructor(
    private app: App,
    private session: PlaySession,
    private opts: { onShiftEnd?: () => void; onLeave: () => void },
  ) {
    // Solo starts at the Counter, where the first customer is greeted.
    this.tab = session.mode === 'online' ? (session.myStations()[0] ?? 'counter') : 'counter';
    this.el.className = 'screen play';
    this.el.innerHTML = `
      <header class="play-top" data-r="top"></header>
      <section class="scene" data-r="scene" aria-label="Café"></section>
      <section class="station-wrap">
        <div class="coach-slot" data-r="coach" aria-live="polite"></div>
        <div class="station" data-r="station"></div>
      </section>
      <nav class="tabs" data-r="tabs" aria-label="Stations"></nav>
      <div class="overlay-slot" data-r="overlay"></div>
      <div class="fx-layer" aria-hidden="true"></div>`;
    const q = (n: string) => this.el.querySelector<HTMLElement>(`[data-r="${n}"]`)!;
    this.r = { top: q('top'), scene: q('scene'), coach: q('coach'), station: q('station'), tabs: q('tabs'), overlay: q('overlay') };
    this.fx = this.el.querySelector('.fx-layer')!;
    if (session.mode === 'online') this.el.classList.add('is-online');
    this.el.addEventListener('click', this.onClick);
    this.el.addEventListener('pointerdown', this.onPointerDown);
    this.unsub = session.subscribe(this.onChange);
    this.ticker = window.setInterval(() => this.tick(), 200);
    document.addEventListener('visibilitychange', this.onHidden);
    if (session.shift().mode === 'shop') this.el.classList.add('is-shop');
  }

  mount() {
    awake.on();
    this.render();
    this.el.querySelector<HTMLElement>('.customer-btn, .ticket, .ing')?.focus({ preventScroll: true });
  }

  private onHidden = () => {
    // Customers wait while you're away from a solo shop shift.
    if (document.visibilityState === 'hidden' && this.session.canPause) this.session.pause();
  };

  destroy() {
    document.removeEventListener('visibilitychange', this.onHidden);
    awake.off();
    window.clearInterval(this.ticker);
    window.clearTimeout(this.hintTimer);
    this.unsub();
    this.session.destroy();
  }

  // -------------------------------------------------------------------------
  // State helpers

  private shift(): ShiftState {
    return this.optimistic ?? this.session.shift();
  }

  private stations(): Station[] {
    return this.session.myStations();
  }

  private ownsBoth() {
    return this.stations().length === 2;
  }

  private actor() {
    return this.ownsBoth() ? ('both' as const) : (this.stations()[0] ?? 'counter');
  }

  private guiding(): boolean {
    const s = this.shift();
    return !this.app.save.tutorialDone && s.guided && s.completed === 0 && !s.ended;
  }

  private onChange = (change: SessionChange) => {
    this.optimistic = null;
    const s = this.session.shift();
    if (this.selectedDrink && !s.tray.some((d) => d.id === this.selectedDrink)) this.selectedDrink = null;
    if (change.events) this.handleEvents(change.events, !!change.byMe);
    this.render();
  };

  private handleEvents(events: GameEvent[], byMe: boolean) {
    for (const e of events) {
      switch (e.type) {
        case 'greeted':
          audio.play('greet');
          break;
        case 'arrived':
          window.setTimeout(() => audio.play('arrive'), 700);
          break;
        case 'left': {
          audio.play('oops');
          haptic('oops');
          const line = reviewLine(1, `${this.session.shift().shiftId}:${e.orderId}`, e.customerId);
          this.leavePop(e.orderId, `${CUSTOMERS[e.customerId].name} left`, line);
          if (this.selectedDrink && !this.session.shift().tray.some((d) => d.id === this.selectedDrink)) this.selectedDrink = null;
          break;
        }
        case 'blended':
          if (!byMe) {
            const recipe = RECIPES[this.session.shift().tray.find((d) => d.id === e.drinkId)?.recipeId ?? 'mango-tango'];
            this.blendAnim = { color: recipe.color, until: this.session.now() + BLEND_MS };
            audio.play('blend');
          }
          break;
        case 'served': {
          audio.play('coin');
          haptic('coin');
          this.coinBurst(
            e.orderId,
            e.tip,
            e.stars ? reviewLine(e.stars, `${this.session.shift().shiftId}:${e.orderId}`, e.customerId) : CUSTOMERS[e.customerId].thanks,
            e.stars,
          );
          if (!this.app.save.tutorialDone) {
            this.app.updateSave((s) => ({ ...s, tutorialDone: true }));
            this.say('You did it! Keep the smoothies coming.', 'yay', 3500);
          }
          break;
        }
        case 'bell':
          this.bellFlash = { orderId: e.orderId, until: Date.now() + 4000 };
          if (!byMe) {
            audio.play('ding');
            haptic('bell');
            const o = this.session.shift().orders.find((x) => x.id === e.orderId);
            if (o) this.say(`Your partner rang the bell for ${CUSTOMERS[o.customerId].name}!`, 'info', 3000);
          }
          break;
        case 'shiftEnded':
          audio.play('cheer');
          haptic('done');
          if (this.opts.onShiftEnd && !this.ending) {
            this.ending = true;
            window.setTimeout(() => this.opts.onShiftEnd?.(), prefersReducedMotion() ? 300 : 1300);
          }
          break;
      }
    }
  }

  private say(text: string, tone: 'info' | 'oops' | 'yay' = 'info', ms = 4000) {
    this.hint = { text, tone };
    window.clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => {
      this.hint = null;
      this.render();
    }, ms);
    this.render();
  }

  private showError(err: RuleError) {
    audio.play('oops');
    haptic('oops');
    this.say(err.message, 'oops', 5000);
    if (err.code === 'recipe-mismatch') {
      this.el.querySelector('.jar')?.classList.remove('wobble');
      void this.el.querySelector<HTMLElement>('.jar')?.offsetWidth;
      this.el.querySelector('.jar')?.classList.add('wobble');
    }
  }

  /** Check a move locally first for instant feedback, then send it. */
  private act(action: GameAction): boolean {
    if (this.session.paused()) {
      this.say('Hang on — waiting for everyone to reconnect.', 'info');
      return false;
    }
    const pre = applyAction(this.shift(), action, this.actor(), this.session.now());
    if (!pre.ok) {
      this.showError(pre.error);
      return false;
    }
    if (this.session.mode === 'online') {
      this.optimistic = pre.state;
      this.render();
    }
    void this.session.dispatch(action).then((r) => {
      if (!r.ok) {
        this.optimistic = null;
        this.showError(r.error);
        this.render();
      }
    });
    return true;
  }

  // -------------------------------------------------------------------------
  // Input

  private onPointerDown = (e: PointerEvent) => {
    audio.unlock();
    const blend = (e.target as HTMLElement).closest('[data-action="blend"]');
    if (blend) blend.classList.add('holding');
  };

  private onClick = (e: MouseEvent) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
    if (!t || t.hasAttribute('disabled')) return;
    const a = t.dataset.action!;
    this.el.querySelectorAll('.holding').forEach((x) => x.classList.remove('holding'));
    switch (a) {
      case 'tab':
        return this.switchTab(t.dataset.station as Station);
      case 'leave':
        return this.opts.onLeave();
      case 'pause':
        this.session.pause();
        return this.render();
      case 'resume':
        this.session.resume();
        audio.play('tap');
        return this.render();
      case 'customer':
        return this.customerTap(t.dataset.order!);
      case 'bell':
        if (this.act({ type: 'bell', orderId: t.dataset.order! })) {
          audio.play('ding');
          this.say('Ding! Your partner sees that order glowing.', 'info', 2500);
        }
        return;
      case 'ticket':
        if (this.act({ type: 'selectOrder', orderId: t.dataset.order! })) audio.play('tap');
        return;
      case 'ing': {
        const ing = t.dataset.ing as IngredientId;
        const had = this.shift().blender.ingredients.includes(ing);
        if (this.act({ type: 'toggleIngredient', ingredient: ing })) audio.play(had ? 'remove' : ing === 'ice' ? 'ice' : 'add', INGREDIENT_IDS.indexOf(ing));
        return;
      }
      case 'clear':
        if (this.act({ type: 'clearBlender' })) audio.play('remove');
        return;
      case 'blend':
        return this.blend();
      case 'drink':
        return this.pickDrink(t.dataset.drink!);
    }
  };

  onKey(e: KeyboardEvent): boolean {
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const k = e.key.toLowerCase();
    if (k === 's' && this.ownsBoth()) {
      this.switchTab(this.tab === 'blender' ? 'counter' : 'blender');
      return true;
    }
    if (this.tab === 'blender') {
      const ing = INGREDIENT_IDS.find((i) => INGREDIENTS[i].key === k);
      if (ing) {
        this.el.querySelector<HTMLElement>(`[data-ing="${ing}"]`)?.click();
        return true;
      }
      if (k === 'b') return this.blend(), true;
      if (k === 'x') return this.act({ type: 'clearBlender' }), true;
    } else {
      if (k === 'g') {
        const o = visibleOrders(this.shift()).find((x) => x.status === 'arriving');
        if (o) this.customerTap(o.id);
        return true;
      }
      if (k === 'd') {
        const ready = this.shift().tray.filter((d) => d.readyAt <= this.session.now() + 250);
        if (ready.length) {
          const i = ready.findIndex((d) => d.id === this.selectedDrink);
          this.pickDrink(ready[(i + 1) % ready.length].id, true);
        }
        return true;
      }
      if (k === '1' || k === '2') {
        const order = [...this.slots.entries()].find(([id, slot]) => slot === Number(k) - 1 && visibleOrders(this.shift()).some((o) => o.id === id));
        if (order) this.customerTap(order[0]);
        return true;
      }
    }
    return false;
  }

  private switchTab(station: Station) {
    if (!this.stations().includes(station) || this.tab === station) return;
    this.tab = station;
    audio.play('tap');
    this.render();
    this.el.querySelector<HTMLElement>(`[data-action="tab"][data-station="${station}"]`)?.focus({ preventScroll: true });
  }

  private customerTap(orderId: string) {
    const order = this.shift().orders.find((o) => o.id === orderId);
    if (!order) return;
    if (this.tab !== 'counter') {
      if (this.ownsBoth()) this.switchTab('counter');
      else return this.say('Your partner looks after customers at the Counter. Ring the bell to point one out!', 'info');
    }
    if (order.status === 'arriving') {
      this.act({ type: 'greet', orderId });
      return;
    }
    if (!this.selectedDrink) {
      const ready = this.shift().tray.filter((d) => d.readyAt <= this.session.now() + 250);
      if (ready.length === 0) return this.say(`${CUSTOMERS[order.customerId].name} is waiting for ${RECIPES[order.recipeId].name}.`, 'info');
      return this.say('Tap a drink in the pickup tray first, then tap the customer.', 'info');
    }
    const drinkId = this.selectedDrink;
    const ok = this.act({ type: 'serve', drinkId, orderId });
    if (ok) this.selectedDrink = null;
    this.render();
  }

  private pickDrink(drinkId: string, keyboard = false) {
    if (this.tab !== 'counter') return;
    const d = this.shift().tray.find((x) => x.id === drinkId);
    if (!d) return;
    if (d.readyAt > this.session.now() + 250) return this.say('Still blending… almost ready!', 'info', 1500);
    this.selectedDrink = this.selectedDrink === drinkId && !keyboard ? null : drinkId;
    audio.play('tap');
    this.render();
  }

  private blend() {
    const s = this.shift();
    const order = s.orders.find((o) => o.id === s.blender.activeOrderId);
    if (this.act({ type: 'blend' }) && order) {
      this.blendAnim = { color: RECIPES[order.recipeId].color, until: this.session.now() + BLEND_MS };
      audio.play('blend');
      this.render();
    }
  }

  private tick() {
    const now = this.session.now();
    let dirty = false;
    // A chime when a smoothie finishes blending and lands in the tray.
    for (const d of this.session.shift().tray) {
      if (d.readyAt <= now && !this.readyDrinks.has(d.id)) {
        if (now - d.readyAt < 1500) audio.play('ready');
        this.readyDrinks.add(d.id);
      }
    }
    const paused = !!this.session.paused();
    if (paused && !this.wasPaused) audio.play('pause');
    this.wasPaused = paused;
    if (this.blendAnim && this.blendAnim.until <= now) {
      this.blendAnim = null;
      dirty = true;
    }
    if (this.bellFlash && this.bellFlash.until <= Date.now()) {
      this.bellFlash = null;
      dirty = true;
    }
    if (this.shift().tray.some((d) => d.readyAt > now - 300)) dirty = true;
    if (this.session.paused()) dirty = true;
    if (this.session.mode === 'online') dirty = true; // partner status labels
    if (dirty) this.render();
    else this.updatePatience();
  }

  // -------------------------------------------------------------------------
  // Rendering

  render() {
    const s = this.shift();
    const now = this.session.now();
    for (const o of visibleOrders(s)) {
      if (!this.slots.has(o.id)) {
        const used = new Set([...this.slots.entries()].filter(([id]) => visibleOrders(s).some((v) => v.id === id)).map(([, n]) => n));
        this.slots.set(o.id, used.has(0) ? 1 : 0);
      }
    }
    const guide = this.guiding() ? this.guideStep(s) : null;
    this.el.classList.toggle('tab-blender', this.tab === 'blender');
    this.el.classList.toggle('tab-counter', this.tab === 'counter');
    this.el.classList.toggle('guiding', !!guide);

    patch(this.r.top, this.renderTop(s, now));
    patch(this.r.scene, this.renderScene(s));
    patch(this.r.coach, this.renderCoach(guide));
    patch(this.r.station, this.tab === 'blender' ? this.renderBlender(s, now) : this.renderCounter(s, now));
    patch(this.r.tabs, this.ownsBoth() ? this.renderTabs(s, now) : this.renderPartnerBar(s, now));
    patch(this.r.overlay, this.renderOverlay());

    this.el.querySelectorAll('.guide-target').forEach((x) => x.classList.remove('guide-target'));
    if (guide) this.el.querySelector(guide.target)?.classList.add('guide-target');
    for (const o of visibleOrders(s)) this.seen.add(o.id);
    this.el.querySelectorAll<HTMLElement>('.customer[data-order]').forEach((c) => this.lastRects.set(c.dataset.order!, c.getBoundingClientRect()));
    this.updatePatience();
  }

  /** Patience rings and bars change every frame, so they're set directly instead of re-rendered. */
  private updatePatience() {
    const s = this.shift();
    if (s.mode !== 'shop') return;
    const now = this.session.now();
    this.el.querySelectorAll<HTMLElement>('[data-patience]').forEach((el) => {
      const o = s.orders.find((x) => x.id === el.dataset.patience);
      if (!o) return;
      const p = patienceLeft(o, now);
      el.style.setProperty('--p', p.toFixed(3));
      const mood = p > 0.6 ? 'happy' : p > 0.35 ? 'ok' : p > 0.15 ? 'worried' : 'cross';
      if (el.dataset.mood !== mood) {
        el.dataset.mood = mood;
        const face = el.querySelector('.mood');
        if (face) face.textContent = { happy: '😊', ok: '🙂', worried: '😟', cross: '😠' }[mood];
      }
    });
  }

  private renderTop(s: ShiftState, now: number): string {
    const done = s.completed + s.left;
    const pct = Math.round((done / s.totalOrders) * 100);
    const me = this.session.mode === 'online' ? this.stations()[0] : null;
    const shop = s.mode === 'shop';
    return `
      <button class="icon-btn back" data-action="leave" data-key="leave" aria-label="Leave shift">‹</button>
      ${this.session.canPause ? `<button class="icon-btn pause-btn" data-action="pause" data-key="pause" aria-label="Pause">⏸</button>` : ''}
      <div class="hud">
        <div class="hud-orders" aria-label="${s.completed} of ${s.totalOrders} customers served${s.left ? `, ${s.left} left` : ''}">
          <span class="hud-label">${shop ? `Day ${s.day}` : 'Orders'}</span>
          <span class="meter"><span style="width:${pct}%"></span></span>
          <b>${done}/${s.totalOrders}</b>
          ${s.left ? `<em class="left-count" aria-hidden="true">😠${s.left}</em>` : ''}
        </div>
        <div class="hud-tips" data-tips aria-label="${s.tips} tips this shift">${coinIcon(24)}<b>${s.tips}</b></div>
        ${me ? `<div class="hud-me">You: ${me === 'blender' ? blenderIcon(18) : counterIcon(18)} ${STATION_LABEL[me]} · <span>${esc(stationStatus(s, me, now).label)}</span></div>` : ''}
      </div>
      ${this.app.muteButton()}`;
  }

  private renderScene(s: ShiftState): string {
    const visible = visibleOrders(s);
    const interactive = this.tab === 'counter';
    const customers = visible
      .map((o) => {
        const slot = this.slots.get(o.id) ?? 0;
        const c = CUSTOMERS[o.customerId];
        const r = RECIPES[o.recipeId];
        const enter = this.seen.has(o.id) ? '' : ' enter';
        const flash = this.bellFlash?.orderId === o.id ? ' belled' : '';
        const target = interactive && this.selectedDrink ? ' serve-target' : '';
        const bubble =
          o.status === 'arriving'
            ? `<span class="bubble hello"><b>👋 Tap to say hi!</b></span>`
            : `<span class="bubble">${cupIcon(r.color, 26)}<span class="bubble-text"><b>${esc(r.name)}</b><span class="mini-ings">${r.ingredients.map((i) => ingredientIcon(i, 22)).join('')}</span></span>${o.status === 'blended' ? `<em class="ready-chip">${s.tray.some((d) => d.orderId === o.id && d.readyAt > this.session.now() + 250) ? 'Blending…' : 'Ready!'}</em>` : ''}</span>`;
        const label =
          o.status === 'arriving' ? `Greet ${c.name}` : `${this.selectedDrink ? 'Serve' : 'Customer'} ${c.name}, wants ${r.name}`;
        const ring = s.mode === 'shop' ? `<span class="pat" data-patience="${o.id}" aria-hidden="true"><span class="pat-ring"></span><span class="mood">😊</span></span>` : '';
        return `<div class="customer slot-${slot}${enter}${flash}${target}" data-order="${o.id}">
          <button class="customer-btn" data-action="customer" data-order="${o.id}" data-key="cust-${o.id}" aria-label="${esc(label)}">
            <span class="av-wrap">${ring}${avatar(o.customerId, 'big')}</span>
            <span class="cust-name">${esc(c.name)}</span>
            ${bubble}
          </button>
          ${this.session.mode === 'online' && interactive ? `<button class="bell-btn" data-action="bell" data-order="${o.id}" data-key="bell-c-${o.id}" aria-label="Ring the bell for ${esc(c.name)}">${bellIcon(20)}</button>` : ''}
        </div>`;
      })
      .join('');
    const blending = !!this.blendAnim && this.blendAnim.until > this.session.now();
    return `<div class="scene-art">${cafeScene(this.session.decor(), { blending })}</div><div class="customers">${customers}</div>`;
  }

  private renderCoach(guide: Guide | null): string {
    const hint = this.hint;
    if (hint) return `<div class="coach tone-${hint.tone}" role="status">${esc(hint.text)}</div>`;
    if (guide) return `<div class="coach tone-guide" role="status"><span class="coach-step">Next</span> ${esc(guide.text)}</div>`;
    return '';
  }

  private ticket(o: Order, active: boolean): string {
    const c = CUSTOMERS[o.customerId];
    const r = RECIPES[o.recipeId];
    const flash = this.bellFlash?.orderId === o.id ? ' belled' : '';
    if (o.status === 'arriving') {
      return `<div class="ticket ghost${flash}" role="note">${avatar(o.customerId)}<span class="t-text"><b>${esc(c.name)}</b><span>${
        this.ownsBoth() ? 'Greet at the Counter first' : 'Waiting for a hello at the Counter'
      }</span></span></div>`;
    }
    const done = o.status === 'blended';
    return `<div class="ticket-wrap">
      <button class="ticket${active ? ' active' : ''}${done ? ' done' : ''}${flash}" data-action="ticket" data-order="${o.id}" data-ings="${r.ingredients.join(',')}" data-key="ticket-${o.id}" ${done ? 'disabled' : ''} aria-pressed="${active}" aria-label="${esc(`${c.name}: ${r.name} — ${r.ingredients.map((i) => INGREDIENTS[i].name).join(', ')}${done ? ', already blended' : ''}`)}">
        ${avatar(o.customerId)}
        <span class="t-text"><b>${esc(r.name)}</b><span class="mini-ings">${r.ingredients.map((i) => ingredientIcon(i, 26)).join('')}</span></span>
        ${active ? '<span class="t-flag">Making</span>' : done ? '<span class="t-flag ok">In tray ✓</span>' : ''}
        ${this.shift().mode === 'shop' && !done ? `<span class="t-pat" data-patience="${o.id}"><span class="mood" aria-hidden="true">😊</span></span>` : ''}
      </button>
      ${this.session.mode === 'online' && !done ? `<button class="bell-btn small" data-action="bell" data-order="${o.id}" data-key="bell-t-${o.id}" aria-label="Ring the bell for ${esc(c.name)}">${bellIcon(18)}</button>` : ''}
    </div>`;
  }

  private renderBlender(s: ShiftState, now: number): string {
    const visible = visibleOrders(s);
    const active = s.orders.find((o) => o.id === s.blender.activeOrderId);
    const tickets = visible.length
      ? visible.map((o) => this.ticket(o, o.id === active?.id)).join('')
      : `<div class="empty-note">No orders right now.</div>`;
    const inJar = s.blender.ingredients;
    const blending = this.blendAnim && this.blendAnim.until > now;
    const layers = blending
      ? `<span class="layer swirl" style="--c:${this.blendAnim!.color}"></span>`
      : inJar.map((i) => `<span class="layer" style="--c:${INGREDIENTS[i].color}"></span>`).join('');
    const recipe = active ? RECIPES[active.recipeId] : null;
    const tiles = INGREDIENT_IDS.map((id) => {
      const ing = INGREDIENTS[id];
      const on = inJar.includes(id);
      const left = s.stock ? s.stock[id] : null;
      const out = left !== null && left < 1 && !on;
      return `<button class="ing${on ? ' on' : ''}${out ? ' out' : ''}" style="--c:${ing.color}" data-action="ing" data-ing="${id}" data-key="ing-${id}" aria-pressed="${on}" aria-label="${ing.name}${on ? ', in the blender' : ''}${left !== null ? `, ${left} left` : ''}">
        ${ingredientIcon(id, 46)}<span>${ing.name}</span>${on ? '<i class="check" aria-hidden="true">✓</i>' : ''}<kbd aria-hidden="true">${ing.key}</kbd>
        ${left !== null ? `<em class="stock${left <= 2 ? ' low' : ''}" aria-hidden="true">${out ? 'Out' : `×${left}`}</em>` : ''}
      </button>`;
    }).join('');
    return `
      <div class="blender-station">
        <div class="tickets" role="group" aria-label="Order tickets">${tickets}</div>
        <div class="bench">
          <div class="jar-box">
            <div class="jar${blending ? ' spinning' : ''}" aria-label="Blender: ${inJar.length ? inJar.map((i) => INGREDIENTS[i].name).join(', ') : 'empty'}">
              <div class="jar-glass">${layers}</div>
              <div class="jar-base"></div>
            </div>
            <div class="jar-chips" aria-hidden="true">${inJar.map((i) => ingredientIcon(i, 22)).join('') || '<span class="muted">empty</span>'}</div>
          </div>
          <div class="ings" role="group" aria-label="Ingredients">${tiles}</div>
        </div>
        <div class="actions">
          <button class="btn ghost-btn" data-action="clear" data-key="clear" ${inJar.length ? '' : 'disabled'}>Clear</button>
          <button class="btn primary blend-btn" data-action="blend" data-key="blend" ${blending ? 'disabled' : ''}>
            ${blenderIcon(26)}<span>${blending ? 'Blending…' : recipe ? `Blend ${esc(recipe.name)}` : 'Blend'}</span>
          </button>
        </div>
      </div>`;
  }

  private renderCounter(s: ShiftState, now: number): string {
    const tray = s.tray
      .map((d) => {
        const order = s.orders.find((o) => o.id === d.orderId)!;
        const r = RECIPES[d.recipeId];
        const blending = d.readyAt > now + 250;
        const progress = blending ? Math.min(1, 1 - (d.readyAt - now) / BLEND_MS) : 1;
        const sel = this.selectedDrink === d.id;
        return `<button class="drink${sel ? ' selected' : ''}${blending ? ' blending' : ''}" data-action="drink" data-drink="${d.id}" data-for="${d.orderId}" data-key="drink-${d.id}" aria-pressed="${sel}" aria-label="${esc(`${r.name} for ${CUSTOMERS[order.customerId].name}${blending ? ', still blending' : ''}`)}">
          ${cupIcon(r.color, 46, progress)}
          <span class="drink-for">${avatar(order.customerId, 'tiny')}</span>
          <span class="drink-name">${esc(r.name)}</span>
          ${blending ? `<span class="meter small"><span style="width:${Math.round(progress * 100)}%"></span></span>` : sel ? '<span class="drink-tag">Picked up</span>' : ''}
        </button>`;
      })
      .join('');
    const arriving = visibleOrders(s).filter((o) => o.status === 'arriving').length;
    const tip = this.selectedDrink
      ? 'Now tap the customer this drink is for.'
      : s.tray.length
        ? 'Tap a drink to pick it up.'
        : arriving
          ? 'Tap a customer above to say hello and take their order.'
          : 'Drinks from the blender show up here.';
    return `
      <div class="counter-station">
        <div class="tray-head"><h2>Pickup tray</h2><span class="muted">${esc(tip)}</span></div>
        <div class="tray" role="group" aria-label="Pickup tray">${tray || '<div class="tray-empty">Empty tray</div>'}</div>
      </div>`;
  }

  private renderTabs(s: ShiftState, now: number): string {
    const work = stationWork(s, now);
    const tab = (st: Station, icon: string, who: string) => `
      <button class="tab${this.tab === st ? ' on' : ''}" data-action="tab" data-station="${st}" data-key="tab-${st}" role="tab" aria-selected="${this.tab === st}" aria-label="${STATION_LABEL[st]}${work[st] ? `, ${work[st]} to do` : ''}">
        ${avatar(who === 'capy' ? 'capy' : 'partner', 'tab-av')}${icon}<span>${STATION_LABEL[st]}</span>${work[st] ? `<em class="badge">${work[st]}</em>` : ''}
      </button>`;
    return `<div class="tabs-row" role="tablist">${tab('blender', blenderIcon(24), 'capy')}${tab('counter', counterIcon(24), 'partner')}</div>`;
  }

  private renderPartnerBar(s: ShiftState, now: number): string {
    const p = this.session.partner();
    if (!p) return '';
    const st = p.station;
    const label = !p.connected ? 'Reconnecting…' : st ? stationStatus(s, st, now).label : 'Joining…';
    return `<div class="partner-bar${p.connected ? '' : ' away'}" role="status">
      ${avatar(st === 'blender' ? 'capy' : 'partner', 'tab-av')}
      <span>Partner · ${st ? STATION_LABEL[st] : ''}</span><b class="partner-status">${esc(label)}</b>
      <span class="muted hint-bell">${bellIcon(16)} Tap a bell to point at an order</span>
    </div>`;
  }

  private renderOverlay(): string {
    const p = this.session.paused();
    if (!p) return '';
    if (p.who === 'solo') {
      return `<div class="overlay" role="dialog" aria-label="Paused">
        <div class="card">
          <h2>Paused</h2>
          <p>The customers are waiting patiently.</p>
          <div class="row"><button class="btn primary big" data-action="resume" data-key="resume">▶ Keep going</button></div>
          <button class="link-btn" data-action="leave" data-key="pause-leave">Leave shift</button>
        </div>
      </div>`;
    }
    const left = p.until ? formatCountdown(p.until - this.session.now()) : '';
    const text =
      p.who === 'me'
        ? 'Reconnecting to the café…'
        : `Your partner got disconnected. Waiting for them to come back${left ? ` (${left})` : ''}…`;
    return `<div class="overlay" role="alertdialog" aria-label="Shift paused">
      <div class="card">
        <div class="spinner" aria-hidden="true"></div>
        <h2>Shift paused</h2>
        <p>${esc(text)}</p>
        <button class="btn" data-action="leave" data-key="overlay-leave">Leave room</button>
      </div>
    </div>`;
  }

  // -------------------------------------------------------------------------

  private guideStep(s: ShiftState): Guide | null {
    const order = visibleOrders(s)[0];
    if (!order) return null;
    const name = CUSTOMERS[order.customerId].name;
    const can = (st: Station) => this.stations().includes(st);
    const goTo = (st: Station, why: string): Guide =>
      can(st) ? { text: `${why} Tap the ${STATION_LABEL[st]} tab.`, target: `[data-action="tab"][data-station="${st}"]` } : { text: `${why} Your partner is on it!`, target: '.partner-bar' };
    if (order.status === 'arriving') {
      if (this.tab !== 'counter') return goTo('counter', `${name} just arrived.`);
      return { text: `Say hi to ${name}! Tap her to take her order.`, target: `.customer[data-order="${order.id}"] .customer-btn` };
    }
    if (order.status === 'ordered') {
      if (this.tab !== 'blender') return goTo('blender', `${name} wants a ${RECIPES[order.recipeId].name}.`);
      if (s.blender.activeOrderId !== order.id) return { text: `Tap ${name}’s ticket.`, target: `[data-action="ticket"][data-order="${order.id}"]` };
      const recipe = RECIPES[order.recipeId];
      const extra = s.blender.ingredients.find((i) => !recipe.ingredients.includes(i));
      if (extra) return { text: `Oops, no ${INGREDIENTS[extra].name} in this one. Tap it to take it out.`, target: `[data-ing="${extra}"]` };
      const missing = recipe.ingredients.find((i) => !s.blender.ingredients.includes(i));
      if (missing) return { text: `Tap the ${INGREDIENTS[missing].name}.`, target: `[data-ing="${missing}"]` };
      return { text: 'Everything’s in! Tap Blend.', target: '[data-action="blend"]' };
    }
    if (order.status === 'blended') {
      if (this.tab !== 'counter') return goTo('counter', 'The smoothie is in the pickup tray.');
      const drink = s.tray.find((d) => d.orderId === order.id);
      if (drink && this.selectedDrink !== drink.id) return { text: 'Tap the smoothie in the pickup tray.', target: `[data-drink="${drink.id}"]` };
      return { text: `Now tap ${name} to hand it over.`, target: `.customer[data-order="${order.id}"] .customer-btn` };
    }
    return null;
  }

  private leavePop(orderId: string, title: string, line: string) {
    const from = this.lastRects.get(orderId);
    if (!from) return;
    const host = this.el.getBoundingClientRect();
    const pop = document.createElement('div');
    pop.className = 'thanks-pop review bad';
    pop.style.left = `${from.left + from.width / 2 - host.left}px`;
    pop.style.top = `${from.top + from.height * 0.35 - host.top}px`;
    pop.innerHTML = `<b>${esc(title)}</b><span class="stars" aria-label="1 star">★<i>★★★★</i></span><span>${esc(line)}</span>`;
    this.fx.appendChild(pop);
    window.setTimeout(() => pop.remove(), 2600);
  }

  private coinBurst(orderId: string, tip: number, thanks: string, stars?: number) {
    const from = this.lastRects.get(orderId);
    const to = this.el.querySelector('[data-tips]')?.getBoundingClientRect();
    if (!from) return;
    const host = this.el.getBoundingClientRect();
    const sx = from.left + from.width / 2 - host.left;
    const sy = from.top + from.height * 0.35 - host.top;
    const pop = document.createElement('div');
    pop.className = 'thanks-pop';
    pop.style.left = `${sx}px`;
    pop.style.top = `${sy}px`;
    pop.innerHTML = stars
      ? `<b>+${tip}</b> ${coinIcon(22)}<span class="stars" aria-label="${stars} stars">${'★'.repeat(stars)}<i>${'★'.repeat(5 - stars)}</i></span><span>${esc(thanks)}</span>`
      : `<b>+${tip}</b> ${coinIcon(22)}<span>${esc(thanks)}</span>`;
    if (stars) pop.classList.add('review');
    this.fx.appendChild(pop);
    window.setTimeout(() => pop.remove(), 1600);
    if (!to || prefersReducedMotion()) return;
    const tx = to.left + 14 - host.left;
    const ty = to.top + to.height / 2 - host.top;
    const n = Math.min(8, Math.max(4, tip));
    for (let i = 0; i < n; i++) {
      const coin = document.createElement('div');
      coin.className = 'fly-coin';
      coin.innerHTML = coinIcon(26);
      coin.style.left = `${sx}px`;
      coin.style.top = `${sy}px`;
      this.fx.appendChild(coin);
      const dx = (Math.random() - 0.5) * 120;
      const anim = coin.animate(
        [
          { transform: 'translate(-50%,-50%) scale(.6)', opacity: 0 },
          { transform: `translate(calc(-50% + ${dx}px), calc(-50% - 70px)) scale(1.1)`, opacity: 1, offset: 0.35 },
          { transform: `translate(calc(-50% + ${tx - sx}px), calc(-50% + ${ty - sy}px)) scale(.7)`, opacity: 1 },
        ],
        { duration: 750 + i * 70, easing: 'cubic-bezier(.3,.7,.4,1)', delay: i * 45 },
      );
      anim.onfinish = () => {
        coin.remove();
        if (i === n - 1) {
          const t = this.el.querySelector('[data-tips]');
          t?.classList.remove('bump');
          void (t as HTMLElement | null)?.offsetWidth;
          t?.classList.add('bump');
        }
      };
    }
  }
}
