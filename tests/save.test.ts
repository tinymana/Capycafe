import { describe, expect, it } from 'vitest';
import { STARTER_STOCK, emptyStock } from '../shared/shop';
import {
  buyCrate,
  ensureShopIdentity,
  needsRescue,
  rescue,
  BACKUP_KEY,
  SAVE_KEY,
  SAVE_VERSION,
  creditPayout,
  defaultSave,
  equip,
  loadSave,
  migrateSave,
  purchase,
  unequip,
  writeSave,
  type KeyValueStore,
} from '../src/save';

function memoryStore(init: Record<string, string> = {}): KeyValueStore & { data: Record<string, string> } {
  const data = { ...init };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = v;
    },
  };
}

describe('payout idempotency', () => {
  it('credits a payout id only once', () => {
    let save = defaultSave();
    const first = creditPayout(save, { payoutId: 'ROOM-1-abc', tips: 36, completed: 6 });
    expect(first.credited).toBe(true);
    save = first.save;
    expect(save.coins).toBe(36);
    const again = creditPayout(save, { payoutId: 'ROOM-1-abc', tips: 36, completed: 6 });
    expect(again.credited).toBe(false);
    expect(again.save.coins).toBe(36);
    expect(creditPayout(save, { payoutId: 'ROOM-2-def', tips: 10, completed: 2 }).save.coins).toBe(46);
  });

  it('survives a reload: a stored claim still blocks a second credit', () => {
    const store = memoryStore();
    writeSave(store, creditPayout(defaultSave(), { payoutId: 'p1', tips: 20, completed: 4 }).save);
    const reloaded = loadSave(store);
    expect(creditPayout(reloaded, { payoutId: 'p1', tips: 20, completed: 4 }).credited).toBe(false);
  });
});

describe('purchases', () => {
  it('buys, unlocks permanently and equips an item', () => {
    const save = { ...defaultSave(), coins: 40 };
    const r = purchase(save, 'stools-coral');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.save.coins).toBe(25);
    expect(r.save.owned).toContain('stools-coral');
    expect(r.save.equipped.stools).toBe('stools-coral');
    expect(purchase(r.save, 'stools-coral')).toEqual({ ok: false, reason: 'already-owned' });
  });

  it('refuses when there are not enough coins', () => {
    expect(purchase({ ...defaultSave(), coins: 5 }, 'lamps-string')).toEqual({ ok: false, reason: 'not-enough-coins' });
    expect(purchase(defaultSave(), 'nope')).toEqual({ ok: false, reason: 'unknown-item' });
  });

  it('re-equips owned items for free and cannot equip unowned ones', () => {
    let save = { ...defaultSave(), coins: 100 };
    const a = purchase(save, 'stools-coral');
    if (!a.ok) throw new Error();
    const b = purchase(a.save, 'stools-rainbow');
    if (!b.ok) throw new Error();
    save = equip(b.save, 'stools-coral');
    expect(save.equipped.stools).toBe('stools-coral');
    expect(save.coins).toBe(100 - 15 - 60);
    expect(equip(save, 'plants-hibiscus')).toBe(save);
    expect(unequip(save, 'stools').equipped.stools).toBeUndefined();
    expect(unequip(save, 'counter').equipped.counter).toBe('counter-turquoise');
  });
});

describe('save loading and migration', () => {
  it('starts fresh with no save', () => {
    expect(loadSave(memoryStore())).toEqual(defaultSave());
  });

  it('round-trips a save', () => {
    const store = memoryStore();
    const r = purchase({ ...defaultSave(), coins: 50 }, 'poster-volcano');
    if (!r.ok) throw new Error();
    writeSave(store, r.save);
    expect(loadSave(store)).toEqual(r.save);
  });

  it('repairs bad fields and drops unknown or unowned items', () => {
    const { save } = migrateSave({
      version: SAVE_VERSION,
      coins: -5,
      owned: ['stools-coral', 'ghost-item', 'stools-coral'],
      equipped: { stools: 'stools-coral', plants: 'plants-hibiscus', lamps: 'ghost' },
      claimedPayouts: ['a', 7, 'b'],
      tutorialDone: 'yes',
    });
    expect(save.coins).toBe(0);
    expect(save.owned).toEqual(['stools-coral', 'counter-turquoise']);
    expect(save.equipped).toEqual({ stools: 'stools-coral', counter: 'counter-turquoise' });
    expect(save.claimedPayouts).toEqual(['a', 'b']);
    expect(save.tutorialDone).toBe(false);
  });

  it('runs migrations step by step from older versions', () => {
    // Version 1 is the first shipped format, so exercise the runner with a pretend v1 → v2 → v3 chain.
    const migrations = {
      1: (raw: Record<string, unknown>) => ({ ...raw, version: 2, coins: raw.wallet }),
      2: (raw: Record<string, unknown>) => ({ ...raw, version: 3, owned: [...(raw.owned as string[]), 'stools-coral'] }),
    };
    const { save, status } = migrateSave({ version: 1, wallet: 12, owned: [] }, migrations, 3);
    expect(status).toBe('migrated');
    expect(save.coins).toBe(12);
    expect(save.owned).toContain('stools-coral');
    // A gap in the chain falls back to a fresh save instead of guessing.
    expect(migrateSave({ version: 1 }, { 1: migrations[1] }, 3).status).toBe('reset');
  });

  it('defaults music to on and keeps a player\'s choice to turn it off', () => {
    expect(migrateSave({ version: SAVE_VERSION }).save.music).toBe(true);
    expect(migrateSave({ version: SAVE_VERSION, music: false }).save.music).toBe(false);
  });

  it('keeps a backup when the save is corrupt or from a newer version', () => {
    const corrupt = memoryStore({ [SAVE_KEY]: '{not json' });
    expect(loadSave(corrupt)).toEqual(defaultSave());
    expect(corrupt.data[BACKUP_KEY]).toBe('{not json');

    const future = JSON.stringify({ version: SAVE_VERSION + 1, coins: 999 });
    const newer = memoryStore({ [SAVE_KEY]: future });
    expect(loadSave(newer).coins).toBe(0);
    expect(newer.data[BACKUP_KEY]).toBe(future);
  });
});

describe('Run the Shop save data', () => {
  const day = {
    day: 1,
    served: 7,
    left: 1,
    stars: [5, 5, 4, 1, 5, 3, 4, 5],
    sales: 70,
    tipsExtra: 20,
    reviews: [],
    stockUsed: { ...emptyStock(), strawberry: 4, mango: 3, ice: 2 },
    suppliesCost: 8,
    profit: 82,
  };

  it('upgrades a version-1 save: keeps the café and adds a stocked shop', () => {
    const store = memoryStore({
      [SAVE_KEY]: JSON.stringify({ version: 1, coins: 42, owned: ['counter-turquoise', 'stools-coral'], equipped: { counter: 'counter-turquoise', stools: 'stools-coral' }, claimedPayouts: ['x'], tutorialDone: true, muted: false, stats: { shifts: 2, orders: 12, tipsEarned: 60 } }),
    });
    const save = loadSave(store);
    expect(save.version).toBe(2);
    expect(save.coins).toBe(42);
    expect(save.equipped.stools).toBe('stools-coral');
    expect(save.shop.stock).toEqual(STARTER_STOCK);
    expect(save.shop.days).toBe(0);
    expect(JSON.parse(store.data[SAVE_KEY]).version).toBe(2); // written back upgraded
  });

  it('records a shop day once for the owner, and only the coins for a co-op guest', () => {
    const owner = creditPayout(defaultSave(), { payoutId: 'd1', tips: 90, completed: 7, shop: day });
    expect(owner.save.coins).toBe(90);
    expect(owner.save.shop.days).toBe(1);
    expect(owner.save.shop.stars).toEqual(day.stars);
    expect(owner.save.shop.stock.strawberry).toBe(STARTER_STOCK.strawberry - 4);
    expect(owner.save.shop.totalProfit).toBe(82);
    expect(owner.save.shop.pending).toHaveLength(1);
    expect(creditPayout(owner.save, { payoutId: 'd1', tips: 90, completed: 7, shop: day }).credited).toBe(false);

    const guest = creditPayout(defaultSave(), { payoutId: 'd1', tips: 90, completed: 7, shop: day }, { ownShop: false });
    expect(guest.save.coins).toBe(90);
    expect(guest.save.shop.days).toBe(0);
    expect(guest.save.shop.stock).toEqual(STARTER_STOCK);
  });

  it('buys crates with tips', () => {
    const r = buyCrate({ ...defaultSave(), coins: 10 }, 'mango');
    if (!r.ok) throw new Error(r.reason);
    expect(r.save.coins).toBe(5);
    expect(r.save.shop.stock.mango).toBe(STARTER_STOCK.mango + 5);
    expect(buyCrate({ ...defaultSave(), coins: 1 }, 'mango')).toEqual({ ok: false, reason: 'not-enough-coins' });
  });

  it('a broke shop with nothing to blend gets one free crate of everything', () => {
    const broke = { ...defaultSave(), coins: 0, shop: { ...defaultSave().shop, stock: emptyStock() } };
    expect(needsRescue(broke)).toBe(true);
    expect(rescue(broke).shop.stock).toEqual(STARTER_STOCK);
    expect(needsRescue(defaultSave())).toBe(false);
    expect(rescue(defaultSave())).toEqual(defaultSave());
  });

  it('gets a leaderboard identity once', () => {
    let n = 0;
    const make = { id: () => `id${++n}`, secret: () => `secret${++n}` };
    const a = ensureShopIdentity(defaultSave(), make);
    expect(a.shop.id).toBe('id1');
    expect(ensureShopIdentity(a, make)).toBe(a);
  });
});
