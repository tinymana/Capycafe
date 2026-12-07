// Café décor catalog. Prices are tuned so a six-order shift (~36 tips) buys a visible change.

export const DECOR_SLOTS = ['stools', 'plants', 'bunting', 'counter', 'lamps', 'poster'] as const;
export type DecorSlot = (typeof DECOR_SLOTS)[number];

export const SLOT_LABELS: Record<DecorSlot, string> = {
  stools: 'Stools',
  plants: 'Plants',
  bunting: 'Bunting',
  counter: 'Counter Paint',
  lamps: 'Lamps',
  poster: 'Posters',
};

export interface DecorItem {
  id: string;
  slot: DecorSlot;
  name: string;
  price: number;
  /** Colours used by the SVG drawing of the item. */
  colors: string[];
  variant: string;
}

export const DECOR_ITEMS: DecorItem[] = [
  { id: 'stools-coral', slot: 'stools', name: 'Coral Stools', price: 15, colors: ['#ff6f61', '#ff8f84'], variant: 'plain' },
  { id: 'stools-rainbow', slot: 'stools', name: 'Rainbow Stools', price: 60, colors: ['#ffd23f', '#3ecfc0', '#ff6f91', '#a66cff'], variant: 'rainbow' },
  { id: 'plants-monstera', slot: 'plants', name: 'Monstera Pots', price: 20, colors: ['#2e9e4f', '#ffffff'], variant: 'monstera' },
  { id: 'plants-hibiscus', slot: 'plants', name: 'Hibiscus Planters', price: 45, colors: ['#2e9e4f', '#ff4fa3'], variant: 'hibiscus' },
  { id: 'bunting-fruit', slot: 'bunting', name: 'Fruit Bunting', price: 15, colors: ['#ff5a7a', '#ffd23f', '#ff9f1c'], variant: 'fruit' },
  { id: 'bunting-party', slot: 'bunting', name: 'Party Pennants', price: 40, colors: ['#a66cff', '#3ecfc0', '#ff6f91', '#ffd23f'], variant: 'party' },
  { id: 'counter-turquoise', slot: 'counter', name: 'Lagoon Turquoise', price: 0, colors: ['#2bb3b1', '#1d8f8e'], variant: 'paint' },
  { id: 'counter-mango', slot: 'counter', name: 'Mango Paint', price: 30, colors: ['#ffb02e', '#e08a00'], variant: 'paint' },
  { id: 'counter-berry', slot: 'counter', name: 'Berry Pink Paint', price: 50, colors: ['#ff6f91', '#d9486f'], variant: 'paint' },
  { id: 'lamps-gem', slot: 'lamps', name: 'Gem Lamps', price: 25, colors: ['#ffd23f', '#fff3a8'], variant: 'gem' },
  { id: 'lamps-string', slot: 'lamps', name: 'String Lights', price: 65, colors: ['#fff3a8', '#ffb02e'], variant: 'string' },
  { id: 'poster-smoothie', slot: 'poster', name: 'Smoothie Sign', price: 20, colors: ['#5b2a86', '#ff9ccf'], variant: 'smoothie' },
  { id: 'poster-volcano', slot: 'poster', name: 'Volcano Poster', price: 40, colors: ['#ff7a3d', '#3ecfc0'], variant: 'volcano' },
];

export const DECOR_BY_ID: Record<string, DecorItem> = Object.fromEntries(DECOR_ITEMS.map((i) => [i.id, i]));

export type Equipped = Partial<Record<DecorSlot, string>>;

export const STARTER_OWNED = ['counter-turquoise'];
export const STARTER_EQUIPPED: Equipped = { counter: 'counter-turquoise' };

/** Keep only known items in the right slots. Used for saves and for décor received from the network. */
export function sanitizeEquipped(value: unknown): Equipped {
  const out: Equipped = {};
  if (!value || typeof value !== 'object') return { ...STARTER_EQUIPPED };
  for (const slot of DECOR_SLOTS) {
    const id = (value as Record<string, unknown>)[slot];
    if (typeof id === 'string' && DECOR_BY_ID[id]?.slot === slot) out[slot] = id;
  }
  if (!out.counter) out.counter = STARTER_EQUIPPED.counter;
  return out;
}
