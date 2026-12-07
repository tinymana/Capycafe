// "Run the Shop" screens: mode picker, shop name, restock, leaderboard, and the day's results card.

import { INGREDIENTS, INGREDIENT_IDS, RECIPES, CUSTOMERS, type IngredientId } from '../../shared/data';
import type { Payout } from '../../shared/rules';
import {
  CRATE_PRICE,
  CRATE_UNITS,
  MAX_STOCK,
  NAME_WORDS,
  ordersForDay,
  randomShopName,
  ratingOf,
  reviewLine,
  shopNameText,
  type ShopName,
} from '../../shared/shop';
import type { App, Screen } from '../app';
import { avatar, coinIcon, ingredientIcon } from '../art';
import { audio } from '../audio';
import type { Board, BoardKind } from '../leaderboard';
import type { Track } from '../music';
import { buyCrate, needsRescue, rescue, setShopName, type SaveData } from '../save';
import { asset, esc, patch } from '../util';

export function starsHtml(rating: number | null, size = ''): string {
  if (rating === null) return `<span class="stars-row ${size}" aria-label="No reviews yet"><i>★★★★★</i></span>`;
  const full = Math.round(rating);
  return `<span class="stars-row ${size}" aria-label="${rating.toFixed(1)} out of 5 stars">${'★'.repeat(full)}<i>${'★'.repeat(5 - full)}</i></span>`;
}

/** How many units of each ingredient a day is likely to need (with a little to spare). */
export function suggestedStock(day: number): Record<IngredientId, number> {
  const orders = ordersForDay(day);
  const recipes = Object.values(RECIPES);
  return Object.fromEntries(
    INGREDIENT_IDS.map((i) => {
      const share = recipes.filter((r) => r.ingredients.includes(i)).length / recipes.length;
      return [i, Math.min(MAX_STOCK, Math.ceil(orders * share * 1.3) + 1)];
    }),
  ) as Record<IngredientId, number>;
}

/** Crates needed to reach the suggestion, cheapest planning: one ingredient at a time. */
export function stockUpPlan(save: SaveData): { crates: Partial<Record<IngredientId, number>>; cost: number } {
  const want = suggestedStock(save.shop.days + 1);
  const crates: Partial<Record<IngredientId, number>> = {};
  let cost = 0;
  for (const i of INGREDIENT_IDS) {
    const short = want[i] - save.shop.stock[i];
    if (short > 0) {
      const n = Math.ceil(short / CRATE_UNITS);
      crates[i] = n;
      cost += n * CRATE_PRICE[i];
    }
  }
  return { crates, cost };
}

function shopCard(save: SaveData): string {
  const rating = ratingOf(save.shop.stars);
  return `<div class="shop-sign">
    <span class="sign-name">${esc(shopNameText(save.shop.name))}</span>
    <span class="sign-meta">${starsHtml(rating)} ${rating === null ? 'New shop' : `${rating.toFixed(1)} · ${save.shop.stars.length} review${save.shop.stars.length === 1 ? '' : 's'}`}</span>
  </div>`;
}

// ---------------------------------------------------------------------------

export class ModePickScreen implements Screen {
  el = document.createElement('div');
  music: Track = 'theme';
  constructor(private app: App) {
    this.el.className = 'screen center-screen loading-bg mode-pick';
    this.el.style.setProperty('--plate', `url(${asset('loading-plate.jpg')})`);
    this.el.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>('[data-action]')?.dataset.action;
      if (a === 'back') app.menu();
      if (a === 'relaxed') app.startRelaxed();
      if (a === 'shop') app.runShop();
      if (a === 'board') app.leaderboard(() => app.go(new ModePickScreen(app)));
    });
  }
  mount() {
    const s = this.app.save.shop;
    const rating = ratingOf(s.stars);
    this.el.innerHTML = `
      <header class="bar floating"><button class="icon-btn back" data-action="back" aria-label="Back">‹</button><span></span>${this.app.muteButton()}</header>
      <div class="mode-cards">
        <button class="mode-card relaxed" data-action="relaxed">
          <span class="mode-emoji" aria-hidden="true">🌴</span>
          <b>Relaxed Shift</b>
          <span>No timers, no rush. Six orders, take your time.</span>
          <em>Great for little ones</em>
        </button>
        <button class="mode-card shop" data-action="shop">
          <span class="mode-emoji" aria-hidden="true">⭐</span>
          <b>Run the Shop</b>
          <span>Customers get impatient! Serve fast for 5-star reviews, buy supplies, and climb the Top Smoothie Shops.</span>
          <em>${s.name ? `${esc(shopNameText(s.name))} · ${rating === null ? 'New shop' : `★ ${rating.toFixed(1)}`} · Day ${s.days + 1}` : 'Open your own shop'}</em>
        </button>
      </div>
      <button class="btn board-btn" data-action="board">🏆 Top Smoothie Shops</button>`;
    this.el.querySelector<HTMLElement>('.mode-card')?.focus();
  }
  onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') return this.app.menu(), true;
    return false;
  }
}

// ---------------------------------------------------------------------------

export class ShopNameScreen implements Screen {
  el = document.createElement('div');
  music: Track = 'decorate';
  private name: ShopName;
  constructor(
    private app: App,
    private done: () => void,
    private back: () => void,
  ) {
    this.name = app.save.shop.name ?? randomShopName();
    this.el.className = 'screen shop-name-screen loading-bg';
    this.el.style.setProperty('--plate', `url(${asset('loading-plate.jpg')})`);
    this.el.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
      if (!t) return;
      const a = t.dataset.action;
      if (a === 'back') return this.back();
      if (a === 'word') {
        this.name = [...this.name] as ShopName;
        this.name[Number(t.dataset.row)] = Number(t.dataset.i);
        audio.play('tap');
        return this.render();
      }
      if (a === 'shuffle') {
        this.name = randomShopName();
        audio.play('add');
        return this.render();
      }
      if (a === 'save') {
        this.app.setSave(setShopName(this.app.save, this.name));
        audio.play('buy');
        return this.done();
      }
    });
  }
  mount() {
    this.render();
    this.el.querySelector<HTMLElement>('[data-action="save"]')?.focus();
  }
  onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') return this.back(), true;
    return false;
  }
  private render() {
    const rows: Array<[string, readonly string[]]> = [
      ['First word', NAME_WORDS.adj],
      ['Second word', NAME_WORDS.thing],
      ['Kind of shop', NAME_WORDS.place],
    ];
    patch(
      this.el,
      `<header class="bar"><button class="icon-btn back" data-action="back" data-key="back" aria-label="Back">‹</button><h1>Name your shop</h1>${this.app.muteButton()}</header>
      <div class="name-body">
        <div class="shop-sign big" aria-live="polite"><span class="sign-name">${esc(shopNameText(this.name))}</span></div>
        <button class="btn" data-action="shuffle" data-key="shuffle">🎲 Surprise me</button>
        ${rows
          .map(
            ([label, words], r) => `<section class="word-row" role="radiogroup" aria-label="${label}">
          <h2>${label}</h2>
          <div class="chips wrap">${words
            .map(
              (w, i) =>
                `<button class="chip${this.name[r] === i ? ' on' : ''}" role="radio" aria-checked="${this.name[r] === i}" data-action="word" data-row="${r}" data-i="${i}" data-key="w${r}-${i}">${esc(w)}</button>`,
            )
            .join('')}</div>
        </section>`,
          )
          .join('')}
        <button class="btn primary big" data-action="save" data-key="save">Open ${esc(shopNameText(this.name))}</button>
        <p class="fine">This name shows on the Top Smoothie Shops leaderboard.</p>
      </div>`,
    );
  }
}

// ---------------------------------------------------------------------------

export class RestockScreen implements Screen {
  el = document.createElement('div');
  music: Track = 'decorate';
  ambience = true;
  private note = '';
  constructor(
    private app: App,
    private opts: { back: () => void; open?: () => void; openLabel?: string },
  ) {
    this.el.className = 'screen restock-screen';
    this.el.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
      if (!t || t.hasAttribute('disabled')) return;
      switch (t.dataset.action) {
        case 'back':
          return this.opts.back();
        case 'crate': {
          const ing = t.dataset.ing as IngredientId;
          const r = buyCrate(this.app.save, ing);
          if (r.ok) {
            this.app.setSave(r.save);
            this.note = `+${CRATE_UNITS} ${INGREDIENTS[ing].name}`;
            audio.play(ing === 'ice' ? 'ice' : 'add');
          } else {
            this.note = r.reason === 'full' ? `The ${INGREDIENTS[ing].name} shelf is full.` : `Not enough tips for ${INGREDIENTS[ing].name}.`;
            audio.play('oops');
          }
          return this.render();
        }
        case 'stockup': {
          const plan = stockUpPlan(this.app.save);
          let save = this.app.save;
          for (const [ing, n] of Object.entries(plan.crates) as Array<[IngredientId, number]>) {
            for (let k = 0; k < n; k++) {
              const r = buyCrate(save, ing);
              if (r.ok) save = r.save;
            }
          }
          this.app.setSave(save);
          this.note = 'Stocked up for today!';
          audio.play('buy');
          return this.render();
        }
        case 'rescue':
          this.app.setSave(rescue(this.app.save));
          this.note = "Capy dug into his piggy bank: one crate of everything!";
          audio.play('buy');
          return this.render();
        case 'rename':
          return this.app.go(new ShopNameScreen(this.app, () => this.app.go(new RestockScreen(this.app, this.opts)), () => this.app.go(new RestockScreen(this.app, this.opts))));
        case 'board':
          return this.app.leaderboard(() => this.app.go(new RestockScreen(this.app, this.opts)));
        case 'open':
          return this.opts.open?.();
      }
    });
  }
  mount() {
    this.render();
    this.el.querySelector<HTMLElement>('[data-action="open"], .back')?.focus();
  }
  update() {
    this.render();
  }
  onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') return this.opts.back(), true;
    return false;
  }
  render() {
    const save = this.app.save;
    const day = save.shop.days + 1;
    const want = suggestedStock(day);
    const plan = stockUpPlan(save);
    const short = INGREDIENT_IDS.filter((i) => save.shop.stock[i] === 0);
    patch(
      this.el,
      `<header class="bar">
        <button class="icon-btn back" data-action="back" data-key="back" aria-label="Back">‹</button>
        <h1>Restock</h1>
        <div class="wallet" aria-label="${save.coins} tips in your wallet">${coinIcon(24)}<b>${save.coins}</b></div>
        ${this.app.muteButton()}
      </header>
      <div class="restock-body">
        <section class="restock-head">
          ${shopCard(save)}
          <button class="link-btn" data-action="rename" data-key="rename">✏️ Rename</button>
          <p class="day-line"><b>Day ${day}</b> · about ${ordersForDay(day)} customers</p>
        </section>
        ${this.note ? `<p class="shop-note" role="status">${esc(this.note)}</p>` : ''}
        ${needsRescue(save) ? `<button class="btn primary" data-action="rescue" data-key="rescue">🐷 Capy's piggy bank: a free crate of everything</button>` : ''}
        <ul class="supply-grid">
          ${INGREDIENT_IDS.map((i) => {
            const have = save.shop.stock[i];
            const low = have < want[i];
            const full = have + CRATE_UNITS > MAX_STOCK;
            return `<li class="supply${low ? ' low' : ''}">
              ${ingredientIcon(i, 40)}
              <div class="supply-info"><b>${INGREDIENTS[i].name}</b><span class="meter small"><span style="width:${Math.min(100, (have / Math.max(1, want[i])) * 100)}%"></span></span><span class="muted">${have} left${low ? ` · want ${want[i]}` : ''}</span></div>
              <button class="btn small" data-action="crate" data-ing="${i}" data-key="crate-${i}" ${full ? 'disabled' : ''} aria-label="Buy a crate of ${CRATE_UNITS} ${INGREDIENTS[i].name} for ${CRATE_PRICE[i]} tips">+${CRATE_UNITS} · ${coinIcon(16)}${CRATE_PRICE[i]}</button>
            </li>`;
          }).join('')}
        </ul>
        <div class="row restock-actions">
          ${plan.cost > 0 ? `<button class="btn" data-action="stockup" data-key="stockup" ${save.coins < Math.min(...Object.values(CRATE_PRICE)) ? 'disabled' : ''}>🧺 Stock up for today · ${coinIcon(18)}${plan.cost}</button>` : `<span class="pill-ok">✓ Ready for today</span>`}
          <button class="btn" data-action="board" data-key="board">🏆 Top Shops</button>
        </div>
        ${short.length ? `<p class="warn">Out of ${short.map((i) => INGREDIENTS[i].name).join(', ')}: customers who want it will leave unhappy.</p>` : ''}
        ${this.opts.open ? `<button class="btn primary big open-btn" data-action="open" data-key="open">${esc(this.opts.openLabel ?? 'Open the shop ▶')}</button>` : ''}
        <p class="fine">Crates hold ${CRATE_UNITS}. Each smoothie uses one of each ingredient in it.</p>
      </div>`,
    );
  }
}

// ---------------------------------------------------------------------------

export class LeaderboardScreen implements Screen {
  el = document.createElement('div');
  music: Track = 'theme';
  private kind: BoardKind = 'rating';
  private board: Board | null = null;
  private loading = true;
  private failed = false;
  constructor(
    private app: App,
    private back: () => void,
  ) {
    this.el.className = 'screen board-screen loading-bg';
    this.el.style.setProperty('--plate', `url(${asset('results-plate.jpg')})`);
    this.el.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
      if (!t) return;
      if (t.dataset.action === 'back') return this.back();
      if (t.dataset.action === 'tab') {
        this.kind = t.dataset.kind as BoardKind;
        audio.play('tap');
        void this.load();
      }
      if (t.dataset.action === 'retry') void this.load();
    });
  }
  mount() {
    void this.load();
  }
  onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') return this.back(), true;
    return false;
  }
  private async load() {
    this.loading = true;
    this.failed = false;
    this.render();
    await this.app.syncLeaderboard();
    const b = await this.app.fetchBoard(this.kind);
    this.loading = false;
    this.failed = !b;
    this.board = b;
    this.render();
  }
  private render() {
    const b = this.board;
    const me = b?.me;
    const shop = this.app.save.shop;
    const rows = (b?.top ?? [])
      .map(
        (r) => `<li class="board-row${r.me ? ' me' : ''}">
        <span class="rank${r.rank <= 3 ? ` medal m${r.rank}` : ''}">${r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : `#${r.rank}`}</span>
        <span class="board-name"><b>${esc(shopNameText(r.name))}</b><span class="muted">${r.days} day${r.days === 1 ? '' : 's'}${r.me ? ' · you' : ''}</span></span>
        <span class="board-score">${
          this.kind === 'rating'
            ? `${starsHtml(r.rating, 'small')}<b>${r.rating.toFixed(2)}</b><span class="muted">${r.reviews} reviews</span>`
            : `<b>${coinIcon(18)} ${r.profit}</b><span class="muted">best day ${r.bestDay}</span>`
        }</span>
      </li>`,
      )
      .join('');
    let mine = '';
    if (!shop.name || !shop.days) mine = 'Run your shop for a day to join the board!';
    else if (me) {
      mine =
        this.kind === 'rating'
          ? me.ratingRank
            ? `${esc(shopNameText(shop.name))} is <b>#${me.ratingRank}</b> for rating.`
            : `${esc(shopNameText(shop.name))} needs ${Math.max(0, 10 - me.reviews)} more reviews to be ranked for rating.`
          : `${esc(shopNameText(shop.name))} is <b>#${me.profitRank}</b> for cash flow.`;
    } else if (shop.pending.length) mine = 'Your latest days will be sent when you are online.';
    patch(
      this.el,
      `<header class="bar"><button class="icon-btn back" data-action="back" data-key="back" aria-label="Back">‹</button><h1>Top Smoothie Shops</h1>${this.app.muteButton()}</header>
      <div class="board-body card">
        <div class="tabs-pill" role="tablist">
          <button role="tab" class="chip${this.kind === 'rating' ? ' on' : ''}" aria-selected="${this.kind === 'rating'}" data-action="tab" data-kind="rating" data-key="t-rating">⭐ Top rated</button>
          <button role="tab" class="chip${this.kind === 'profit' ? ' on' : ''}" aria-selected="${this.kind === 'profit'}" data-action="tab" data-kind="profit" data-key="t-profit">🪙 Cash flow</button>
        </div>
        <p class="muted board-help">${this.kind === 'rating' ? 'Average of each shop’s last 50 reviews (shops with 10+ reviews).' : 'Total profit: sales and tips minus supplies.'}</p>
        ${
          this.loading
            ? '<div class="spinner" role="status" aria-label="Loading"></div>'
            : this.failed
              ? `<p>Couldn't reach the leaderboard. Check your internet.</p><button class="btn" data-action="retry" data-key="retry">Try again</button>`
              : rows
                ? `<ol class="board-list">${rows}</ol>`
                : `<p>No shops here yet. Be the first!</p>`
        }
        ${mine ? `<p class="board-me">${mine}</p>` : ''}
      </div>`,
    );
  }
}

// ---------------------------------------------------------------------------

/** The day's results for a shop shift (owner sees shop stats; a co-op guest sees what they helped with). */
export function shopResultsHtml(app: App, payout: Payout, owner: boolean, shopName: ShopName | null, rankLine: string): string {
  const d = payout.shop!;
  const dayAvg = d.stars.length ? d.stars.reduce((a, b) => a + b, 0) / d.stars.length : null;
  const rating = owner ? ratingOf(app.save.shop.stars) : null;
  const reviews = d.reviews ?? [];
  const picks = [...reviews].sort((a, b) => b.stars - a.stars).slice(0, 2);
  const worst = reviews.filter((r) => r.stars <= 2).slice(0, 1);
  const shown = [...picks, ...worst.filter((w) => !picks.includes(w))].slice(0, 3);
  return `
    <div class="day-stars" aria-label="Today's average ${dayAvg?.toFixed(1) ?? 'no'} stars">${starsHtml(dayAvg)}</div>
    <h1 id="rtitle">${payout.early ? 'Shift ended early' : `Day ${d.day} done!`}</h1>
    <p class="muted">${owner ? esc(shopNameText(app.save.shop.name)) : `You helped at ${esc(shopNameText(shopName))}`}</p>
    <div class="result-stats three">
      <div><span class="muted">Served</span><b data-test="served">${d.served}</b></div>
      <div><span class="muted">Left</span><b data-test="left">${d.left}</b></div>
      <div><span class="muted">${owner ? 'Shop rating' : 'Today'}</span><b>${owner && rating !== null ? `★${rating.toFixed(1)}` : dayAvg !== null ? `★${dayAvg.toFixed(1)}` : '–'}</b></div>
    </div>
    <ul class="money">
      <li><span>Smoothie sales</span><b>+${d.sales}</b></li>
      <li><span>Tips</span><b>+${d.tipsExtra}</b></li>
      ${owner ? `<li><span>Supplies used</span><b>−${d.suppliesCost}</b></li><li class="total"><span>Profit</span><b data-test="profit">${coinIcon(20)} ${d.profit}</b></li>` : `<li class="total"><span>Added to your wallet</span><b>${coinIcon(20)} ${payout.tips}</b></li>`}
    </ul>
    ${
      shown.length
        ? `<ul class="review-list">${shown
            .map(({ stars, orderId, customerId }) => {
              return `<li>${avatar(customerId, 'tiny')}<span><b>${esc(CUSTOMERS[customerId].name)}</b> ${starsHtml(stars, 'small')} “${esc(reviewLine(stars, `${payout.payoutId}:${orderId}`, customerId))}”</span></li>`;
            })
            .join('')}</ul>`
        : ''
    }
    ${owner ? `<p class="board-me" data-test="rank">${rankLine}</p>` : ''}`;
}
