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

export type Station = 'blender' | 'counter';
/** Who is acting. Solo players own both stations. */
export type Actor = Station | 'both';

export type OrderStatus = 'arriving' | 'ordered' | 'blended' | 'served';

export interface Order {
  id: string;
  n: number;
  customerId: CustomerId;
  recipeId: RecipeId;
  status: OrderStatus;
  tip: number;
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
  | { type: 'served'; orderId: string; customerId: CustomerId; tip: number }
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
}

export function createShift(opts: NewShiftOptions): ShiftState {
  const state: ShiftState = {
    shiftId: opts.shiftId,
    seed: opts.seed >>> 0,
    totalOrders: opts.totalOrders ?? CASUAL_ORDERS,
    maxVisible: opts.maxVisible ?? CASUAL_MAX_VISIBLE,
    guided: opts.guided ?? false,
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
  };
  fillQueue(state, []);
  return state;
}

export function visibleOrders(state: ShiftState): Order[] {
  return state.orders.filter((o) => o.status !== 'served');
}

function effectiveMaxVisible(state: ShiftState): number {
  // The guided first order arrives alone so there is one clear thing to do.
  return state.guided && state.completed === 0 ? 1 : state.maxVisible;
}

function fillQueue(state: ShiftState, events: GameEvent[]): void {
  while (state.spawned < state.totalOrders && visibleOrders(state).length < effectiveMaxVisible(state)) {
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
  const findOrder = (id: string) => next.orders.find((o) => o.id === id && o.status !== 'served');

  switch (action.type) {
    case 'greet': {
      const order = findOrder(action.orderId);
      if (!order) return fail('no-such-order', 'That customer already left.');
      if (order.status !== 'arriving') return fail('not-arriving', `${CUSTOMERS[order.customerId].name} already ordered.`);
      order.status = 'ordered';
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
      next.tips += order.tip;
      next.completed += 1;
      if (next.bell?.orderId === order.id) next.bell = null;
      events.push({ type: 'served', orderId: order.id, customerId: order.customerId, tip: order.tip });
      if (next.completed >= next.totalOrders) {
        finish(next, false, events);
      } else {
        fillQueue(next, events);
      }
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

function finish(state: ShiftState, early: boolean, events: GameEvent[]): void {
  state.ended = true;
  state.payout = {
    payoutId: state.shiftId,
    tips: state.tips,
    completed: state.completed,
    total: state.totalOrders,
    early,
  };
  events.push({ type: 'shiftEnded', payout: state.payout });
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
