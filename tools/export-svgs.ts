// Writes the game's ingredient and smoothie-cup drawings as SVG files for the website.
//   npx tsx tools/export-svgs.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { INGREDIENT_IDS, RECIPES } from '../shared/data';
import { cupIcon, ingredientIcon } from '../src/art';

const OUT = 'site/assets/menu';
mkdirSync(OUT, { recursive: true });
const svg = (inner: string) => inner.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ').replace(/ aria-hidden="true"/, '');
for (const id of INGREDIENT_IDS) writeFileSync(`${OUT}/${id}.svg`, svg(ingredientIcon(id, 64)));
for (const r of Object.values(RECIPES)) writeFileSync(`${OUT}/${r.id}.svg`, svg(cupIcon(r.color, 80)));
console.log(`wrote ${INGREDIENT_IDS.length + Object.keys(RECIPES).length} SVGs to ${OUT}`);
