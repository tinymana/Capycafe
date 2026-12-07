import { describe, expect, it } from 'vitest';
import { emptyStock } from '../shared/shop';
import { fetchBoard, submitPending } from '../src/leaderboard';
import { creditPayout, defaultSave, ensureShopIdentity, setShopName, type SaveData } from '../src/save';

function shopWithDays(n: number): SaveData {
  let save = setShopName(ensureShopIdentity(defaultSave(), { id: () => '11111111-1111-4111-8111-111111111111', secret: () => 'x'.repeat(32) }), [1, 2, 3]);
  for (let i = 0; i < n; i++) {
    save = creditPayout(save, {
      payoutId: `day-${i}`,
      tips: 50,
      completed: 4,
      shop: { day: i + 1, served: 4, left: 1, stars: [5, 4, 5, 3, 1], reviews: [], sales: 40, tipsExtra: 10, stockUsed: emptyStock(), suppliesCost: 6, profit: 44 },
    }).save;
  }
  return save;
}

const board = { kind: 'rating', top: [{ name: [1, 2, 3], rating: '4.50', reviews: 12, profit: 90, bestDay: 50, days: 3, rank: 1, me: true }], me: null, shops: 1 };

function fakeFetch(responses: Array<number | 'offline'>) {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    const r = responses.shift() ?? 200;
    if (r === 'offline') throw new TypeError('Failed to fetch');
    return new Response(r === 200 ? JSON.stringify(board) : '{"message":"bad stars"}', { status: r });
  }) as unknown as typeof fetch;
  return { fn, calls };
}

describe('leaderboard client', () => {
  it('sends each pending day with the shop id, secret and word-number name', async () => {
    const save = shopWithDays(2);
    const f = fakeFetch([200, 200]);
    const r = await submitPending(save, f.fn);
    expect(r.sent).toBe(2);
    expect(r.save.shop.pending).toEqual([]);
    expect(f.calls[0].url).toContain('/rpc/capycafe_submit_day');
    expect(f.calls[0].body).toMatchObject({ p_shop: save.shop.id, p_name: [1, 2, 3], p_payout: 'day-0', p_served: 4, p_left: 1, p_stars: [5, 4, 5, 3, 1], p_profit: 44 });
  });

  it('keeps days queued while offline and drops days the server refuses', async () => {
    const offline = await submitPending(shopWithDays(2), fakeFetch(['offline']).fn);
    expect(offline.sent).toBe(0);
    expect(offline.save.shop.pending).toHaveLength(2);
    const refused = await submitPending(shopWithDays(2), fakeFetch([400, 200]).fn);
    expect(refused.sent).toBe(1);
    expect(refused.save.shop.pending).toHaveLength(0);
  });

  it('does nothing for a shop without a name or identity', async () => {
    const f = fakeFetch([]);
    const r = await submitPending(defaultSave(), f.fn);
    expect(r.sent).toBe(0);
    expect(f.calls).toHaveLength(0);
  });

  it('reads the board and turns ratings into numbers', async () => {
    const b = await fetchBoard('rating', null, fakeFetch([200]).fn);
    expect(b!.top[0].rating).toBe(4.5);
    expect(await fetchBoard('profit', null, fakeFetch(['offline']).fn)).toBeNull();
  });
});
