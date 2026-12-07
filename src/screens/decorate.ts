// Décor shop: spend tips on stools, plants, bunting, paint, lamps and posters.

import { DECOR_BY_ID, DECOR_ITEMS, DECOR_SLOTS, SLOT_LABELS, type DecorItem, type DecorSlot } from '../../shared/decor';
import type { App, Screen } from '../app';
import { cafeScene, coinIcon, decorIcon } from '../art';
import { audio } from '../audio';
import { equip, purchase, unequip } from '../save';
import { esc, patch } from '../util';

export class DecorateScreen implements Screen {
  el = document.createElement('div');
  music = 'decorate' as const;
  ambience = true;
  private filter: DecorSlot | 'all' = 'all';
  private preview: string | null = null;
  private note: string | null = null;

  constructor(
    private app: App,
    private onBack: () => void,
  ) {
    this.el.className = 'screen decorate-screen';
    this.el.addEventListener('click', this.onClick);
  }

  mount() {
    this.render();
    this.el.querySelector<HTMLElement>('.back')?.focus({ preventScroll: true });
  }

  onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      this.onBack();
      return true;
    }
    return false;
  }

  private onClick = (e: MouseEvent) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
    if (!t) return;
    const id = t.dataset.item ?? '';
    switch (t.dataset.action) {
      case 'back':
        return this.onBack();
      case 'filter':
        this.filter = t.dataset.slot as DecorSlot | 'all';
        audio.play('tap');
        return this.render();
      case 'preview':
        this.preview = this.preview === id ? null : id;
        audio.play('tap');
        return this.render();
      case 'buy': {
        const r = purchase(this.app.save, id);
        if (r.ok) {
          this.app.setSave(r.save);
          this.preview = null;
          this.note = `${DECOR_BY_ID[id].name} unlocked and placed in your café!`;
          audio.play('buy');
        } else if (r.reason === 'not-enough-coins') {
          this.note = `You need ${DECOR_BY_ID[id].price - this.app.save.coins} more tips for ${DECOR_BY_ID[id].name}. Play a shift to earn more!`;
          this.preview = id;
          audio.play('oops');
        }
        return this.render();
      }
      case 'equip':
        this.app.setSave(equip(this.app.save, id));
        this.preview = null;
        this.note = `${DECOR_BY_ID[id].name} is out in the café.`;
        audio.play('equip');
        return this.render();
      case 'unequip': {
        const item = DECOR_BY_ID[id];
        this.app.setSave(unequip(this.app.save, item.slot));
        this.note = `${item.name} put away.`;
        audio.play('remove');
        return this.render();
      }
      case 'play':
        return this.app.startSolo();
    }
  };

  private card(item: DecorItem): string {
    const save = this.app.save;
    const owned = save.owned.includes(item.id);
    const equipped = save.equipped[item.slot] === item.id;
    const short = item.price - save.coins;
    let button: string;
    if (equipped) {
      button =
        item.slot === 'counter'
          ? `<span class="pill on">In use ✓</span>`
          : `<button class="btn small on" data-action="unequip" data-item="${item.id}" data-key="u-${item.id}" aria-label="Put away ${esc(item.name)}">In use ✓</button>`;
    } else if (owned) {
      button = `<button class="btn small" data-action="equip" data-item="${item.id}" data-key="e-${item.id}" aria-label="Use ${esc(item.name)}">Use</button>`;
    } else {
      button = `<button class="btn small buy${short > 0 ? ' short' : ''}" data-action="buy" data-item="${item.id}" data-key="b-${item.id}" aria-label="Buy ${esc(item.name)} for ${item.price} tips${short > 0 ? `, you need ${short} more` : ''}">Buy ${coinIcon(18)} ${item.price}</button>`;
    }
    const previewing = this.preview === item.id;
    return `<li class="shop-card${equipped ? ' equipped' : ''}${previewing ? ' previewing' : ''}">
      <button class="shop-pic" data-action="preview" data-item="${item.id}" data-key="p-${item.id}" aria-pressed="${previewing}" aria-label="Preview ${esc(item.name)} in the café">${decorIcon(item)}</button>
      <div class="shop-info">
        <b>${esc(item.name)}</b>
        <span class="muted">${SLOT_LABELS[item.slot]}${owned ? ' · Owned' : ''}</span>
      </div>
      <div class="shop-price">${button}</div>
    </li>`;
  }

  render() {
    const save = this.app.save;
    const previewItem = this.preview ? DECOR_BY_ID[this.preview] : null;
    const shown = previewItem ? { ...save.equipped, [previewItem.slot]: previewItem.id } : save.equipped;
    const items = DECOR_ITEMS.filter((i) => this.filter === 'all' || i.slot === this.filter);
    const empty = save.coins === 0 && save.owned.length <= 1;
    patch(
      this.el,
      `<header class="bar">
        <button class="icon-btn back" data-action="back" data-key="back" aria-label="Back">‹</button>
        <h1>Decorate Café</h1>
        <div class="wallet" aria-label="${save.coins} tips in your wallet">${coinIcon(24)}<b>${save.coins}</b></div>
        ${this.app.muteButton()}
      </header>
      <div class="decorate-body">
        <section class="preview">
          <div class="preview-art">${cafeScene(shown, { title: previewItem ? `Preview: ${previewItem.name}` : 'Your café' })}</div>
          ${previewItem ? `<div class="preview-tag">Previewing <b>${esc(previewItem.name)}</b></div>` : ''}
        </section>
        <section class="shop">
          ${this.note ? `<p class="shop-note" role="status">${esc(this.note)}</p>` : empty ? `<p class="shop-note">Serve smoothies to earn tips, then come back to decorate! <button class="btn small" data-action="play" data-key="play">Play Solo</button></p>` : ''}
          <div class="chips" role="group" aria-label="Filter décor">
            ${(['all', ...DECOR_SLOTS] as const)
              .map(
                (s) =>
                  `<button class="chip${this.filter === s ? ' on' : ''}" data-action="filter" data-slot="${s}" data-key="f-${s}" aria-pressed="${this.filter === s}">${s === 'all' ? 'All' : SLOT_LABELS[s]}</button>`,
              )
              .join('')}
          </div>
          <ul class="shop-grid">${items.map((i) => this.card(i)).join('')}</ul>
          <p class="fine">Tips and décor are saved on this device.</p>
        </section>
      </div>`,
    );
  }
}
