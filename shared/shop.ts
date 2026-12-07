// "Run the Shop" mode: patience, reviews, prices, supplies and safe shop names.
// Shared by the game and the room server.

import { INGREDIENT_IDS, type CustomerId, type IngredientId, type RecipeId } from './data';

export type Stock = Record<IngredientId, number>;

/** Supply crates bought between shifts. Each crate holds CRATE_UNITS of one ingredient. */
export const CRATE_UNITS = 5;
export const CRATE_PRICE: Record<IngredientId, number> = {
  strawberry: 4,
  mango: 5,
  banana: 3,
  pineapple: 5,
  coconut: 4,
  ice: 2,
};
/** A brand-new shop opens with one crate of everything. */
export const STARTER_STOCK: Stock = Object.fromEntries(INGREDIENT_IDS.map((i) => [i, CRATE_UNITS])) as Stock;
export const MAX_STOCK = 60;

export function unitCost(ing: IngredientId): number {
  return CRATE_PRICE[ing] / CRATE_UNITS;
}

export function emptyStock(): Stock {
  return Object.fromEntries(INGREDIENT_IDS.map((i) => [i, 0])) as Stock;
}

export function sanitizeStock(value: unknown, fallback: Stock = STARTER_STOCK): Stock {
  const out = { ...fallback };
  if (value && typeof value === 'object') {
    for (const i of INGREDIENT_IDS) {
      const n = (value as Record<string, unknown>)[i];
      if (typeof n === 'number' && Number.isFinite(n)) out[i] = Math.max(0, Math.min(MAX_STOCK, Math.floor(n)));
    }
  }
  return out;
}

/** What a smoothie sells for in the shop, before the tip. */
export const PRICE: Record<RecipeId, number> = {
  'berry-mango-splash': 8,
  'strawberry-sunrise': 10,
  'mango-tango': 10,
  'banana-breeze': 8,
  'pina-cooler': 10,
  'coco-berry-cloud': 11,
};
/** Extra tip by review stars. */
export const TIP_FOR_STARS: Record<number, number> = { 5: 4, 4: 2, 3: 1, 2: 0, 1: 0 };

/** How long a customer waits (ms) before leaving, shorter as the shop gets busier. */
export function patienceFor(day: number): number {
  return Math.max(34_000, 62_000 - (Math.max(1, day) - 1) * 3_500);
}
/** Saying hi early buys a few seconds. */
export const GREET_BONUS_MS = 6_000;
/** Pause between customers walking up. */
export const ARRIVAL_GAP_MS = 2_500;

export function ordersForDay(day: number): number {
  return 8 + Math.min(4, Math.max(1, day) - 1);
}

/** Stars for a served order, from how much patience was left (0..1). */
export function starsFor(patienceLeft: number): number {
  if (patienceLeft >= 0.6) return 5;
  if (patienceLeft >= 0.35) return 4;
  if (patienceLeft >= 0.15) return 3;
  return 2;
}

/** Average of the most recent reviews (the shop's star rating), or null before any reviews. */
export const RECENT_REVIEWS = 50;
export function ratingOf(stars: number[]): number | null {
  if (!stars.length) return null;
  const recent = stars.slice(-RECENT_REVIEWS);
  return Math.round((recent.reduce((a, b) => a + b, 0) / recent.length) * 100) / 100;
}

const LINES: Record<number, string[]> = {
  5: ['Speedy and sweet!', 'Best smoothie on the island!', 'Five stars, would sip again!', 'So fresh, so fast!', 'Perfect every time!'],
  4: ['Really tasty!', 'Yum! Worth the wait.', 'Lovely little stand.', 'Great smoothie!'],
  3: ['Tasty, but a bit slow.', 'Pretty good!', 'Nice, could be quicker.'],
  2: ['I waited a long time…', 'Good drink, slow service.', 'Almost gave up!'],
  1: ['Waited too long, I left. 😢', 'Nobody served me…', 'Gave up waiting.'],
};

const SIGNATURE: Record<CustomerId, string> = { dottie: 'Quack!', shelly: 'Slow and steady!', bunbun: 'Hop hop!' };

/** A short review line, picked deterministically so both co-op screens show the same words. */
export function reviewLine(stars: number, key: string, customer: CustomerId): string {
  const list = LINES[Math.max(1, Math.min(5, stars))];
  let h = 0;
  for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const line = list[h % list.length];
  return stars === 5 && h % 3 === 0 ? `${line} ${SIGNATURE[customer]}` : line;
}

// --- Safe shop names: three tap-to-pick words, so nothing rude can be made. ------
// The leaderboard stores only the three word numbers. Only ever ADD words at the end
// of a list (and raise the database check), so existing shop names never change.
export const NAME_WORDS = {
  adj: ['Sunny', 'Happy', 'Chill', 'Breezy', 'Sparkly', 'Cozy', 'Jolly', 'Lucky', 'Sleepy', 'Bouncy', 'Golden', 'Tiny', 'Groovy', 'Merry', 'Zippy', 'Dreamy'],
  thing: ['Mango', 'Coconut', 'Pineapple', 'Berry', 'Banana', 'Lagoon', 'Hibiscus', 'Capy', 'Island', 'Palm', 'Seashell', 'Rainbow', 'Volcano', 'Lime', 'Papaya', 'Wave'],
  place: ['Café', 'Shack', 'Hut', 'Stand', 'Bar', 'Cabana', 'Corner', 'Spot', 'Kiosk', 'Hideout', 'Lounge', 'Station'],
} as const;
export type ShopName = [number, number, number];

export function shopNameText(n: ShopName | null | undefined): string {
  if (!n) return 'Your Shop';
  return `${NAME_WORDS.adj[n[0]] ?? '?'} ${NAME_WORDS.thing[n[1]] ?? '?'} ${NAME_WORDS.place[n[2]] ?? '?'}`;
}

export function validShopName(n: unknown): n is ShopName {
  return (
    Array.isArray(n) &&
    n.length === 3 &&
    Number.isInteger(n[0]) && n[0] >= 0 && n[0] < NAME_WORDS.adj.length &&
    Number.isInteger(n[1]) && n[1] >= 0 && n[1] < NAME_WORDS.thing.length &&
    Number.isInteger(n[2]) && n[2] >= 0 && n[2] < NAME_WORDS.place.length
  );
}

export function randomShopName(rnd: () => number = Math.random): ShopName {
  return [
    Math.floor(rnd() * NAME_WORDS.adj.length),
    Math.floor(rnd() * NAME_WORDS.thing.length),
    Math.floor(rnd() * NAME_WORDS.place.length),
  ];
}
