// Top Smoothie Shops: the shared leaderboard in Supabase (tiny-mana-jams project).
// Everything goes through two database functions that check each day before counting it;
// the tables themselves can't be read or written directly.

import type { ShopName } from '../shared/shop';
import { dropPending, type PendingDay, type SaveData } from './save';

// Public values, safe in the browser (the publishable key only allows what the functions allow).
const SUPABASE_URL = 'https://epvpekylasvxoipxyvku.supabase.co';
const SUPABASE_KEY = 'sb_publishable_TLoH_YF1GCoDR4ts-hPLnQ_N12xZ-YT';

export type BoardKind = 'rating' | 'profit';

export interface BoardRow {
  name: ShopName;
  rating: number;
  reviews: number;
  profit: number;
  bestDay: number;
  days: number;
  rank: number;
  me: boolean;
}

export interface Board {
  kind: BoardKind;
  top: BoardRow[];
  me: { ratingRank: number | null; profitRank: number; rating: number; reviews: number; profit: number } | null;
  shops: number;
}

type Fetch = typeof fetch;

async function rpc<T>(fn: string, body: unknown, fetcher: Fetch): Promise<{ ok: true; data: T } | { ok: false; permanent: boolean; message: string }> {
  try {
    const res = await fetcher(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.ok) return { ok: true, data: (await res.json()) as T };
    const text = await res.text();
    // 4xx from our own checks (bad stars, not your shop…) won't succeed if retried.
    return { ok: false, permanent: res.status >= 400 && res.status < 500 && res.status !== 429, message: text.slice(0, 200) };
  } catch (err) {
    return { ok: false, permanent: false, message: String(err) };
  }
}

export async function fetchBoard(kind: BoardKind, shopId: string | null, fetcher: Fetch = fetch): Promise<Board | null> {
  const r = await rpc<Board>('capycafe_board', { p_kind: kind, p_shop: shopId }, fetcher);
  if (!r.ok) return null;
  return { ...r.data, top: r.data.top.map((row) => ({ ...row, rating: Number(row.rating) })) };
}

/**
 * Send every finished day that hasn't reached the leaderboard yet. Days that fail because of
 * the network stay queued for next time; days the server refuses are dropped.
 */
export async function submitPending(
  save: SaveData,
  fetcher: Fetch = fetch,
): Promise<{ save: SaveData; sent: number; board: Board | null }> {
  const shop = save.shop;
  if (!shop.id || !shop.secret || !shop.name || !shop.pending.length) return { save, sent: 0, board: null };
  let next = save;
  let sent = 0;
  let board: Board | null = null;
  for (const day of shop.pending as PendingDay[]) {
    const r = await rpc<Board>(
      'capycafe_submit_day',
      {
        p_shop: shop.id,
        p_secret: shop.secret,
        p_name: shop.name,
        p_payout: day.payoutId.slice(0, 80),
        p_served: day.served,
        p_left: day.left,
        p_stars: day.stars,
        p_profit: Math.max(-100, Math.min(300, Math.round(day.profit))),
      },
      fetcher,
    );
    if (r.ok) {
      next = dropPending(next, day.payoutId);
      board = r.data;
      sent++;
    } else if (r.permanent) {
      next = dropPending(next, day.payoutId);
    } else {
      break; // offline: try again later
    }
  }
  return { save: next, sent, board };
}
