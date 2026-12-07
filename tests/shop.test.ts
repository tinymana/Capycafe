import { describe, expect, it } from 'vitest';
import { RECIPES } from '../shared/data';
import { BLEND_MS, applyAction, createShift, shiftClock, tickShift, visibleOrders, type ActionResult, type ShiftState } from '../shared/rules';
import {
  ARRIVAL_GAP_MS,
  GREET_BONUS_MS,
  PRICE,
  STARTER_STOCK,
  TIP_FOR_STARS,
  emptyStock,
  ordersForDay,
  patienceFor,
  ratingOf,
  reviewLine,
  shopNameText,
  starsFor,
  validShopName,
} from '../shared/shop';

const T0 = 1_000_000;
const ok = (r: ActionResult) => {
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r;
};
const shop = (over: Partial<Parameters<typeof createShift>[0]> = {}) =>
  createShift({ shiftId: 'day1', seed: 11, mode: 'shop', day: 1, stock: { ...STARTER_STOCK }, now: T0, ...over });

function makeAndServe(s: ShiftState, orderId: string, now: number): ShiftState {
  const o = s.orders.find((x) => x.id === orderId)!;
  if (o.status === 'arriving') s = ok(applyAction(s, { type: 'greet', orderId }, 'both', now)).state;
  s = ok(applyAction(s, { type: 'selectOrder', orderId }, 'both', now)).state;
  for (const i of RECIPES[o.recipeId].ingredients) s = ok(applyAction(s, { type: 'toggleIngredient', ingredient: i }, 'both', now)).state;
  s = ok(applyAction(s, { type: 'blend' }, 'both', now)).state;
  const d = s.tray.find((x) => x.orderId === orderId)!;
  return ok(applyAction(s, { type: 'serve', drinkId: d.id, orderId }, 'both', now + BLEND_MS)).state;
}

describe('shop mode', () => {
  it('opens with one customer, the next walks up after a short gap', () => {
    let s = shop();
    expect(s.totalOrders).toBe(ordersForDay(1));
    expect(visibleOrders(s)).toHaveLength(1);
    expect(s.orders[0].deadline).toBe(T0 + patienceFor(1));
    expect(tickShift(s, T0 + 100)).toBeNull();
    s = tickShift(s, T0 + ARRIVAL_GAP_MS)!.state;
    expect(visibleOrders(s)).toHaveLength(2);
  });

  it('a customer who waits too long leaves with a 1-star review', () => {
    let s = shop();
    const first = s.orders[0];
    const r = tickShift(s, first.deadline!)!;
    s = r.state;
    expect(r.events).toContainEqual({ type: 'left', orderId: first.id, customerId: first.customerId });
    expect(s.orders[0].status).toBe('left');
    expect(s.left).toBe(1);
    expect(s.reviews).toEqual([{ orderId: first.id, customerId: first.customerId, stars: 1 }]);
    expect(visibleOrders(s).some((o) => o.id === first.id)).toBe(false);
  });

  it('greeting buys a little patience, capped at a full bar', () => {
    let s = shop();
    const o = s.orders[0];
    s = ok(applyAction(s, { type: 'greet', orderId: o.id }, 'both', T0 + 20_000)).state;
    expect(s.orders[0].deadline).toBe(o.deadline! + GREET_BONUS_MS);
    const fresh = shop();
    const g = ok(applyAction(fresh, { type: 'greet', orderId: fresh.orders[0].id }, 'both', T0)).state;
    expect(g.orders[0].deadline).toBe(T0 + patienceFor(1));
  });

  it('a quick serve earns the price plus a 5-star tip; a slow one earns fewer stars', () => {
    let s = shop();
    const o = s.orders[0];
    s = makeAndServe(s, o.id, T0 + 1000);
    expect(s.reviews[0].stars).toBe(5);
    expect(s.tips).toBe(PRICE[o.recipeId] + TIP_FOR_STARS[5]);
    expect(s.sales).toBe(PRICE[o.recipeId]);

    let slow = shop();
    const p = slow.orders[0];
    slow = makeAndServe(slow, p.id, p.deadline! - BLEND_MS - 2000);
    expect(slow.reviews[0].stars).toBeLessThanOrEqual(3);
  });

  it('uses up supplies and refuses fruit that has run out', () => {
    let s = shop({ stock: emptyStock() });
    const o = s.orders[0];
    s = ok(applyAction(s, { type: 'greet', orderId: o.id }, 'both', T0)).state;
    const r = applyAction(s, { type: 'toggleIngredient', ingredient: RECIPES[o.recipeId].ingredients[0] }, 'both', T0);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('out-of-stock');

    let full = shop();
    const q = full.orders[0];
    full = makeAndServe(full, q.id, T0 + 500);
    for (const i of RECIPES[q.recipeId].ingredients) {
      expect(full.stock![i]).toBe(STARTER_STOCK[i] - 1);
      expect(full.stockUsed[i]).toBe(1);
    }
  });

  it('ends the day when every customer is served or gone, with a shop summary', () => {
    let s = shop({ totalOrders: 3 });
    const tick = (st: ShiftState, now: number) => tickShift(st, now)?.state ?? st;
    let t = T0;
    // Serve the first, let the second leave, serve the third.
    s = makeAndServe(s, s.orders[0].id, (t += 500));
    t += BLEND_MS + ARRIVAL_GAP_MS + 10;
    s = tick(s, t);
    const second = visibleOrders(s)[0];
    expect(second).toBeTruthy();
    t = second.deadline!;
    s = tick(s, t);
    t += ARRIVAL_GAP_MS + 10;
    s = tick(s, t);
    const third = visibleOrders(s)[0];
    expect(third.id).not.toBe(second.id);
    s = makeAndServe(s, third.id, t + 500);
    expect(s.ended).toBe(true);
    const day = s.payout!.shop!;
    expect(day.served).toBe(2);
    expect(day.left).toBe(1);
    expect(day.stars).toHaveLength(3);
    expect(day.stars).toContain(1);
    expect(day.suppliesCost).toBeGreaterThan(0);
    expect(day.profit).toBe(s.tips - day.suppliesCost);
    expect(s.payout!.mode).toBe('shop');
  });

  it('freezing the clock keeps patience while paused', () => {
    const s = shop();
    const later = shiftClock(s, 30_000);
    expect(later.orders[0].deadline).toBe(s.orders[0].deadline! + 30_000);
    expect(tickShift(later, s.orders[0].deadline!)?.events.some((e) => e.type === 'left')).toBeFalsy();
  });

  it('relaxed mode never ticks', () => {
    const s = createShift({ shiftId: 'r', seed: 1 });
    expect(tickShift(s, Number.MAX_SAFE_INTEGER)).toBeNull();
  });
});

describe('shop helpers', () => {
  it('stars, rating and review lines', () => {
    expect([1, 0.6, 0.4, 0.2, 0.05].map(starsFor)).toEqual([5, 5, 4, 3, 2]);
    expect(ratingOf([])).toBeNull();
    expect(ratingOf([5, 4, 3])).toBe(4);
    expect(ratingOf([...Array(60).fill(1), ...Array(50).fill(5)])).toBe(5); // only the last 50 count
    expect(reviewLine(1, 'o1', 'dottie')).toBe(reviewLine(1, 'o1', 'dottie'));
  });

  it('shop names come only from the word lists', () => {
    expect(validShopName([0, 0, 0])).toBe(true);
    expect(validShopName([99, 0, 0])).toBe(false);
    expect(validShopName(['Sunny', 0, 0])).toBe(false);
    expect(shopNameText([0, 0, 0])).toBe('Sunny Mango Café');
  });

  it('later days are busier and less patient', () => {
    expect(ordersForDay(5)).toBeGreaterThan(ordersForDay(1));
    expect(patienceFor(5)).toBeLessThan(patienceFor(1));
    expect(patienceFor(100)).toBeGreaterThanOrEqual(34_000);
  });
});
