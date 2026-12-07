// App shell: screen switching, save data, menu, co-op room flow, results.

import { CUSTOMER_IDS } from '../shared/data';
import { isValidCode, normalizeCode, type RoomView } from '../shared/protocol';
import { createShift, type Payout, type Station } from '../shared/rules';
import { avatar, blenderIcon, coinIcon, counterIcon } from './art';
import { audio } from './audio';
import { music, type Track } from './music';
import { awake, dismissHomeTip, homeTipWanted, install, installTouchGuards, isIos } from './mobile';
import { resolveRoomServer, type RoomServerConfig } from './config';
import { IntroError, RoomClient, storedRoom, type RoomEndReason } from './net';
import { creditPayout, ensureShopIdentity, loadSave, writeSave, type SaveData } from './save';
import { fetchBoard as loadBoard, submitPending, type Board, type BoardKind } from './leaderboard';
import { LeaderboardScreen, ModePickScreen, RestockScreen, ShopNameScreen, shopResultsHtml } from './screens/shop';
import { shopNameText, type ShopName } from '../shared/shop';
import { DecorateScreen } from './screens/decorate';
import { PlayScreen } from './screens/play';
import { LocalSession, OnlineSession } from './session';
import { asset, esc, patch, uid } from './util';

export interface Screen {
  el: HTMLElement;
  mount?(): void;
  destroy?(): void;
  onKey?(e: KeyboardEvent): boolean;
  update?(): void;
  /** Song for this screen. */
  music?: Track;
  /** Beach ambience under this screen. */
  ambience?: boolean;
}

const ICON_PLAY = `<svg viewBox="0 0 32 32" aria-hidden="true"><polygon points="9,5 27,16 9,27" fill="currentColor" stroke="#3b1747" stroke-width="3" stroke-linejoin="round"/></svg>`;
const ICON_FRIENDS = `<svg viewBox="0 0 40 32" aria-hidden="true"><g fill="currentColor" stroke="#3b1747" stroke-width="2.5"><circle cx="14" cy="10" r="6"/><path d="M3 29 c0 -9 5 -12 11 -12 s11 3 11 12 Z"/><circle cx="27" cy="11" r="5"/><path d="M22 18 c2 -1 4 -1 5 -1 c6 0 10 3 10 12 h-9"/></g></svg>`;
const ICON_BRUSH = `<svg viewBox="0 0 32 32" aria-hidden="true"><g stroke="#3b1747" stroke-width="2.5" stroke-linejoin="round"><path d="M27 3 L14 17 l3 3 L30 6 Z" fill="currentColor"/><path d="M13 18 c-4 0 -6 3 -6 6 c0 2 -2 3 -4 4 c5 1 12 0 13 -7 Z" fill="currentColor"/></g></svg>`;

export class App {
  save: SaveData;
  private screen: Screen | null = null;
  private config: RoomServerConfig | null = null;
  private client: RoomClient | null = null;
  private onlineKind: 'lobby' | 'play' | 'results' | null = null;
  private creditedThisVisit = new Set<string>();
  private toastEl: HTMLElement;
  private modalEl: HTMLElement;
  private resultsTimer: number | undefined;

  constructor(private root: HTMLElement) {
    this.save = loadSave(localStorage);
    audio.setMuted(this.save.muted);
    music.setEnabled(this.save.music);
    this.toastEl = document.createElement('div');
    this.toastEl.className = 'toast';
    this.toastEl.setAttribute('role', 'status');
    this.toastEl.setAttribute('aria-live', 'polite');
    this.modalEl = document.createElement('div');
    this.modalEl.className = 'modal-slot';
    document.body.append(this.toastEl, this.modalEl);

    const unlock = () => audio.unlock();
    for (const ev of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(ev, unlock, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') audio.wake();
    });
    installTouchGuards();
    root.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-action="mute"], [data-action="music"]');
      if (t?.dataset.action === 'mute') this.toggleMute();
      else if (t?.dataset.action === 'music') this.toggleMusic();
    });
    window.addEventListener('keydown', (e) => {
      if (this.modalEl.firstElementChild) return;
      if ((e.target as HTMLElement).closest('input')) return;
      if (e.key.toLowerCase() === 'm' && !e.metaKey && !e.ctrlKey) return this.toggleMute();
      if (e.key.toLowerCase() === 'n' && !e.metaKey && !e.ctrlKey) return this.toggleMusic();
      if (this.screen?.onKey?.(e)) e.preventDefault();
    });
    window.addEventListener('storage', (e) => {
      if (e.key === 'capycafe.save') {
        this.save = loadSave(localStorage);
        this.screen?.update?.();
      }
    });
  }

  async start() {
    this.menu();
    const stored = storedRoom();
    if (stored) {
      this.go(connectingScreen('Rejoining your café room…'));
      const client = new RoomClient(stored.url);
      this.attach(client);
      try {
        await client.resume(stored);
      } catch {
        /* the 'ended' handler shows what happened */
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Shared helpers

  go(screen: Screen) {
    window.clearTimeout(this.resultsTimer);
    this.screen?.destroy?.();
    this.screen = screen;
    document.documentElement.classList.toggle('locked', screen.el.classList.contains('play'));
    this.root.replaceChildren(screen.el);
    music.want(screen.music ?? null);
    audio.ambience(!!screen.ambience);
    screen.mount?.();
    window.scrollTo(0, 0);
  }

  setSave(save: SaveData) {
    this.save = save;
    if (!writeSave(localStorage, save)) this.toast('Could not save on this device (storage is full or blocked).');
  }

  updateSave(fn: (s: SaveData) => SaveData) {
    this.setSave(fn(this.save));
  }

  /** Music and sound toggles, shown together in every screen header. */
  muteButton(): string {
    return `<span class="audio-btns">${this.musicBtn()}${this.soundBtn()}</span>`;
  }

  private soundBtn(): string {
    const m = this.save.muted;
    return `<button class="icon-btn mute" data-action="mute" aria-pressed="${m}" aria-label="${m ? 'Sound effects off — turn on' : 'Sound effects on — turn off'}">${m ? '🔇' : '🔊'}</button>`;
  }

  private musicBtn(): string {
    const on = this.save.music;
    return `<button class="icon-btn music${on ? '' : ' off'}" data-action="music" aria-pressed="${!on}" aria-label="${on ? 'Music on — turn off' : 'Music off — turn on'}">🎵</button>`;
  }

  toggleMute() {
    this.updateSave((s) => ({ ...s, muted: !s.muted }));
    audio.setMuted(this.save.muted);
    audio.play('tap');
    this.root.querySelectorAll<HTMLElement>('[data-action="mute"]').forEach((b) => (b.outerHTML = this.soundBtn()));
  }

  toggleMusic() {
    this.updateSave((s) => ({ ...s, music: !s.music }));
    music.setEnabled(this.save.music);
    audio.play('tap');
    this.root.querySelectorAll<HTMLElement>('[data-action="music"]').forEach((b) => (b.outerHTML = this.musicBtn()));
  }

  toast(message: string) {
    this.toastEl.textContent = message;
    this.toastEl.classList.add('show');
    window.clearTimeout((this.toastEl as HTMLElement & { _t?: number })._t);
    (this.toastEl as HTMLElement & { _t?: number })._t = window.setTimeout(() => this.toastEl.classList.remove('show'), 3500);
  }

  confirm(title: string, text: string, ok: string, cancel = 'Keep playing'): Promise<boolean> {
    return new Promise((resolve) => {
      const prev = document.activeElement as HTMLElement | null;
      this.modalEl.innerHTML = `<div class="overlay" role="alertdialog" aria-modal="true" aria-labelledby="mtitle">
        <div class="card"><h2 id="mtitle">${esc(title)}</h2><p>${esc(text)}</p>
        <div class="row"><button class="btn" data-v="0">${esc(cancel)}</button><button class="btn danger" data-v="1">${esc(ok)}</button></div></div></div>`;
      const done = (v: boolean) => {
        this.modalEl.innerHTML = '';
        document.removeEventListener('keydown', onKey, true);
        prev?.focus?.();
        resolve(v);
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          done(false);
        }
      };
      document.addEventListener('keydown', onKey, true);
      this.modalEl.querySelectorAll<HTMLElement>('[data-v]').forEach((b) => b.addEventListener('click', () => done(b.dataset.v === '1')));
      this.modalEl.querySelector<HTMLElement>('[data-v="0"]')?.focus();
    });
  }

  /** Add a shift's tips to this device's wallet, once per payout id. */
  credit(payout: Payout | null, ownShop = true): { amount: number; fresh: boolean } {
    if (!payout) return { amount: 0, fresh: false };
    const r = creditPayout(this.save, payout, { ownShop });
    if (r.credited) {
      this.setSave(r.save);
      this.creditedThisVisit.add(payout.payoutId);
    }
    return { amount: payout.tips, fresh: this.creditedThisVisit.has(payout.payoutId) };
  }

  // ---------------------------------------------------------------------------
  // Screens

  menu(notice?: string) {
    this.dropClient();
    this.go(new MenuScreen(this));
    if (notice) this.toast(notice);
  }

  /** Play Solo: choose a relaxed shift or Run the Shop. */
  startSolo() {
    this.dropClient();
    this.go(new ModePickScreen(this));
  }

  /** Run the Shop: name it the first time, then restock, then open. */
  runShop() {
    this.dropClient();
    const restock = () =>
      this.go(new RestockScreen(this, { back: () => this.startSolo(), open: () => this.openShopDay() }));
    if (!this.save.shop.name) this.go(new ShopNameScreen(this, restock, () => this.startSolo()));
    else restock();
  }

  private openShopDay() {
    const shop = this.save.shop;
    const shift = createShift({
      shiftId: uid('shop-'),
      seed: Math.floor(Math.random() * 2 ** 31),
      mode: 'shop',
      day: shop.days + 1,
      stock: shop.stock,
      now: Date.now(),
    });
    const session = new LocalSession(shift, this.save.equipped);
    this.go(
      new PlayScreen(this, session, {
        onShiftEnd: () => this.go(new ResultsScreen(this, session.shift().payout!, null, null)),
        onLeave: async () => {
          if (session.shift().ended) return;
          const sure = await this.confirm('Close the shop early?', 'Today will end now. Tips and supplies used so far still count.', 'Close for today');
          if (!sure) return;
          const { endShiftEarly } = await import('../shared/rules');
          const payout = endShiftEarly(session.shift()).state.payout!;
          this.go(new ResultsScreen(this, payout, null, null));
        },
      }),
    );
  }

  leaderboard(back: () => void) {
    this.go(new LeaderboardScreen(this, back));
  }

  private lastBoard: Board | null = null;
  private syncing: Promise<void> | null = null;

  /** Send finished shop days to the leaderboard (quietly; retried later if offline). */
  syncLeaderboard(): Promise<void> {
    if (this.syncing) return this.syncing;
    if (!this.save.shop.name || !this.save.shop.pending.length) return Promise.resolve();
    this.setSave(ensureShopIdentity(this.save, { id: () => crypto.randomUUID(), secret: () => uid() + uid() + uid() }));
    this.syncing = submitPending(this.save)
      .then((r) => {
        // Merge: keep anything that changed while we were sending.
        const sentIds = new Set(this.save.shop.pending.map((p) => p.payoutId).filter((id) => !r.save.shop.pending.some((q) => q.payoutId === id)));
        this.setSave({ ...this.save, shop: { ...this.save.shop, pending: this.save.shop.pending.filter((p) => !sentIds.has(p.payoutId)) } });
        if (r.board) this.lastBoard = r.board;
      })
      .finally(() => {
        this.syncing = null;
        this.screen?.update?.();
      });
    return this.syncing;
  }

  fetchBoard(kind: BoardKind): Promise<Board | null> {
    return loadBoard(kind, this.save.shop.id);
  }

  /** One line about the shop's leaderboard place, for the results screen. */
  rankLine(): string {
    const shop = this.save.shop;
    if (this.syncing) return 'Sending today to Top Smoothie Shops…';
    if (shop.pending.length) return 'Today will reach Top Smoothie Shops next time you are online.';
    const me = this.lastBoard?.me;
    if (!me) return '';
    const parts = [`#${me.profitRank} for cash flow`];
    if (me.ratingRank) parts.unshift(`#${me.ratingRank} for rating`);
    else parts.push(`${Math.max(0, 10 - me.reviews)} more reviews to be ranked for rating`);
    return `🏆 Top Smoothie Shops: ${parts.join(' · ')}`;
  }

  startRelaxed() {
    this.dropClient();
    const shift = createShift({ shiftId: uid('solo-'), seed: Math.floor(Math.random() * 2 ** 31), guided: !this.save.tutorialDone });
    const session = new LocalSession(shift, this.save.equipped);
    const screen: PlayScreen = new PlayScreen(this, session, {
      onShiftEnd: () => this.go(new ResultsScreen(this, session.shift().payout!, null, null)),
      onLeave: async () => {
        if (session.shift().ended) return;
        const sure = await this.confirm('Leave this shift?', 'Tips from this shift will not be saved.', 'Leave shift');
        if (sure) this.menu();
      },
    });
    this.go(screen);
  }

  decorate(back: () => void = () => this.menu()) {
    this.go(new DecorateScreen(this, back));
  }

  async online() {
    this.go(connectingScreen('Checking the café server…'));
    this.config = await resolveRoomServer();
    if (!this.config.url) return this.go(new StatusScreen(this, this.config.problem ?? 'unconfigured'));
    this.go(new OnlineHomeScreen(this));
  }

  async createOrJoin(kind: 'create' | 'join', code = ''): Promise<string | null> {
    if (!this.config?.url) return 'Online play is not set up.';
    this.dropClient();
    const client = new RoomClient(this.config.url);
    try {
      if (kind === 'create') await client.create(this.save.equipped);
      else await client.join(code);
    } catch (err) {
      client.dispose();
      if (err instanceof IntroError && err.code === 'unreachable') {
        this.go(new StatusScreen(this, 'unreachable'));
        return null;
      }
      return err instanceof Error ? err.message : 'Something went wrong.';
    }
    this.attach(client);
    if (client.room) this.routeRoom(client.room);
    return null;
  }

  private attach(client: RoomClient) {
    this.client = client;
    this.onlineKind = null;
    client.on('room', (room) => this.routeRoom(room));
    client.on('error', (_code, message) => this.toast(message));
    client.on('ended', (reason, message, payout) => this.roomEnded(reason, message, payout));
  }

  private dropClient() {
    if (this.client) {
      const c = this.client;
      this.client = null;
      this.onlineKind = null;
      c.dispose();
    }
  }

  async leaveRoom(confirmFirst: boolean) {
    const client = this.client;
    if (!client) return this.menu();
    if (confirmFirst) {
      const sure = await this.confirm('Leave the café room?', 'The shift will end for both of you. Tips served so far still count.', 'Leave room');
      if (!sure || this.client !== client) return;
    }
    this.client = null;
    client.leave();
    this.menu();
  }

  private routeRoom(room: RoomView) {
    const client = this.client;
    if (!client) return;
    if (room.phase === 'lobby') {
      if (this.onlineKind !== 'lobby') {
        this.onlineKind = 'lobby';
        this.go(new LobbyScreen(this, client));
      } else this.screen?.update?.();
      return;
    }
    if (room.phase === 'playing') {
      if (this.onlineKind !== 'play') {
        this.onlineKind = 'play';
        this.go(new PlayScreen(this, new OnlineSession(client), { onLeave: () => this.leaveRoom(true) }));
      }
      return;
    }
    // results
    const payout = room.shift?.payout ?? null;
    const isHost = room.players.find((p) => p.seat === room.you)?.host ?? false;
    if (this.credit(payout, isHost).fresh && payout?.shop && isHost) void this.syncLeaderboard();
    if (this.onlineKind === 'results') return this.screen?.update?.();
    const show = () => {
      if (this.client !== client || client.room?.phase !== 'results') return;
      this.onlineKind = 'results';
      this.go(new ResultsScreen(this, payout!, client, null, isHost, room.shopName));
    };
    if (this.onlineKind === 'play') {
      window.clearTimeout(this.resultsTimer);
      this.resultsTimer = window.setTimeout(show, 1300);
    } else show();
  }

  private roomEnded(reason: RoomEndReason, message: string, payout: Payout | null) {
    const wasHost = this.client?.seat === 0;
    const shopName = this.client?.room?.shopName ?? null;
    this.client = null;
    this.onlineKind = null;
    if (payout && this.credit(payout, wasHost).fresh && payout.shop && wasHost) void this.syncLeaderboard();
    const titles: Partial<Record<RoomEndReason, string>> = {
      'partner-left': 'Your partner left',
      'partner-timeout': 'Shift ended early',
      'host-left': 'Room closed',
      expired: 'Room expired',
      gone: 'Room closed',
      'server-shutdown': 'Server restarting',
      replaced: 'Opened somewhere else',
      lost: 'Connection lost',
    };
    if (payout && payout.completed > 0) this.go(new ResultsScreen(this, payout, null, { title: titles[reason] ?? 'Room closed', message }, wasHost, shopName));
    else this.go(new NoticeScreen(this, titles[reason] ?? 'Room closed', message));
  }
}

// -----------------------------------------------------------------------------

function connectingScreen(text: string): Screen {
  const el = document.createElement('div');
  el.className = 'screen center-screen loading-bg';
  el.style.setProperty('--plate', `url(${asset('loading-plate.jpg')})`);
  el.innerHTML = `<div class="card" role="status"><div class="spinner" aria-hidden="true"></div><p>${esc(text)}</p></div>`;
  return { el, music: 'lobby' };
}

class MenuScreen implements Screen {
  el = document.createElement('div');
  music: Track = 'theme';
  private offInstall: () => void;
  constructor(private app: App) {
    this.el.className = 'screen menu';
    this.el.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>('[data-action]')?.dataset.action;
      if (a === 'solo') app.startSolo();
      else if (a === 'friends') void app.online();
      else if (a === 'decorate') app.decorate();
      else if (a === 'board') app.leaderboard(() => app.menu());
      else if (a === 'install') void install.prompt().then(() => this.render());
      else if (a === 'tip-close') {
        dismissHomeTip();
        this.render();
      }
    });
    this.offInstall = install.onChange(() => this.render());
  }
  destroy() {
    this.offInstall();
  }
  private homeTip(): string {
    if (!homeTipWanted()) return '';
    const body =
      install.canPrompt && !isIos()
        ? `<button class="btn small" data-action="install">Add Capy Café to your home screen</button>`
        : `<span>Tip: tap <b>Share</b> then <b>Add to Home Screen</b> to play full screen.</span>`;
    return `<div class="home-tip" role="note">${body}<button class="icon-btn tip-x" data-action="tip-close" aria-label="Hide tip">✕</button></div>`;
  }
  mount() {
    this.render();
    this.el.querySelector<HTMLElement>('.menu-btn')?.focus({ preventScroll: true });
  }
  update() {
    this.render();
  }
  render() {
    const s = this.app.save;
    patch(
      this.el,
      `<div class="menu-art" style="--plate:url(${asset('title-plate.jpg')})" role="img" aria-label="Capy and his partner cheering at their turquoise smoothie stand"></div>
      ${this.homeTip()}
      <div class="menu-top">
        <button class="icon-btn trophy" data-action="board" aria-label="Top Smoothie Shops">🏆</button>
        <div class="wallet" aria-label="${s.coins} tips in your wallet">${coinIcon(24)}<b>${s.coins}</b></div>
        ${this.app.muteButton()}
      </div>
      <div class="menu-panel">
        <h1 class="logo-wrap"><img class="logo" src="${asset('logo.webp')}" alt="Capy Café" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'logo-text',textContent:'Capy Café'}))"></h1>
        <p class="tagline">Blend. Serve. Decorate.</p>
        <nav class="menu-buttons" aria-label="Main menu">
          <button class="menu-btn solo" data-action="solo"><span class="mb-icon">${ICON_PLAY}</span><span class="mb-label">Play Solo</span></button>
          <button class="menu-btn friends" data-action="friends"><span class="mb-icon">${ICON_FRIENDS}</span><span class="mb-label">Play With Friends</span></button>
          <button class="menu-btn decorate" data-action="decorate"><span class="mb-icon">${ICON_BRUSH}</span><span class="mb-label">Decorate Café</span></button>
        </nav>
        <div class="menu-friends" aria-hidden="true">${CUSTOMER_IDS.map((c) => avatar(c)).join('')}</div>
      </div>`,
    );
  }
}

class StatusScreen implements Screen {
  el = document.createElement('div');
  music: Track = 'lobby';
  constructor(
    private app: App,
    problem: 'unconfigured' | 'insecure' | 'invalid' | 'unreachable',
  ) {
    const copy = {
      unconfigured: {
        title: 'Online rooms are not set up yet',
        body: 'This copy of Capy Café does not have a room server address, so playing together is switched off. Solo shifts and decorating work just fine! A grown-up can turn on co-op by running the room service and adding its wss:// address to config.json (see the README).',
      },
      insecure: {
        title: 'Online rooms need a secure address',
        body: 'This page is served over HTTPS, so the room server address must start with wss://. Update config.json with the secure address.',
      },
      invalid: {
        title: 'The room server address looks wrong',
        body: 'The configured room server address should look like wss://your-server.example.com. Check config.json.',
      },
      unreachable: {
        title: 'Can’t reach the café server',
        body: 'The room server did not answer. Check your internet connection, or the server may be asleep or offline. You can try again, or play solo for now.',
      },
    }[problem];
    this.el.className = 'screen center-screen loading-bg status-screen';
    this.el.style.setProperty('--plate', `url(${asset('loading-plate.jpg')})`);
    this.el.innerHTML = `
      <header class="bar floating"><button class="icon-btn back" data-action="back" aria-label="Back">‹</button><span></span>${app.muteButton()}</header>
      <div class="card wide" role="alert">
        <h1>${esc(copy.title)}</h1>
        <p>${esc(copy.body)}</p>
        <div class="row">
          ${problem === 'unreachable' ? '<button class="btn" data-action="retry">Try again</button>' : ''}
          <button class="btn primary" data-action="solo">Play Solo instead</button>
        </div>
      </div>`;
    this.el.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>('[data-action]')?.dataset.action;
      if (a === 'back') app.menu();
      if (a === 'solo') app.startSolo();
      if (a === 'retry') void app.online();
    });
  }
  mount() {
    this.el.querySelector<HTMLElement>('.btn.primary')?.focus();
  }
  onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') return this.app.menu(), true;
    return false;
  }
}

class OnlineHomeScreen implements Screen {
  el = document.createElement('div');
  music: Track = 'lobby';
  private busy = false;
  constructor(private app: App) {
    this.el.className = 'screen center-screen loading-bg online-home';
    this.el.style.setProperty('--plate', `url(${asset('loading-plate.jpg')})`);
    this.el.innerHTML = `
      <header class="bar floating"><button class="icon-btn back" data-action="back" aria-label="Back">‹</button><span></span>${app.muteButton()}</header>
      <div class="card wide">
        <h1>Play With Friends</h1>
        <p class="muted">One of you blends, the other serves. No accounts needed.</p>
        <button class="btn primary big" data-action="create">Create a Café Room</button>
        <div class="or"><span>or join your partner</span></div>
        <form class="join-form" autocomplete="off">
          <label for="code">Room code</label>
          <div class="row">
            <input id="code" class="code-input" inputmode="text" autocapitalize="characters" autocorrect="off" spellcheck="false" maxlength="4" placeholder="ABCD" aria-describedby="join-msg">
            <button class="btn" type="submit" data-key="join">Join</button>
          </div>
          <p id="join-msg" class="form-msg" role="alert"></p>
        </form>
      </div>`;
    const input = this.el.querySelector<HTMLInputElement>('#code')!;
    input.addEventListener('input', () => {
      input.value = normalizeCode(input.value);
    });
    this.el.querySelector('form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      const code = normalizeCode(input.value);
      if (!isValidCode(code)) return this.msg('Codes are 4 letters, like KQTW.');
      void this.run('join', code);
    });
    this.el.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>('[data-action]')?.dataset.action;
      if (a === 'back') app.menu();
      if (a === 'create') void this.run('create');
    });
  }
  mount() {
    this.el.querySelector<HTMLElement>('[data-action="create"]')?.focus();
  }
  onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') return this.app.menu(), true;
    return false;
  }
  private msg(text: string) {
    this.el.querySelector('#join-msg')!.textContent = text;
  }
  private async run(kind: 'create' | 'join', code = '') {
    if (this.busy) return;
    this.busy = true;
    this.el.classList.add('busy');
    this.msg(kind === 'create' ? 'Opening your café…' : 'Knocking on the door…');
    const err = await this.app.createOrJoin(kind, code);
    this.busy = false;
    this.el.classList.remove('busy');
    if (err) this.msg(err);
  }
}

class LobbyScreen implements Screen {
  el = document.createElement('div');
  music: Track = 'lobby';
  constructor(
    private app: App,
    private client: RoomClient,
  ) {
    this.el.className = 'screen lobby loading-bg';
    this.el.style.setProperty('--plate', `url(${asset('loading-plate.jpg')})`);
    this.el.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
      if (!t || t.hasAttribute('disabled')) return;
      audio.play('tap');
      switch (t.dataset.action) {
        case 'back':
          return void app.leaveRoom(false);
        case 'swap':
          return client.send({ t: 'swap' });
        case 'station':
          return client.send({ t: 'station', station: t.dataset.station as Station });
        case 'start': {
          const room = client.room;
          if (room?.mode === 'shop' && !app.save.shop.name) {
            return app.go(new ShopNameScreen(app, () => app.go(new LobbyScreen(app, client)), () => app.go(new LobbyScreen(app, client))));
          }
          const shop = app.save.shop;
          return client.send({ t: 'start', decor: app.save.equipped, shop: { name: shop.name, day: shop.days + 1, stock: shop.stock } });
        }
        case 'mode':
          return client.send({ t: 'mode', mode: t.dataset.mode as 'relaxed' | 'shop' });
        case 'restock':
          return app.go(new RestockScreen(app, { back: () => app.go(new LobbyScreen(app, client)) }));
      }
    });
  }
  mount() {
    awake.on();
    this.update();
  }
  destroy() {
    awake.off();
  }
  onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') return void this.app.leaveRoom(false), true;
    return false;
  }
  private partnerHere: boolean | null = null;
  update() {
    const room = this.client.room;
    if (!room) return;
    const me = room.players.find((p) => p.seat === room.you)!;
    const other = room.players.find((p) => p.seat !== room.you);
    const here = !!other?.connected;
    if (this.partnerHere === false && here) audio.play('partner');
    this.partnerHere = here;
    const ready = !!other && other.connected && me.station && other.station && me.station !== other.station;
    const seat = (station: Station) => {
      const who = room.players.find((p) => p.station === station);
      const label = !who ? 'Open' : who.seat === room.you ? 'You' : 'Your partner';
      const mine = who?.seat === room.you;
      return `<button class="seat${mine ? ' mine' : ''}${who ? '' : ' open'}" data-action="station" data-station="${station}" data-key="seat-${station}" ${mine ? 'aria-pressed="true"' : ''} aria-label="${station === 'blender' ? 'Blender' : 'Counter'} station: ${label}">
        ${avatar(station === 'blender' ? 'capy' : 'partner', 'big')}
        <span class="seat-title">${station === 'blender' ? blenderIcon(22) : counterIcon(22)} ${station === 'blender' ? 'Blender' : 'Counter'}</span>
        <span class="seat-job">${station === 'blender' ? 'Pick orders, add fruit, blend' : 'Greet customers, serve drinks'}</span>
        <span class="seat-who">${label}${who && !who.connected ? ' (reconnecting…)' : ''}</span>
      </button>`;
    };
    patch(
      this.el,
      `<header class="bar"><button class="icon-btn back" data-action="back" data-key="back" aria-label="Leave room">‹</button><h1>Café Room</h1>${this.app.muteButton()}</header>
      <div class="lobby-body">
        <section class="code-card">
          <span class="muted">Room code</span>
          <div class="code" aria-label="Room code ${[...room.code].join(' ')}">${[...room.code].map((c) => `<span>${c}</span>`).join('')}</div>
          <span>${other ? (other.connected ? 'Your partner is here!' : 'Your partner is reconnecting…') : 'Tell your partner this code so they can join.'}</span>
        </section>
        <section class="mode-row" aria-label="Shift type">
          ${
            me.host
              ? `<div class="tabs-pill" role="radiogroup" aria-label="Shift type">
                  <button class="chip${room.mode === 'relaxed' ? ' on' : ''}" role="radio" aria-checked="${room.mode === 'relaxed'}" data-action="mode" data-mode="relaxed" data-key="m-relaxed">🌴 Relaxed</button>
                  <button class="chip${room.mode === 'shop' ? ' on' : ''}" role="radio" aria-checked="${room.mode === 'shop'}" data-action="mode" data-mode="shop" data-key="m-shop">⭐ Run the Shop</button>
                </div>
                ${room.mode === 'shop' ? `<p class="mode-note">${esc(this.app.save.shop.name ? shopNameText(this.app.save.shop.name) : 'Your shop')} · Day ${this.app.save.shop.days + 1} · customers get impatient! <button class="btn small" data-action="restock" data-key="restock">🧺 Restock</button></p>` : `<p class="mode-note">No timers, no rush.</p>`}`
              : `<p class="mode-note"><b>${room.mode === 'shop' ? '⭐ Run the Shop' : '🌴 Relaxed shift'}</b> · ${room.mode === 'shop' ? 'customers get impatient, serve them fast!' : 'no timers, no rush.'}</p>`
          }
        </section>
        <section class="seats" aria-label="Choose your station">${seat('blender')}${seat('counter')}</section>
        <div class="row lobby-actions">
          <button class="btn" data-action="swap" data-key="swap">⇄ Swap stations</button>
          ${
            me.host
              ? `<button class="btn primary big" data-action="start" data-key="start" ${ready ? '' : 'disabled'}>${ready ? `Start shift ${room.shiftNumber ? room.shiftNumber + 1 : ''}` : 'Waiting for partner…'}</button>`
              : `<p class="waiting">${ready ? 'Waiting for the host to start the shift…' : 'Pick a station!'}</p>`
          }
        </div>
        <p class="fine">The host’s café décor is used during the shift. You both get the full tips in your own wallet.</p>
      </div>`,
    );
  }
}

class ResultsScreen implements Screen {
  el = document.createElement('div');
  music: Track = 'theme';
  constructor(
    private app: App,
    private payout: Payout,
    private client: RoomClient | null,
    private ended: { title: string; message: string } | null,
    private ownShop = true,
    private shopName: ShopName | null = null,
  ) {
    this.el.className = 'screen results';
    this.el.style.setProperty('--plate', `url(${asset('results-plate.jpg')})`);
    this.el.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>('[data-action]')?.dataset.action;
      if (a === 'again') {
        if (this.client) this.client.send({ t: 'again' });
        else if (this.payout.mode === 'shop') app.runShop();
        else app.startRelaxed();
      } else if (a === 'board') {
        app.leaderboard(() => app.menu());
      } else if (a === 'decorate') {
        if (this.client) void app.leaveRoom(false).then(() => app.decorate());
        else app.decorate();
      } else if (a === 'menu') {
        if (this.client) void app.leaveRoom(false);
        else app.menu();
      }
    });
  }
  mount() {
    // Credit is idempotent per payout id: re-opening results never pays twice.
    const fresh = this.app.credit(this.payout, this.ownShop).fresh;
    if (fresh && this.payout.shop && this.ownShop) void this.app.syncLeaderboard();
    this.update();
    this.el.querySelector<HTMLElement>('.btn.primary')?.focus();
  }
  update() {
    const p = this.payout;
    const fresh = this.app.credit(p, this.ownShop).fresh;
    if (p.shop) {
      patch(
        this.el,
        `<div class="results-art" aria-hidden="true"></div>
        <header class="bar floating"><span></span><span></span>${this.app.muteButton()}</header>
        <div class="card results-card shop-results" role="dialog" aria-labelledby="rtitle">
          ${this.ended ? `<p class="ended-note">${esc(this.ended.title)}: ${esc(this.ended.message)}</p>` : ''}
          ${shopResultsHtml(this.app, p, this.ownShop, this.shopName, this.app.rankLine())}
          <p class="wallet-line">Wallet: ${coinIcon(18)} <b data-test="wallet">${this.app.save.coins}</b></p>
          <div class="row">
            ${this.ended ? '' : `<button class="btn primary big" data-action="again">${this.client ? 'Play Again' : 'Next day ▶'}</button>`}
            <button class="btn big" data-action="board">🏆 Top Shops</button>
            <button class="btn big decor-btn" data-action="decorate">Decorate</button>
          </div>
          <button class="link-btn" data-action="menu">${this.client ? 'Leave room' : 'Main menu'}</button>
        </div>`,
      );
      return;
    }
    const stars = p.completed >= p.total ? 3 : p.completed >= p.total / 2 ? 2 : p.completed > 0 ? 1 : 0;
    const title = this.ended?.title ?? (p.early ? 'Shift ended early' : 'Shift complete!');
    patch(
      this.el,
      `<div class="results-art" aria-hidden="true"></div>
      <header class="bar floating"><span></span><span></span>${this.app.muteButton()}</header>
      <div class="card results-card" role="dialog" aria-labelledby="rtitle">
        <div class="stars" aria-label="${stars} of 3 stars">${[0, 1, 2].map((i) => `<span class="${i < stars ? 'on' : ''}">★</span>`).join('')}</div>
        <h1 id="rtitle">${esc(title)}</h1>
        ${this.ended ? `<p>${esc(this.ended.message)}</p>` : ''}
        <div class="result-stats">
          <div><span class="muted">Orders served</span><b data-test="orders">${p.completed}/${p.total}</b></div>
          <div><span class="muted">Tips earned</span><b class="tips-big" data-test="tips">${coinIcon(30)} ${p.tips}</b></div>
        </div>
        <p class="wallet-line">${fresh ? 'Added to your wallet!' : 'These tips are already in your wallet.'} Wallet: ${coinIcon(18)} <b data-test="wallet">${this.app.save.coins}</b></p>
        <div class="row">
          ${this.ended ? '' : '<button class="btn primary big" data-action="again">Play Again</button>'}
          <button class="btn ${this.ended ? 'primary big' : 'big'} decor-btn" data-action="decorate">Decorate Café</button>
        </div>
        <button class="link-btn" data-action="menu">${this.client ? 'Leave room' : 'Main menu'}</button>
      </div>`,
    );
  }
}

class NoticeScreen implements Screen {
  el = document.createElement('div');
  music: Track = 'lobby';
  constructor(app: App, title: string, message: string) {
    this.el.className = 'screen center-screen loading-bg';
    this.el.style.setProperty('--plate', `url(${asset('loading-plate.jpg')})`);
    this.el.innerHTML = `<div class="card wide" role="alert"><h1>${esc(title)}</h1><p>${esc(message)}</p><div class="row"><button class="btn primary" data-action="menu">Back to menu</button></div></div>`;
    this.el.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-action="menu"]')) app.menu();
    });
  }
  mount() {
    this.el.querySelector<HTMLElement>('.btn')?.focus();
  }
}
