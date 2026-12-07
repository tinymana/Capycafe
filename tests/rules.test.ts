import { describe, expect, it } from 'vitest';
import { RECIPES, type IngredientId } from '../shared/data';
import {
  BLEND_MS,
  applyAction,
  createShift,
  endShiftEarly,
  sameIngredients,
  stationStatus,
  visibleOrders,
  type ActionResult,
  type GameAction,
  type ShiftState,
} from '../shared/rules';

function ok(r: ActionResult) {
  if (!r.ok) throw new Error(`expected ok, got ${r.error.code}: ${r.error.message}`);
  return r;
}

function act(state: ShiftState, action: GameAction, now = 0, actor: 'both' | 'blender' | 'counter' = 'both') {
  return applyAction(state, action, actor, now);
}

/** Play one order end to end and return the new state. */
function completeOrder(state: ShiftState, orderId: string, now: number): ShiftState {
  let s = state;
  const order = s.orders.find((o) => o.id === orderId)!;
  if (order.status === 'arriving') s = ok(act(s, { type: 'greet', orderId }, now)).state;
  s = ok(act(s, { type: 'selectOrder', orderId }, now)).state;
  s = ok(act(s, { type: 'clearBlender' }, now)).state;
  for (const ing of RECIPES[order.recipeId].ingredients) s = ok(act(s, { type: 'toggleIngredient', ingredient: ing }, now)).state;
  s = ok(act(s, { type: 'blend' }, now)).state;
  const drink = s.tray.find((d) => d.orderId === orderId)!;
  return ok(act(s, { type: 'serve', drinkId: drink.id, orderId }, now + BLEND_MS)).state;
}

describe('recipe matching', () => {
  it('ignores ingredient order but not missing or extra items', () => {
    expect(sameIngredients(['mango', 'strawberry'], ['strawberry', 'mango'])).toBe(true);
    expect(sameIngredients(['mango'], ['strawberry', 'mango'])).toBe(false);
    expect(sameIngredients(['mango', 'strawberry', 'ice'], ['strawberry', 'mango'])).toBe(false);
  });

  it('every recipe has a unique ingredient set built from the six ingredients', () => {
    const sets = Object.values(RECIPES).map((r) => [...r.ingredients].sort().join('+'));
    expect(new Set(sets).size).toBe(6);
  });

  it('a wrong blend explains what to add and remove and keeps the order', () => {
    let s = createShift({ shiftId: 's1', seed: 1, guided: true });
    const order = s.orders[0];
    expect(order.recipeId).toBe('berry-mango-splash');
    s = ok(act(s, { type: 'greet', orderId: order.id })).state;
    for (const i of ['strawberry', 'ice'] as IngredientId[]) s = ok(act(s, { type: 'toggleIngredient', ingredient: i })).state;
    const bad = act(s, { type: 'blend' });
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    expect(bad.error.code).toBe('recipe-mismatch');
    expect(bad.error.hint).toEqual({ missing: ['mango'], extra: ['ice'] });
    // Fix it by removing ice and adding mango — no penalty.
    s = ok(act(s, { type: 'toggleIngredient', ingredient: 'ice' })).state;
    s = ok(act(s, { type: 'toggleIngredient', ingredient: 'mango' })).state;
    const good = ok(act(s, { type: 'blend' }, 1000));
    expect(good.state.tray).toHaveLength(1);
    expect(good.state.tray[0]).toMatchObject({ orderId: order.id, recipeId: order.recipeId, readyAt: 1000 + BLEND_MS });
    expect(good.state.orders[0].status).toBe('blended');
    expect(good.state.tips).toBe(0);
  });

  it('cannot blend an order that has not been greeted', () => {
    const s = createShift({ shiftId: 's', seed: 3 });
    const r = act(s, { type: 'selectOrder', orderId: s.orders[0].id });
    expect(r.ok).toBe(false);
  });
});

describe('order fulfillment', () => {
  it('starts casual shifts with six orders and at most two visible', () => {
    const s = createShift({ shiftId: 's', seed: 42 });
    expect(s.totalOrders).toBe(6);
    expect(visibleOrders(s)).toHaveLength(2);
    expect(s.orders[0].customerId).not.toBe(s.orders[1].customerId);
    expect(s.orders[0].recipeId).not.toBe(s.orders[1].recipeId);
  });

  it('guided shifts show the first order alone', () => {
    const s = createShift({ shiftId: 's', seed: 42, guided: true });
    expect(visibleOrders(s)).toHaveLength(1);
    const after = completeOrder(s, s.orders[0].id, 0);
    expect(visibleOrders(after)).toHaveLength(2);
  });

  it('serving the wrong customer gives feedback and leaves the drink in the tray', () => {
    let s = createShift({ shiftId: 's', seed: 7 });
    const [a, b] = s.orders;
    s = ok(act(s, { type: 'greet', orderId: a.id })).state;
    s = ok(act(s, { type: 'greet', orderId: b.id })).state;
    s = ok(act(s, { type: 'selectOrder', orderId: a.id })).state;
    for (const i of RECIPES[a.recipeId].ingredients) s = ok(act(s, { type: 'toggleIngredient', ingredient: i })).state;
    s = ok(act(s, { type: 'blend' })).state;
    const drink = s.tray[0];
    const wrong = act(s, { type: 'serve', drinkId: drink.id, orderId: b.id }, BLEND_MS);
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) expect(wrong.error.code).toBe('wrong-customer');
    // State is untouched, so the drink can still go to the right customer.
    const right = ok(act(s, { type: 'serve', drinkId: drink.id, orderId: a.id }, BLEND_MS));
    expect(right.state.tips).toBe(a.tip);
    expect(right.events).toContainEqual({ type: 'served', orderId: a.id, customerId: a.customerId, tip: a.tip });
  });

  it('a drink cannot be served while still blending', () => {
    let s = createShift({ shiftId: 's', seed: 7 });
    const a = s.orders[0];
    s = completeOrderUntilBlend(s, a.id, 100);
    const early = act(s, { type: 'serve', drinkId: s.tray[0].id, orderId: a.id }, 200);
    expect(early.ok).toBe(false);
  });

  it('a full shift ends with a payout keyed by the shift id', () => {
    let s = createShift({ shiftId: 'shift-xyz', seed: 99, guided: true });
    let t = 0;
    while (!s.ended) {
      const next = visibleOrders(s)[0];
      s = completeOrder(s, next.id, (t += 5000));
    }
    expect(s.completed).toBe(6);
    expect(s.payout).toEqual({ payoutId: 'shift-xyz', tips: s.tips, completed: 6, total: 6, early: false, mode: 'relaxed' });
    expect(s.tips).toBeGreaterThanOrEqual(30);
    expect(act(s, { type: 'clearBlender' }).ok).toBe(false);
  });

  it('enforces station ownership', () => {
    const s = createShift({ shiftId: 's', seed: 1 });
    expect(act(s, { type: 'greet', orderId: s.orders[0].id }, 0, 'blender').ok).toBe(false);
    expect(act(s, { type: 'greet', orderId: s.orders[0].id }, 0, 'counter').ok).toBe(true);
    expect(act(s, { type: 'toggleIngredient', ingredient: 'ice' }, 0, 'counter').ok).toBe(false);
    expect(act(s, { type: 'bell', orderId: s.orders[0].id }, 0, 'counter').ok).toBe(true);
  });

  it('never mutates the previous state', () => {
    const s = createShift({ shiftId: 's', seed: 1 });
    const snapshot = JSON.stringify(s);
    act(s, { type: 'greet', orderId: s.orders[0].id });
    act(s, { type: 'toggleIngredient', ingredient: 'ice' });
    expect(JSON.stringify(s)).toBe(snapshot);
  });

  it('ends early with the tips earned so far', () => {
    let s = createShift({ shiftId: 'e', seed: 5 });
    s = completeOrder(s, s.orders[0].id, 0);
    const { state } = endShiftEarly(s);
    expect(state.payout).toMatchObject({ payoutId: 'e', completed: 1, early: true, tips: s.tips });
  });

  it('reports simple station statuses', () => {
    let s = createShift({ shiftId: 's', seed: 2 });
    expect(stationStatus(s, 'counter', 0).label).toBe('Greeting');
    s = completeOrderUntilBlend(s, s.orders[0].id, 0);
    expect(stationStatus(s, 'blender', 10).label).toBe('Blending');
    expect(stationStatus(s, 'counter', BLEND_MS + 1).label).toBe('Ready to serve');
  });
});

function completeOrderUntilBlend(state: ShiftState, orderId: string, now: number): ShiftState {
  let s = ok(act(state, { type: 'greet', orderId }, now)).state;
  s = ok(act(s, { type: 'selectOrder', orderId }, now)).state;
  const order = s.orders.find((o) => o.id === orderId)!;
  for (const i of RECIPES[order.recipeId].ingredients) s = ok(act(s, { type: 'toggleIngredient', ingredient: i }, now)).state;
  return ok(act(s, { type: 'blend' }, now)).state;
}
