// Capy Café shift rules. Pure functions shared by solo play (in the browser)
// and online rooms (on the server), so both modes play by exactly the same rules.

import {
  CUSTOMERS,
  CUSTOMER_IDS,
  GUIDED_RECIPE,
  INGREDIENTS,
  RECIPES,
  RECIPE_IDS,
  type CustomerId,
  type IngredientId,
  type RecipeId,
} from './data';
import {
  ARRIVAL_GAP_MS,
  GREET_BONUS_MS,
  PRICE,
  TIP_FOR_STARS,
  emptyStock,
  ordersForDay,
  patienceFor,
  starsFor,
  unitCost,
  type Stock,
} from './shop';

/** Relaxed: no timers. Shop: customers have patience, leave reviews and use up supplies. */
export type ShiftMode = 'relaxed' | 'shop';

export type Station = 'blender' | 'counter';
/** Who is acting. Solo players own both stations. */
export type Actor = Station | 'both';

export type OrderStatus = 'arriving' | 'ordered' | 'blended' | 'served' | 'left';

export interface Order {
  id: string;
  n: number;
  customerId: CustomerId;
  recipeId: RecipeId;
  status: OrderStatus;
  tip: number;
  /** Shop mode: when the customer walked up, how long they will wait, and when they give up (ms). */
  arrivedAt?: number;
  patienceMs?: number;
  deadline?: number;
  /** Review stars once served (or 1 if they left). */
  stars?: number;
}

export interface Review {
  orderId: string;
  customerId: CustomerId;
  stars: number;
}

export interface ShopDay {
  day: number;
  served: number;
  left: number;
  /** Every review of the day, in order (1–5 stars). */
  stars: number[];
  /** Who wrote each review (same order as stars). */
  reviews: Review[];
  sales: number;
  tipsExtra: number;
  stockUsed: Stock;
  suppliesCost: number;
  profit: number;
}

export interface Drink {
  id: string;
  orderId: string;
  recipeId: RecipeId;
  /** Blending animation finishes at this time (ms). The drink can be served after. */
  readyAt: number;
}

export interface Payout {
  /** Unique per shift. A device credits a payout id at most once. */
  payoutId: string;
  tips: number;
  completed: number;
  total: number;
  early: boolean;
  mode: ShiftMode;
  /** Shop mode only: the day's results for the shop's owner. */
  shop?: ShopDay;
}

export interface ShiftState {
  shiftId: string;
  seed: number;
  totalOrders: number;
  maxVisible: number;
  guided: boolean;
  spawned: number;
  orders: Order[];
  tray: Drink[];
  blender: { activeOrderId: string | null; ingredients: IngredientId[] };
  tips: number;
  completed: number;
  ended: boolean;
  payout: Payout | null;
  bell: { orderId: string; from: Actor; n: number } | null;
  /** Bumped on every accepted change. */
  rev: number;
  mode: ShiftMode;
  /** Shop mode fields. */
  day: number;
  stock: Stock | null;
  stockUsed: Stock;
  reviews: Review[];
  left: number;
  sales: number;
  tipsExtra: number;
  nextArrivalAt: number;
}

export type GameAction =
  | { type: 'greet'; orderId: string }
  | { type: 'selectOrder'; orderId: string }
  | { type: 'toggleIngredient'; ingredient: IngredientId }
  | { type: 'clearBlender' }
  | { type: 'blend' }
  | { type: 'serve'; drinkId: string; orderId: string }
  | { type: 'bell'; orderId: string };

export type GameEvent =
  | { type: 'arrived'; orderId: string }
  | { type: 'greeted'; orderId: string }
  | { type: 'blended'; drinkId: string; orderId: string }
  | { type: 'served'; orderId: string; customerId: CustomerId; tip: number; stars?: number }
  | { type: 'left'; orderId: string; customerId: CustomerId }
  | { type: 'bell'; orderId: string; from: Actor }
  | { type: 'shiftEnded'; payout: Payout };

export type ErrorCode =
  | 'wrong-station'
  | 'shift-over'
  | 'no-such-order'
  | 'no-such-drink'
  | 'not-arriving'
  | 'not-ready-to-blend'
  | 'no-order-selected'
  | 'empty-blender'
  | 'recipe-mismatch'
  | 'still-blending'
  | 'wrong-customer'
  | 'too-many-ingredients'
  | 'out-of-stock'
  | 'bad-action';

export interface RuleError {
  code: ErrorCode;
  message: string;
  hint?: { missing: IngredientId[]; extra: IngredientId[] };
}

export type ActionResult =
  | { ok: true; state: ShiftState; events: GameEvent[] }
  | { ok: false; error: RuleError };

export const BLEND_MS = 1400;
export const MAX_IN_BLENDER = 4;
export const CASUAL_ORDERS = 6;
export const CASUAL_MAX_VISIBLE = 2;

const STATION_FOR: Record<GameAction['type'], Station | null> = {
  greet: 'counter',
  serve: 'counter',
  selectOrder: 'blender',
  toggleIngredient: 'blender',
  clearBlender: 'blender',
  blend: 'blender',
  bell: null,
};

export function stationForAction(type: GameAction['type']): Station | null {
  return STATION_FOR[type];
}

// ---------------------------------------------------------------------------
// Small deterministic RNG so a shift seed always produces the same customers.

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(list: T[], rnd: () => number): T {
  return list[Math.floor(rnd() * list.length) % list.length];
}

// ---------------------------------------------------------------------------

export interface NewShiftOptions {
  shiftId: string;
  seed: number;
  guided?: boolean;
  totalOrders?: number;
  maxVisible?: number;
  mode?: ShiftMode;
  /** Shop mode: which day of the shop this is (sets busyness and patience). */
  day?: number;
  /** Shop mode: supplies on hand at opening. */
  stock?: Stock;
  /** Clock (ms) at opening; shop customers' patience is measured from it. */
  now?: number;
}

export function createShift(opts: NewShiftOptions): ShiftState {
  const mode = opts.mode ?? 'relaxed';
  const day = Math.max(1, opts.day ?? 1);
  const shop = mode === 'shop';
  const state: ShiftState = {
    shiftId: opts.shiftId,
    seed: opts.seed >>> 0,
    totalOrders: opts.totalOrders ?? (shop ? ordersForDay(day) : CASUAL_ORDERS),
    maxVisible: opts.maxVisible ?? CASUAL_MAX_VISIBLE,
    guided: shop ? false : (opts.guided ?? false),
    spawned: 0,
    orders: [],
    tray: [],
    blender: { activeOrderId: null, ingredients: [] },
    tips: 0,
    completed: 0,
    ended: false,
    payout: null,
    bell: null,
    rev: 0,
    mode,
    day,
    stock: shop ? { ...(opts.stock ?? emptyStock()) } : null,
    stockUsed: emptyStock(),
    reviews: [],
    left: 0,
    sales: 0,
    tipsExtra: 0,
    nextArrivalAt: opts.now ?? 0,
  };
  fillQueue(state, [], opts.now ?? 0);
  return state;
}

export function visibleOrders(state: ShiftState): Order[] {
  return state.orders.filter((o) => o.status !== 'served' && o.status !== 'left');
}

function isOpen(o: Order): boolean {
  return o.status !== 'served' && o.status !== 'left';
}

function effectiveMaxVisible(state: ShiftState): number {
  // The guided first order arrives alone so there is one clear thing to do.
  return state.guided && state.completed === 0 ? 1 : state.maxVisible;
}

function fillQueue(state: ShiftState, events: GameEvent[], now: number): void {
  const shop = state.mode === 'shop';
  while (state.spawned < state.totalOrders && visibleOrders(state).length < effectiveMaxVisible(state)) {
    // Shop customers walk up one at a time, a moment apart.
    if (shop && now < state.nextArrivalAt) break;
    const n = state.spawned;
    const rnd = mulberry32(state.seed + n * 7919);
    const visible = visibleOrders(state);
    const last = state.orders[state.orders.length - 1];
    const busyCustomers = new Set(visible.map((o) => o.customerId));
    if (last) busyCustomers.add(last.customerId);
    let customerChoices = CUSTOMER_IDS.filter((c) => !busyCustomers.has(c));
    if (customerChoices.length === 0) customerChoices = CUSTOMER_IDS.filter((c) => !visible.some((o) => o.customerId === c));
    const busyRecipes = new Set(visible.map((o) => o.recipeId));
    if (last) busyRecipes.add(last.recipeId);
    const recipeChoices = RECIPE_IDS.filter((r) => !busyRecipes.has(r));
    const recipeId = state.guided && n === 0 ? GUIDED_RECIPE : pick(recipeChoices, rnd);
    const customerId = state.guided && n === 0 ? 'dottie' : pick(customerChoices, rnd);
    const order: Order = {
      id: `o${n + 1}`,
      n,
      customerId,
      recipeId,
      status: 'arriving',
      tip: RECIPES[recipeId].tip,
    };
    if (shop) {
      order.arrivedAt = now;
      order.patienceMs = patienceFor(state.day);
      order.deadline = now + order.patienceMs;
      state.nextArrivalAt = now + ARRIVAL_GAP_MS;
    }
    state.orders.push(order);
    state.spawned++;
    events.push({ type: 'arrived', orderId: order.id });
  }
}

function clone(state: ShiftState): ShiftState {
  return structuredCloneSafe(state);
}

function structuredCloneSafe<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function fail(code: ErrorCode, message: string, hint?: RuleError['hint']): ActionResult {
  return { ok: false, error: hint ? { code, message, hint } : { code, message } };
}

export function sameIngredients(a: IngredientId[], b: IngredientId[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.every((v, i) => v === sb[i]);
}

export function ingredientDiff(have: IngredientId[], want: IngredientId[]) {
  return {
    missing: want.filter((i) => !have.includes(i)),
    extra: have.filter((i) => !want.includes(i)),
  };
}

function names(list: IngredientId[]): string {
  return list.map((i) => INGREDIENTS[i].name).join(' and ');
}

/** Apply one player action. Never mutates the input state. */
export function applyAction(state: ShiftState, action: GameAction, actor: Actor, now: number): ActionResult {
  if (!action || typeof action !== 'object' || !(action.type in STATION_FOR)) {
    return fail('bad-action', 'That move is not part of the game.');
  }
  const need = STATION_FOR[action.type];
  if (need && actor !== 'both' && actor !== need) {
    return fail('wrong-station', need === 'blender' ? 'That is a Blender job.' : 'That is a Counter job.');
  }
  if (state.ended) return fail('shift-over', 'The shift is over.');

  const next = clone(state);
  const events: GameEvent[] = [];
  const findOrder = (id: string) => next.orders.find((o) => o.id === id && isOpen(o));
  const shop = next.mode === 'shop';

  switch (action.type) {
    case 'greet': {
      const order = findOrder(action.orderId);
      if (!order) return fail('no-such-order', 'That customer already left.');
      if (order.status !== 'arriving') return fail('not-arriving', `${CUSTOMERS[order.customerId].name} already ordered.`);
      order.status = 'ordered';
      if (shop && order.deadline !== undefined && order.patienceMs) {
        order.deadline = Math.min(now + order.patienceMs, order.deadline + GREET_BONUS_MS);
      }
      if (!next.blender.activeOrderId) next.blender.activeOrderId = order.id;
      events.push({ type: 'greeted', orderId: order.id });
      break;
    }
    case 'selectOrder': {
      const order = findOrder(action.orderId);
      if (!order) return fail('no-such-order', 'That order is finished.');
      if (order.status !== 'ordered') {
        return fail(
          'not-ready-to-blend',
          order.status === 'arriving' ? 'Greet this customer at the Counter first.' : 'That drink is already made.',
        );
      }
      next.blender.activeOrderId = order.id;
      break;
    }
    case 'toggleIngredient': {
      if (!(action.ingredient in INGREDIENTS)) return fail('bad-action', 'Unknown ingredient.');
      const list = next.blender.ingredients;
      const at = list.indexOf(action.ingredient);
      if (at >= 0) list.splice(at, 1);
      else {
        if (list.length >= MAX_IN_BLENDER) return fail('too-many-ingredients', 'The blender is full! Tap a fruit to take it out.');
        if (shop && next.stock && next.stock[action.ingredient] < 1) {
          return fail('out-of-stock', `Out of ${INGREDIENTS[action.ingredient].name}! Restock before the next shift.`);
        }
        list.push(action.ingredient);
      }
      break;
    }
    case 'clearBlender': {
      next.blender.ingredients = [];
      break;
    }
    case 'blend': {
      const id = next.blender.activeOrderId;
      const order = id ? findOrder(id) : undefined;
      if (!order || order.status !== 'ordered') return fail('no-order-selected', 'Pick an order ticket first.');
      if (next.blender.ingredients.length === 0) return fail('empty-blender', 'Add the pictured fruit first.');
      const recipe = RECIPES[order.recipeId];
      if (!sameIngredients(next.blender.ingredients, recipe.ingredients)) {
        const hint = ingredientDiff(next.blender.ingredients, recipe.ingredients);
        const parts: string[] = [];
        if (hint.missing.length) parts.push(`add ${names(hint.missing)}`);
        if (hint.extra.length) parts.push(`take out ${names(hint.extra)}`);
        return fail('recipe-mismatch', `Almost! ${recipe.name} needs you to ${parts.join(' and ')}.`, hint);
      }
      if (shop && next.stock) {
        const missing = recipe.ingredients.find((i) => next.stock![i] < 1);
        if (missing) return fail('out-of-stock', `Out of ${INGREDIENTS[missing].name}! Restock before the next shift.`);
        for (const i of recipe.ingredients) {
          next.stock[i] -= 1;
          next.stockUsed[i] += 1;
        }
      }
      const drink: Drink = { id: `d${order.n + 1}`, orderId: order.id, recipeId: order.recipeId, readyAt: now + BLEND_MS };
      next.tray.push(drink);
      order.status = 'blended';
      next.blender.ingredients = [];
      const nextTicket = next.orders.find((o) => o.status === 'ordered');
      next.blender.activeOrderId = nextTicket ? nextTicket.id : null;
      events.push({ type: 'blended', drinkId: drink.id, orderId: order.id });
      break;
    }
    case 'serve': {
      const drink = next.tray.find((d) => d.id === action.drinkId);
      if (!drink) return fail('no-such-drink', 'That drink was already served.');
      const order = findOrder(action.orderId);
      if (!order) return fail('no-such-order', 'That customer already left.');
      if (now < drink.readyAt - 250) return fail('still-blending', 'Still blending… one moment!');
      if (drink.orderId !== order.id) {
        const owner = next.orders.find((o) => o.id === drink.orderId);
        const ownerName = owner ? CUSTOMERS[owner.customerId].name : 'someone else';
        return fail(
          'wrong-customer',
          `Oops! That ${RECIPES[drink.recipeId].name} is for ${ownerName}. ${CUSTOMERS[order.customerId].name} wants ${RECIPES[order.recipeId].name}.`,
        );
      }
      order.status = 'served';
      next.tray = next.tray.filter((d) => d.id !== drink.id);
      let earned = order.tip;
      if (shop && order.deadline !== undefined && order.patienceMs) {
        const stars = starsFor(Math.max(0, order.deadline - now) / order.patienceMs);
        const price = PRICE[order.recipeId];
        const extra = TIP_FOR_STARS[stars];
        earned = price + extra;
        order.stars = stars;
        next.sales += price;
        next.tipsExtra += extra;
        next.reviews.push({ orderId: order.id, customerId: order.customerId, stars });
      }
      next.tips += earned;
      next.completed += 1;
      if (next.bell?.orderId === order.id) next.bell = null;
      events.push({ type: 'served', orderId: order.id, customerId: order.customerId, tip: earned, ...(shop ? { stars: order.stars } : {}) });
      afterCustomerGone(next, events, now);
      break;
    }
    case 'bell': {
      const order = findOrder(action.orderId);
      if (!order) return fail('no-such-order', 'That order is finished.');
      next.bell = { orderId: order.id, from: actor, n: (state.bell?.n ?? 0) + 1 };
      events.push({ type: 'bell', orderId: order.id, from: actor });
      break;
    }
  }

  next.rev = state.rev + 1;
  return { ok: true, state: next, events };
}

/** A customer was served or walked off: end the shift if that was the last one, else call the next. */
function afterCustomerGone(state: ShiftState, events: GameEvent[], now: number): void {
  if (state.completed + state.left >= state.totalOrders) {
    finish(state, false, events);
    return;
  }
  if (state.mode === 'shop') state.nextArrivalAt = Math.max(state.nextArrivalAt, now + ARRIVAL_GAP_MS);
  fillQueue(state, events, now);
}

function finish(state: ShiftState, early: boolean, events: GameEvent[]): void {
  state.ended = true;
  state.payout = {
    payoutId: state.shiftId,
    tips: state.tips,
    completed: state.completed,
    total: state.totalOrders,
    early,
    mode: state.mode,
  };
  if (state.mode === 'shop') {
    const suppliesCost = Math.round(
      (Object.keys(state.stockUsed) as IngredientId[]).reduce((sum, i) => sum + state.stockUsed[i] * unitCost(i), 0),
    );
    state.payout.shop = {
      day: state.day,
      served: state.completed,
      left: state.left,
      stars: state.reviews.map((r) => r.stars),
      reviews: state.reviews.map((r) => ({ ...r })),
      sales: state.sales,
      tipsExtra: state.tipsExtra,
      stockUsed: { ...state.stockUsed },
      suppliesCost,
      profit: state.tips - suppliesCost,
    };
  }
  events.push({ type: 'shiftEnded', payout: state.payout });
}

/**
 * Advance the clock in shop mode: impatient customers leave with a 1-star review and new
 * ones walk up. Returns null when nothing changed (always, in relaxed mode).
 */
export function tickShift(state: ShiftState, now: number): { state: ShiftState; events: GameEvent[] } | null {
  if (state.mode !== 'shop' || state.ended) return null;
  const leaving = state.orders.filter((o) => isOpen(o) && o.deadline !== undefined && now >= o.deadline);
  const wantsArrival =
    state.spawned < state.totalOrders && visibleOrders(state).length < effectiveMaxVisible(state) && now >= state.nextArrivalAt;
  if (!leaving.length && !wantsArrival) return null;
  const next = clone(state);
  const events: GameEvent[] = [];
  for (const gone of leaving) {
    const o = next.orders.find((x) => x.id === gone.id)!;
    o.status = 'left';
    o.stars = 1;
    next.left += 1;
    next.reviews.push({ orderId: o.id, customerId: o.customerId, stars: 1 });
    next.tray = next.tray.filter((d) => d.orderId !== o.id);
    if (next.blender.activeOrderId === o.id) {
      const another = next.orders.find((x) => x.status === 'ordered');
      next.blender.activeOrderId = another ? another.id : null;
    }
    if (next.bell?.orderId === o.id) next.bell = null;
    events.push({ type: 'left', orderId: o.id, customerId: o.customerId });
    afterCustomerGone(next, events, now);
    if (next.ended) break;
  }
  if (!next.ended) fillQueue(next, events, now);
  next.rev = state.rev + 1;
  return { state: next, events };
}

/** Move every timer forward by `ms` (used to freeze patience while a shift is paused). */
export function shiftClock(state: ShiftState, ms: number): ShiftState {
  if (ms <= 0) return state;
  const next = clone(state);
  for (const o of next.orders) {
    if (o.arrivedAt !== undefined) o.arrivedAt += ms;
    if (o.deadline !== undefined) o.deadline += ms;
  }
  for (const d of next.tray) d.readyAt += ms;
  next.nextArrivalAt += ms;
  next.rev = state.rev + 1;
  return next;
}

/** Patience left for a shop customer, 0..1 (1 in relaxed mode). */
export function patienceLeft(order: Order, now: number): number {
  if (order.deadline === undefined || !order.patienceMs) return 1;
  return Math.max(0, Math.min(1, (order.deadline - now) / order.patienceMs));
}

/** End a shift before all orders are served (e.g. the partner left). Tips earned so far still pay out. */
export function endShiftEarly(state: ShiftState): { state: ShiftState; events: GameEvent[] } {
  if (state.ended) return { state, events: [] };
  const next = clone(state);
  const events: GameEvent[] = [];
  finish(next, true, events);
  next.rev = state.rev + 1;
  return { state: next, events };
}

// ---------------------------------------------------------------------------
// Derived views

export interface StationStatus {
  label: string;
  busy: boolean;
}

export function stationStatus(state: ShiftState, station: Station, now: number): StationStatus {
  if (state.ended) return { label: 'Shift done!', busy: false };
  if (station === 'blender') {
    if (state.tray.some((d) => d.readyAt > now)) return { label: 'Blending', busy: true };
    if (state.blender.ingredients.length > 0) return { label: 'Adding fruit', busy: true };
    if (state.orders.some((o) => o.status === 'ordered')) return { label: 'Next order up', busy: true };
    return { label: 'Waiting for orders', busy: false };
  }
  if (state.tray.some((d) => d.readyAt <= now)) return { label: 'Ready to serve', busy: true };
  if (state.orders.some((o) => o.status === 'arriving')) return { label: 'Greeting', busy: true };
  return { label: 'Waiting for drinks', busy: false };
}

/** Badge counts for the solo station tabs. */
export function stationWork(state: ShiftState, now: number): Record<Station, number> {
  return {
    blender: state.orders.filter((o) => o.status === 'ordered').length,
    counter:
      state.orders.filter((o) => o.status === 'arriving').length + state.tray.filter((d) => d.readyAt <= now + 250).length,
  };
}
