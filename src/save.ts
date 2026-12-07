// Device-local save: wallet, owned décor, equipped décor and claimed payouts.
// Stored as versioned JSON in localStorage. Each device keeps its own café.

import {
  DECOR_BY_ID,
  STARTER_EQUIPPED,
  STARTER_OWNED,
  sanitizeEquipped,
  type DecorSlot,
  type Equipped,
} from '../shared/decor';
import type { Payout } from '../shared/rules';
import {
  CRATE_PRICE,
  CRATE_UNITS,
  MAX_STOCK,
  RECENT_REVIEWS,
  STARTER_STOCK,
  sanitizeStock,
  validShopName,
  type ShopName,
  type Stock,
} from '../shared/shop';
import type { IngredientId } from '../shared/data';

export const SAVE_KEY = 'capycafe.save';
export const BACKUP_KEY = 'capycafe.save.backup';
export const SAVE_VERSION = 2;
/** Older claimed payout ids are dropped after this many; plenty for replay protection. */
export const MAX_CLAIMED = 200;

/** A day's result waiting to be sent to the Top Smoothie Shops leaderboard. */
export interface PendingDay {
  payoutId: string;
  day: number;
  served: number;
  left: number;
  stars: number[];
  profit: number;
}

/** "Run the Shop" progress on this device. */
export interface ShopProfile {
  /** Leaderboard identity: a random id and a secret only this device knows. */
  id: string | null;
  secret: string | null;
  name: ShopName | null;
  days: number;
  served: number;
  left: number;
  /** The most recent review stars; their average is the shop's rating. */
  stars: number[];
  stock: Stock;
  totalProfit: number;
  bestDay: number;
  pending: PendingDay[];
}

export interface SaveData {
  version: typeof SAVE_VERSION;
  coins: number;
  owned: string[];
  equipped: Equipped;
  claimedPayouts: string[];
  tutorialDone: boolean;
  muted: boolean;
  /** Background music on (separate from sound effects). */
  music: boolean;
  shop: ShopProfile;
  stats: { shifts: number; orders: number; tipsEarned: number };
}

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function defaultSave(): SaveData {
  return {
    version: SAVE_VERSION,
    coins: 0,
    owned: [...STARTER_OWNED],
    equipped: { ...STARTER_EQUIPPED },
    claimedPayouts: [],
    tutorialDone: false,
    muted: false,
    music: true,
    shop: defaultShop(),
    stats: { shifts: 0, orders: 0, tipsEarned: 0 },
  };
}

export function defaultShop(): ShopProfile {
  return {
    id: null,
    secret: null,
    name: null,
    days: 0,
    served: 0,
    left: 0,
    stars: [],
    stock: { ...STARTER_STOCK },
    totalProfit: 0,
    bestDay: 0,
    pending: [],
  };
}

/**
 * Step-by-step upgrades from older save versions: `n: (raw) => raw at version n + 1`.
 */
export const MIGRATIONS: Record<number, (raw: Record<string, unknown>) => Record<string, unknown>> = {
  // v2 (Run the Shop): every existing café gets a shop with one crate of each supply.
  1: (raw) => ({ ...raw, version: 2, music: raw.music !== false, shop: defaultShop() }),
};

function int(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;
}

/** Bring any parsed save object up to the current version and repair bad fields. */
export function migrateSave(
  raw: unknown,
  migrations: Record<number, (raw: Record<string, unknown>) => Record<string, unknown>> = MIGRATIONS,
  target: number = SAVE_VERSION,
): { save: SaveData; status: 'ok' | 'migrated' | 'reset' } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { save: defaultSave(), status: 'reset' };
  let obj = raw as Record<string, unknown>;
  let version = int(obj.version, 0);
  if (version === 0 || version > target) return { save: defaultSave(), status: 'reset' };
  let status: 'ok' | 'migrated' = 'ok';
  while (version < target) {
    const step = migrations[version];
    if (!step) return { save: defaultSave(), status: 'reset' };
    obj = step(obj);
    version += 1;
    status = 'migrated';
  }

  const owned = Array.isArray(obj.owned)
    ? [...new Set(obj.owned.filter((id): id is string => typeof id === 'string' && id in DECOR_BY_ID))]
    : [];
  for (const id of STARTER_OWNED) if (!owned.includes(id)) owned.push(id);
  const equipped = sanitizeEquipped(obj.equipped);
  for (const slot of Object.keys(equipped) as DecorSlot[]) {
    if (!owned.includes(equipped[slot]!)) delete equipped[slot];
  }
  if (!equipped.counter) equipped.counter = STARTER_EQUIPPED.counter;
  const claimed = Array.isArray(obj.claimedPayouts)
    ? obj.claimedPayouts.filter((id): id is string => typeof id === 'string').slice(-MAX_CLAIMED)
    : [];
  const statsRaw = (obj.stats && typeof obj.stats === 'object' ? obj.stats : {}) as Record<string, unknown>;
  const save: SaveData = {
    version: SAVE_VERSION,
    coins: int(obj.coins, 0),
    owned,
    equipped,
    claimedPayouts: claimed,
    tutorialDone: obj.tutorialDone === true,
    muted: obj.muted === true,
    music: obj.music !== false,
    shop: sanitizeShop(obj.shop),
    stats: {
      shifts: int(statsRaw.shifts, 0),
      orders: int(statsRaw.orders, 0),
      tipsEarned: int(statsRaw.tipsEarned, 0),
    },
  };
  return { save, status };
}

function sanitizeShop(raw: unknown): ShopProfile {
  const base = defaultShop();
  if (!raw || typeof raw !== 'object') return base;
  const o = raw as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);
  const stars = Array.isArray(o.stars) ? o.stars.filter((n): n is number => Number.isInteger(n) && n >= 1 && n <= 5).slice(-RECENT_REVIEWS) : [];
  const pending = Array.isArray(o.pending)
    ? o.pending.filter(
        (p): p is PendingDay =>
          !!p && typeof p === 'object' && typeof (p as PendingDay).payoutId === 'string' && Array.isArray((p as PendingDay).stars),
      ).slice(-20)
    : [];
  return {
    id: str(o.id, 64),
    secret: str(o.secret, 128),
    name: validShopName(o.name) ? o.name : null,
    days: int(o.days, 0),
    served: int(o.served, 0),
    left: int(o.left, 0),
    stars,
    stock: sanitizeStock(o.stock, base.stock),
    totalProfit: typeof o.totalProfit === 'number' && Number.isFinite(o.totalProfit) ? Math.round(o.totalProfit) : 0,
    bestDay: typeof o.bestDay === 'number' && Number.isFinite(o.bestDay) ? Math.round(o.bestDay) : 0,
    pending,
  };
}

export function loadSave(store: KeyValueStore): SaveData {
  let text: string | null = null;
  try {
    text = store.getItem(SAVE_KEY);
  } catch {
    return defaultSave();
  }
  if (text == null) return defaultSave();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  const { save, status } = migrateSave(parsed);
  if (status === 'reset') {
    // Keep the unreadable (or newer-version) save so nothing is silently lost.
    try {
      store.setItem(BACKUP_KEY, text);
    } catch {
      /* storage full or blocked */
    }
  }
  if (status !== 'ok') writeSave(store, save);
  return save;
}

export function writeSave(store: KeyValueStore, save: SaveData): boolean {
  try {
    store.setItem(SAVE_KEY, JSON.stringify(save));
    return true;
  } catch {
    return false;
  }
}

export type PurchaseResult =
  | { ok: true; save: SaveData }
  | { ok: false; reason: 'unknown-item' | 'already-owned' | 'not-enough-coins' };

export function purchase(save: SaveData, itemId: string): PurchaseResult {
  const item = DECOR_BY_ID[itemId];
  if (!item) return { ok: false, reason: 'unknown-item' };
  if (save.owned.includes(itemId)) return { ok: false, reason: 'already-owned' };
  if (save.coins < item.price) return { ok: false, reason: 'not-enough-coins' };
  return {
    ok: true,
    save: {
      ...save,
      coins: save.coins - item.price,
      owned: [...save.owned, itemId],
      equipped: { ...save.equipped, [item.slot]: itemId },
    },
  };
}

export function equip(save: SaveData, itemId: string): SaveData {
  const item = DECOR_BY_ID[itemId];
  if (!item || !save.owned.includes(itemId)) return save;
  return { ...save, equipped: { ...save.equipped, [item.slot]: itemId } };
}

export function unequip(save: SaveData, slot: DecorSlot): SaveData {
  if (slot === 'counter') return save; // the counter always has paint
  const equipped = { ...save.equipped };
  delete equipped[slot];
  return { ...save, equipped };
}

/**
 * Credit a shift payout exactly once per payout id. In shop mode the shop's owner (solo, or
 * the co-op host) also records the day: reviews, supplies used, profit, and a leaderboard entry.
 */
export function creditPayout(
  save: SaveData,
  payout: Pick<Payout, 'payoutId' | 'tips' | 'completed'> & { shop?: Payout['shop'] },
  opts: { ownShop?: boolean } = {},
): { save: SaveData; credited: boolean } {
  const payoutId = payout.payoutId;
  if (!payoutId || save.claimedPayouts.includes(payoutId)) return { save, credited: false };
  const amount = Math.max(0, Math.floor(payout.tips));
  let shop = save.shop;
  const day = payout.shop;
  if (day && opts.ownShop !== false) {
    const stock = { ...shop.stock };
    for (const i of Object.keys(stock) as IngredientId[]) stock[i] = Math.max(0, stock[i] - (day.stockUsed[i] ?? 0));
    shop = {
      ...shop,
      days: shop.days + 1,
      served: shop.served + day.served,
      left: shop.left + day.left,
      stars: [...shop.stars, ...day.stars].slice(-RECENT_REVIEWS),
      stock,
      totalProfit: shop.totalProfit + day.profit,
      bestDay: Math.max(shop.bestDay, day.profit),
      pending: [
        ...shop.pending,
        { payoutId, day: day.day, served: day.served, left: day.left, stars: day.stars, profit: day.profit },
      ].slice(-20),
    };
  }
  return {
    credited: true,
    save: {
      ...save,
      coins: save.coins + amount,
      claimedPayouts: [...save.claimedPayouts, payoutId].slice(-MAX_CLAIMED),
      shop,
      stats: {
        shifts: save.stats.shifts + 1,
        orders: save.stats.orders + Math.max(0, payout.completed),
        tipsEarned: save.stats.tipsEarned + amount,
      },
    },
  };
}

export type CrateResult = { ok: true; save: SaveData } | { ok: false; reason: 'not-enough-coins' | 'full' };

/** Buy one crate of an ingredient for the shop. */
export function buyCrate(save: SaveData, ing: IngredientId): CrateResult {
  const price = CRATE_PRICE[ing];
  if (save.shop.stock[ing] + CRATE_UNITS > MAX_STOCK) return { ok: false, reason: 'full' };
  if (save.coins < price) return { ok: false, reason: 'not-enough-coins' };
  return {
    ok: true,
    save: { ...save, coins: save.coins - price, shop: { ...save.shop, stock: { ...save.shop.stock, [ing]: save.shop.stock[ing] + CRATE_UNITS } } },
  };
}

/** Capy's piggy bank: a free crate of everything when the shop is broke and can't make anything. */
export function needsRescue(save: SaveData, cheapestCrate = Math.min(...Object.values(CRATE_PRICE))): boolean {
  const s = save.shop.stock;
  const canMakeSomething = s.strawberry && s.mango; // Berry Mango Splash needs just two things
  return save.coins < cheapestCrate && !canMakeSomething && !Object.values(s).some((n) => n >= 3);
}

export function rescue(save: SaveData): SaveData {
  if (!needsRescue(save)) return save;
  return { ...save, shop: { ...save.shop, stock: { ...STARTER_STOCK } } };
}

export function setShopName(save: SaveData, name: ShopName): SaveData {
  return validShopName(name) ? { ...save, shop: { ...save.shop, name } } : save;
}

/** Give the shop its leaderboard id and secret the first time it needs them. */
export function ensureShopIdentity(save: SaveData, make: { id: () => string; secret: () => string }): SaveData {
  if (save.shop.id && save.shop.secret) return save;
  return { ...save, shop: { ...save.shop, id: save.shop.id ?? make.id(), secret: save.shop.secret ?? make.secret() } };
}

export function dropPending(save: SaveData, payoutId: string): SaveData {
  return { ...save, shop: { ...save.shop, pending: save.shop.pending.filter((p) => p.payoutId !== payoutId) } };
}
