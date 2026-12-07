// Hand-drawn SVG art kit in a faceted, low-poly style that matches the supplied
// promo art: ingredients, cups, the café stand and every décor item.
// Everything is code-drawn so the game still looks finished if a bitmap is missing.

import { CUSTOMERS, INGREDIENTS, RECIPES, type CustomerId, type IngredientId, type RecipeId } from '../shared/data';
import { DECOR_BY_ID, type DecorItem, type Equipped } from '../shared/decor';
import { asset } from './util';

const OUT = '#3b1747'; // dark purple outline, as in the logo

export function ingredientIcon(id: IngredientId, size = 44): string {
  const body: Record<IngredientId, string> = {
    strawberry: `
      <polygon points="32,58 12,30 16,18 32,16 48,18 52,30" fill="#ff3d5a" stroke="${OUT}" stroke-width="3" stroke-linejoin="round"/>
      <polygon points="32,58 12,30 16,18 32,16" fill="#e0233f"/>
      <polygon points="32,16 48,18 52,30 40,26" fill="#ff7088"/>
      <g fill="#ffe27a"><circle cx="24" cy="28" r="1.8"/><circle cx="36" cy="26" r="1.8"/><circle cx="44" cy="32" r="1.8"/><circle cx="28" cy="38" r="1.8"/><circle cx="38" cy="40" r="1.8"/><circle cx="32" cy="49" r="1.8"/><circle cx="20" cy="33" r="1.6"/></g>
      <polygon points="32,20 20,10 26,18 18,20 30,22 32,12 34,22 46,20 38,18 44,10" fill="#4cc552" stroke="${OUT}" stroke-width="2.5" stroke-linejoin="round"/>`,
    mango: `
      <polygon points="10,34 16,16 34,8 52,14 56,34 46,52 26,56 12,48" fill="#ffb21f" stroke="${OUT}" stroke-width="3" stroke-linejoin="round"/>
      <polygon points="10,34 16,16 34,8 26,30" fill="#ffd040"/>
      <polygon points="56,34 46,52 26,56 36,36" fill="#f08c00"/>
      <g stroke="#e07a00" stroke-width="2.2" fill="none"><path d="M18 22 L44 50"/><path d="M28 12 L52 36"/><path d="M12 38 L36 14"/><path d="M22 50 L50 22"/></g>`,
    banana: `
      <path d="M8 22 C14 44 36 56 56 44 L54 38 C38 46 22 38 18 20 Z" fill="#ffe14d" stroke="${OUT}" stroke-width="3" stroke-linejoin="round"/>
      <path d="M18 20 C22 36 36 44 54 38 L52 42 C34 48 20 40 14 22 Z" fill="#ffc928"/>
      <polygon points="6,16 12,14 18,20 10,23" fill="#7a4b1e" stroke="${OUT}" stroke-width="2" stroke-linejoin="round"/>
      <circle cx="56" cy="42" r="2.5" fill="#5a3412"/>`,
    pineapple: `
      <polygon points="32,26 20,8 28,16 32,4 36,16 44,8" fill="#3fbf5a" stroke="${OUT}" stroke-width="2.5" stroke-linejoin="round"/>
      <polygon points="18,34 24,24 40,24 46,34 46,50 38,60 26,60 18,50" fill="#ffc62e" stroke="${OUT}" stroke-width="3" stroke-linejoin="round"/>
      <polygon points="18,34 24,24 32,24 26,44 18,50" fill="#ffdb5c"/>
      <g stroke="#d98a00" stroke-width="2" fill="none"><path d="M20 30 L44 54"/><path d="M28 24 L46 42"/><path d="M18 42 L34 58"/><path d="M44 30 L20 54"/><path d="M36 24 L18 42"/><path d="M46 42 L30 58"/></g>`,
    coconut: `
      <polygon points="8,32 56,32 52,46 40,56 24,56 12,46" fill="#8a5a33" stroke="${OUT}" stroke-width="3" stroke-linejoin="round"/>
      <polygon points="8,32 32,32 24,56 12,46" fill="#6e4424"/>
      <ellipse cx="32" cy="32" rx="24" ry="8" fill="#fffaf0" stroke="${OUT}" stroke-width="3"/>
      <ellipse cx="32" cy="32" rx="16" ry="4.5" fill="#f1e6d2"/>
      <path d="M44 10 C44 16 50 18 50 23 A6 6 0 0 1 38 23 C38 18 44 16 44 10 Z" fill="#ffffff" stroke="${OUT}" stroke-width="2.5"/>`,
    ice: `
      <polygon points="32,8 54,18 32,28 10,18" fill="#e4f8ff" stroke="${OUT}" stroke-width="3" stroke-linejoin="round"/>
      <polygon points="10,18 32,28 32,56 10,44" fill="#8fdcff" stroke="${OUT}" stroke-width="3" stroke-linejoin="round"/>
      <polygon points="54,18 32,28 32,56 54,44" fill="#5cc4f2" stroke="${OUT}" stroke-width="3" stroke-linejoin="round"/>
      <polygon points="16,24 22,27 22,36 16,33" fill="#ffffff" opacity=".8"/>`,
  };
  return `<svg class="ing-svg" viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true">${body[id]}</svg>`;
}

export function cupIcon(color: string, size = 56, fill = 1): string {
  const level = 26 + (1 - Math.max(0, Math.min(1, fill))) * 40;
  return `<svg class="cup-svg" viewBox="0 0 64 80" width="${size}" height="${(size * 80) / 64}" aria-hidden="true">
    <defs><clipPath id="cupclip"><polygon points="14,24 50,24 45,74 19,74"/></clipPath></defs>
    <rect x="34" y="2" width="5" height="30" rx="2" transform="rotate(14 36 17)" fill="#fff" stroke="${OUT}" stroke-width="2"/>
    <path d="M35 6 l4 1 M34 12 l4 1 M33 18 l4 1" stroke="#ff4f7a" stroke-width="2.5" transform="rotate(14 36 17)"/>
    <path d="M10 24 Q32 4 54 24 Z" fill="#dff6ff" stroke="${OUT}" stroke-width="2.5" opacity=".95"/>
    <g clip-path="url(#cupclip)"><rect x="10" y="${level}" width="44" height="60" fill="${color}"/><rect x="10" y="${level}" width="44" height="4" fill="#fff" opacity=".35"/></g>
    <polygon points="14,24 50,24 45,74 19,74" fill="none" stroke="${OUT}" stroke-width="3" stroke-linejoin="round"/>
    <rect x="9" y="21" width="46" height="6" rx="3" fill="#bfeaff" stroke="${OUT}" stroke-width="2.5"/>
    <polygon points="18,30 22,30 24,68 21,68" fill="#fff" opacity=".45"/>
  </svg>`;
}

export function recipeCup(recipeId: RecipeId, size = 56): string {
  return cupIcon(RECIPES[recipeId].color, size);
}

export function coinIcon(size = 22): string {
  return `<svg class="coin-svg" viewBox="0 0 32 32" width="${size}" height="${size}" aria-hidden="true">
    <polygon points="16,2 27,7 30,18 23,28 9,28 2,18 5,7" fill="#ffc928" stroke="${OUT}" stroke-width="2.5" stroke-linejoin="round"/>
    <polygon points="16,6 24,10 26,18 21,24 11,24 6,18 8,10" fill="#ffe066"/>
    <path d="M16 11 C13 11 12 14 14 15.5 C16 17 19 17 19 19.5 C19 22 14 22 13 20 M16 9 V11 M16 21.5 V23.5" stroke="#b06d00" stroke-width="2" fill="none" stroke-linecap="round"/>
  </svg>`;
}

export function bellIcon(size = 22): string {
  return `<svg viewBox="0 0 32 32" width="${size}" height="${size}" aria-hidden="true">
    <path d="M16 4 C9 4 8 12 8 17 L5 23 H27 L24 17 C24 12 23 4 16 4 Z" fill="#ffd23f" stroke="${OUT}" stroke-width="2.5" stroke-linejoin="round"/>
    <circle cx="16" cy="26" r="3" fill="#ffb02e" stroke="${OUT}" stroke-width="2"/>
    <path d="M11 12 C11 9 13 7 15 7" stroke="#fff6c2" stroke-width="2" fill="none" stroke-linecap="round"/>
  </svg>`;
}

export function blenderIcon(size = 26): string {
  return `<svg viewBox="0 0 32 40" width="${size}" height="${(size * 40) / 32}" aria-hidden="true">
    <polygon points="7,4 25,4 23,24 9,24" fill="#e8f9ff" stroke="${OUT}" stroke-width="2.5" stroke-linejoin="round"/>
    <polygon points="9,14 23,14 23,24 9,24" fill="#ff6f91"/>
    <rect x="6" y="2" width="20" height="4" rx="2" fill="#ffd23f" stroke="${OUT}" stroke-width="2"/>
    <polygon points="6,24 26,24 28,37 4,37" fill="#ffd23f" stroke="${OUT}" stroke-width="2.5" stroke-linejoin="round"/>
    <circle cx="16" cy="31" r="3" fill="#c9c9d6" stroke="${OUT}" stroke-width="1.5"/>
  </svg>`;
}

export function counterIcon(size = 26): string {
  return `<svg viewBox="0 0 32 32" width="${size}" height="${size}" aria-hidden="true">
    <path d="M4 14 Q16 6 28 14 Z" fill="#ff6f61" stroke="${OUT}" stroke-width="2.5" stroke-linejoin="round"/>
    <rect x="3" y="14" width="26" height="4" rx="2" fill="#c98a4b" stroke="${OUT}" stroke-width="2"/>
    <rect x="6" y="18" width="20" height="10" fill="#2bb3b1" stroke="${OUT}" stroke-width="2.5"/>
    <circle cx="16" cy="9" r="2" fill="#ffd23f" stroke="${OUT}" stroke-width="1.5"/>
  </svg>`;
}

export function avatar(customerOrRole: CustomerId | 'capy' | 'partner', extraClass = ''): string {
  const meta =
    customerOrRole === 'capy'
      ? { name: 'Capy', color: '#9be7ff', file: 'avatar-capy.webp' }
      : customerOrRole === 'partner'
        ? { name: 'Capy’s partner', color: '#ffd9cf', file: 'avatar-partner.webp' }
        : { name: CUSTOMERS[customerOrRole].name, color: CUSTOMERS[customerOrRole].color, file: `avatar-${customerOrRole}.webp` };
  // The initial underneath shows through if the picture fails to load.
  return `<span class="avatar ${extraClass}" style="--av:${meta.color}" aria-hidden="true"><b>${meta.name[0]}</b><img src="${asset(meta.file)}" alt="" draggable="false" loading="eager" onerror="this.remove()"></span>`;
}

// ---------------------------------------------------------------------------
// Café stand scene with décor slots.

function stoolSvg(x: number, colors: string[], i: number): string {
  const c = colors[i % colors.length];
  return `<g transform="translate(${x} 0)">
    <rect x="-4" y="252" width="6" height="40" fill="#8a5a33" stroke="${OUT}" stroke-width="2.5"/>
    <rect x="18" y="252" width="6" height="40" fill="#8a5a33" stroke="${OUT}" stroke-width="2.5"/>
    <rect x="-2" y="270" width="24" height="5" fill="#6e4424"/>
    <ellipse cx="10" cy="252" rx="24" ry="9" fill="${c}" stroke="${OUT}" stroke-width="3"/>
    <ellipse cx="10" cy="248" rx="24" ry="8" fill="${c}" stroke="${OUT}" stroke-width="3"/>
    <ellipse cx="4" cy="246" rx="9" ry="3" fill="#fff" opacity=".35"/>
  </g>`;
}

function plantSvg(x: number, item: DecorItem, flip: boolean): string {
  const [leaf, accent] = item.colors;
  const flowers =
    item.variant === 'hibiscus'
      ? [
          [-14, 168],
          [16, 158],
          [2, 186],
        ]
          .map(
            ([fx, fy]) =>
              `<g transform="translate(${fx} ${fy})"><circle r="9" fill="${accent}" stroke="${OUT}" stroke-width="2"/><circle r="3" fill="#ffd23f"/></g>`,
          )
          .join('')
      : '';
  return `<g transform="translate(${x} 0) scale(${flip ? -1 : 1} 1)">
    <polygon points="-24,228 -40,200 -30,170 -12,196" fill="${leaf}" stroke="${OUT}" stroke-width="2.5" stroke-linejoin="round"/>
    <polygon points="0,226 -10,170 4,140 14,182" fill="${leaf}" stroke="${OUT}" stroke-width="2.5" stroke-linejoin="round"/>
    <polygon points="20,228 40,186 46,160 26,196" fill="#3cb862" stroke="${OUT}" stroke-width="2.5" stroke-linejoin="round"/>
    ${item.variant === 'monstera' ? `<path d="M-30 190 l8 4 M4 170 l6 2 M34 184 l-6 4" stroke="#fff" stroke-width="2" opacity=".5"/>` : ''}
    ${flowers}
    <polygon points="-26,226 26,226 20,262 -20,262" fill="${item.variant === 'hibiscus' ? '#ff9a5a' : '#f4ead8'}" stroke="${OUT}" stroke-width="3" stroke-linejoin="round"/>
    <path d="M-22 240 l8 -6 8 6 8 -6 8 6 8 -6" stroke="#2bb3b1" stroke-width="3" fill="none"/>
  </g>`;
}

function buntingSvg(item: DecorItem): string {
  const flags: string[] = [];
  const n = 11;
  for (let i = 0; i < n; i++) {
    const x = 170 + i * 42;
    const y = 214 + Math.sin((i / (n - 1)) * Math.PI) * 10;
    const c = item.colors[i % item.colors.length];
    flags.push(
      `<polygon points="${x},${y} ${x + 34},${y + 1} ${x + 17},${y + 30}" fill="${c}" stroke="${OUT}" stroke-width="2.5" stroke-linejoin="round"/>`,
    );
    if (item.variant === 'fruit' && i % 2 === 0) flags.push(`<circle cx="${x + 17}" cy="${y + 10}" r="4" fill="#fff" opacity=".8"/>`);
  }
  return `<path d="M166 214 Q400 236 634 214" stroke="${OUT}" stroke-width="2.5" fill="none"/>${flags.join('')}`;
}

function lampsSvg(item: DecorItem): string {
  if (item.variant === 'string') {
    const bulbs: string[] = [];
    for (let i = 0; i < 14; i++) {
      const x = 130 + i * 41;
      const y = 74 + Math.sin(((i % 7) / 6) * Math.PI) * 16;
      bulbs.push(
        `<g class="bulb"><circle cx="${x}" cy="${y + 8}" r="12" fill="${item.colors[0]}" opacity=".35"/><circle cx="${x}" cy="${y + 8}" r="6.5" fill="${item.colors[0]}" stroke="${OUT}" stroke-width="2"/><rect x="${x - 3}" y="${y - 1}" width="6" height="4" fill="${OUT}"/></g>`,
      );
    }
    return `<path d="M120 70 Q222 100 325 74 Q428 100 530 74 Q620 98 690 70" stroke="${OUT}" stroke-width="2" fill="none"/>${bulbs.join('')}`;
  }
  return [210, 400, 590]
    .map(
      (x) => `<g>
      <line x1="${x}" y1="58" x2="${x}" y2="86" stroke="${OUT}" stroke-width="2.5"/>
      <circle cx="${x}" cy="112" r="30" fill="${item.colors[1]}" opacity=".3"/>
      <polygon points="${x - 18},106 ${x - 10},86 ${x + 10},86 ${x + 18},106 ${x},124" fill="${item.colors[0]}" stroke="${OUT}" stroke-width="2.5" stroke-linejoin="round"/>
      <polygon points="${x - 10},86 ${x},106 ${x - 18},106" fill="#fff3a8"/>
    </g>`,
    )
    .join('');
}

function posterSvg(item: DecorItem): string {
  const inner =
    item.variant === 'volcano'
      ? `<rect x="292" y="104" width="76" height="62" fill="#ffcf8a"/><polygon points="298,166 330,118 340,118 362,166" fill="#7a4b3a"/><polygon points="326,124 344,124 335,112" fill="${item.colors[0]}"/><path d="M335 112 q-8 -10 2 -16 q8 -6 4 -14" stroke="#ff9e6b" stroke-width="4" fill="none"/><rect x="292" y="152" width="76" height="14" fill="${item.colors[1]}"/>`
      : `<rect x="292" y="104" width="76" height="62" fill="${item.colors[0]}"/><polygon points="316,122 344,122 340,158 320,158" fill="${item.colors[1]}" stroke="#fff" stroke-width="2.5"/><path d="M334 122 l8 -16" stroke="#fff" stroke-width="3"/><path d="M308 114 l-6 -4 M352 114 l6 -4 M330 108 v-4" stroke="#ffd23f" stroke-width="3" stroke-linecap="round"/>`;
  return `<g><rect x="284" y="96" width="92" height="78" rx="4" fill="#a8743f" stroke="${OUT}" stroke-width="3"/>${inner}</g>`;
}

/** The café stand. `equipped` picks which décor is drawn; empty slots stay bare. */
export function cafeScene(equipped: Equipped, opts: { title?: string; blending?: boolean } = {}): string {
  const get = (slot: keyof Equipped) => {
    const id = equipped[slot];
    return id ? DECOR_BY_ID[id] : undefined;
  };
  const counter = get('counter') ?? DECOR_BY_ID['counter-turquoise'];
  const stools = get('stools');
  const plants = get('plants');
  const bunting = get('bunting');
  const lamps = get('lamps');
  const poster = get('poster');
  const awning: string[] = [];
  for (let i = 0; i < 12; i++) {
    const x = 40 + i * 60;
    awning.push(
      `<path d="M${x} 20 h60 v28 a30 16 0 0 1 -60 0 Z" fill="${i % 2 ? '#fff3df' : '#ff6b6b'}" stroke="${OUT}" stroke-width="3"/>`,
    );
  }
  return `<svg class="cafe-svg" viewBox="0 0 800 300" preserveAspectRatio="xMidYMax slice" role="img" aria-label="${opts.title ?? 'Your café stand'}">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5fd3ff"/><stop offset="1" stop-color="#b8f0ff"/></linearGradient>
      <linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2ad1d6"/><stop offset="1" stop-color="#14a6b8"/></linearGradient>
    </defs>
    <rect width="800" height="300" fill="url(#sky)"/>
    <polygon points="560,150 640,70 660,70 740,150" fill="#4f8a5a"/><polygon points="640,70 660,70 650,58" fill="#ff7a3d"/>
    <rect y="140" width="800" height="70" fill="url(#sea)"/>
    <rect y="250" width="800" height="50" fill="#e7c08a"/><path d="M0 252 H800" stroke="#c99a5e" stroke-width="4"/>
    <rect x="60" y="40" width="680" height="190" fill="#2a9d9b" stroke="${OUT}" stroke-width="3"/>
    <g stroke="#23807e" stroke-width="3">${[100, 150, 200, 250, 300, 350, 400, 450, 500, 550, 600, 650, 700].map((x) => `<line x1="${x}" y1="50" x2="${x}" y2="226"/>`).join('')}</g>
    <rect x="430" y="110" width="150" height="10" fill="#a8743f" stroke="${OUT}" stroke-width="2.5"/>
    <g stroke="${OUT}" stroke-width="2"><rect x="446" y="84" width="22" height="26" rx="4" fill="#ff8fa8" opacity=".9"/><rect x="478" y="88" width="22" height="22" rx="4" fill="#ffd23f" opacity=".9"/><rect x="512" y="80" width="26" height="30" rx="4" fill="#ff6b6b" opacity=".9"/><rect x="548" y="88" width="20" height="22" rx="4" fill="#ffb02e" opacity=".9"/></g>
    <rect x="52" y="30" width="16" height="240" fill="#a8743f" stroke="${OUT}" stroke-width="3"/>
    <rect x="732" y="30" width="16" height="240" fill="#a8743f" stroke="${OUT}" stroke-width="3"/>
    ${poster ? posterSvg(poster) : ''}
    ${awning.join('')}
    <rect x="30" y="8" width="740" height="16" rx="6" fill="#a8743f" stroke="${OUT}" stroke-width="3"/>
    <image class="staff staff-capy${opts.blending ? ' blending' : ''}" href="${asset('staff-capy.webp')}" x="250" y="60" width="164" height="153"/>
    <image class="staff staff-partner" href="${asset('staff-partner.webp')}" x="392" y="58" width="162" height="155"/>
    ${lamps ? lampsSvg(lamps) : ''}
    <rect x="80" y="190" width="640" height="16" rx="4" fill="#c98a4b" stroke="${OUT}" stroke-width="3"/>
    <rect x="96" y="206" width="608" height="60" fill="${counter.colors[0]}" stroke="${OUT}" stroke-width="3"/>
    <g stroke="${counter.colors[1]}" stroke-width="3">${[150, 210, 270, 330, 390, 450, 510, 570, 630].map((x) => `<line x1="${x}" y1="208" x2="${x}" y2="264"/>`).join('')}</g>
    <g transform="translate(400 244)" opacity=".9"><circle r="7" fill="#fff"/>${[0, 72, 144, 216, 288].map((a) => `<ellipse rx="7" ry="12" cy="-12" fill="#fff" transform="rotate(${a})"/>`).join('')}<circle r="4" fill="#ffd23f"/></g>
    ${bunting ? buntingSvg(bunting) : ''}
    <g transform="translate(222 140)"><polygon points="4,0 30,0 28,30 6,30" fill="#e8f9ff" stroke="${OUT}" stroke-width="2.5" opacity=".95"/><polygon points="6,14 28,14 28,30 6,30" fill="#ff6f91"/><polygon points="0,30 34,30 36,50 -2,50" fill="#ffd23f" stroke="${OUT}" stroke-width="2.5"/></g>
    <g transform="translate(552 150)"><rect width="34" height="40" rx="6" fill="#e8f9ff" stroke="${OUT}" stroke-width="2.5" opacity=".9"/><circle cx="10" cy="30" r="5" fill="#ffc928"/><circle cx="22" cy="32" r="5" fill="#ffc928"/><circle cx="16" cy="24" r="5" fill="#ffd23f"/><rect x="8" y="8" width="18" height="10" rx="2" fill="#fff"/><path d="M14 13 l3 3 3 -3" stroke="#ff4f7a" stroke-width="2" fill="none"/></g>
    ${plants ? plantSvg(36, plants, false) + plantSvg(764, plants, true) : ''}
    ${stools ? [110, 180, 590, 660].map((x, i) => stoolSvg(x, stools.colors, i)).join('') : ''}
  </svg>`;
}

/** Small picture of a single décor item for the shop. */
export function decorIcon(item: DecorItem): string {
  let body = '';
  switch (item.slot) {
    case 'stools':
      body = `<g transform="translate(-6 -214) scale(1)">${stoolSvg(18, item.colors, 0)}${stoolSvg(48, item.colors, 1)}</g>`;
      return `<svg viewBox="0 0 80 80" aria-hidden="true">${body}</svg>`;
    case 'plants':
      return `<svg viewBox="0 0 80 80" aria-hidden="true"><g transform="translate(40 -82) scale(0.6)">${plantSvg(0, item, false)}</g></svg>`;
    case 'bunting':
      return `<svg viewBox="0 0 80 80" aria-hidden="true">        <path d="M4 22 Q40 34 76 22" stroke="${OUT}" stroke-width="2" fill="none"/>
        ${[0, 1, 2, 3].map((i) => `<polygon points="${6 + i * 18},${24 + (i === 1 || i === 2 ? 4 : 0)} ${22 + i * 18},${24 + (i === 1 || i === 2 ? 4 : 0)} ${14 + i * 18},${50 + (i === 1 || i === 2 ? 4 : 0)}" fill="${item.colors[i % item.colors.length]}" stroke="${OUT}" stroke-width="2.5" stroke-linejoin="round"/>`).join('')}
      </svg>`;
    case 'counter':
      return `<svg viewBox="0 0 80 80" aria-hidden="true">
        <rect x="8" y="20" width="64" height="10" rx="3" fill="#c98a4b" stroke="${OUT}" stroke-width="2.5"/>
        <rect x="12" y="30" width="56" height="34" fill="${item.colors[0]}" stroke="${OUT}" stroke-width="2.5"/>
        <path d="M26 32 v30 M40 32 v30 M54 32 v30" stroke="${item.colors[1]}" stroke-width="2.5"/>
        <path d="M56 10 q10 6 4 16" stroke="${item.colors[0]}" stroke-width="7" stroke-linecap="round" fill="none"/>
      </svg>`;
    case 'lamps':
      return item.variant === 'string'
        ? `<svg viewBox="0 0 80 80" aria-hidden="true"><path d="M4 20 Q40 44 76 20" stroke="${OUT}" stroke-width="2" fill="none"/>${[14, 30, 46, 62].map((x, i) => `<circle cx="${x}" cy="${30 + (i === 1 || i === 2 ? 6 : 0)}" r="11" fill="${item.colors[0]}" opacity=".4"/><circle cx="${x}" cy="${30 + (i === 1 || i === 2 ? 6 : 0)}" r="6" fill="${item.colors[0]}" stroke="${OUT}" stroke-width="2"/>`).join('')}</svg>`
        : `<svg viewBox="0 0 80 80" aria-hidden="true"><line x1="40" y1="2" x2="40" y2="24" stroke="${OUT}" stroke-width="2.5"/><circle cx="40" cy="48" r="26" fill="${item.colors[1]}" opacity=".35"/><polygon points="20,42 30,22 50,22 60,42 40,64" fill="${item.colors[0]}" stroke="${OUT}" stroke-width="2.5" stroke-linejoin="round"/><polygon points="30,22 40,42 20,42" fill="#fff3a8"/></svg>`;
    case 'poster':
      return `<svg viewBox="0 0 80 80" aria-hidden="true"><g transform="translate(3.2 8.8) scale(.8) translate(-284 -96)">${posterSvg(item)}</g></svg>`;
  }
}

export function ingredientName(id: IngredientId): string {
  return INGREDIENTS[id].name;
}
