// Renders the Capy Kart capybara as Capy and his partner into public/assets/.
//   npm run art:capys        (needs `npx playwright install chromium`, or PW_CHROME_PATH)
import { build } from 'esbuild';
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT = 'public/assets';
mkdirSync(OUT, { recursive: true });

const bundle = await build({
  entryPoints: ['tools/capy-render/render.ts'],
  bundle: true,
  format: 'iife',
  write: false,
  logLevel: 'error',
});

const browser = await chromium.launch({
  executablePath: process.env.PW_CHROME_PATH || undefined,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.setContent('<!doctype html><html><body></body></html>');
await page.addScriptTag({ content: bundle.outputFiles[0].text });

const jobs = [
  ['capy', 'body', 512, 'staff-capy.webp'],
  ['partner', 'body', 512, 'staff-partner.webp'],
  ['capy', 'head', 240, 'avatar-capy.webp'],
  ['partner', 'head', 240, 'avatar-partner.webp'],
];
for (const [who, framing, size, file] of jobs) {
  const url = await page.evaluate(([w, f, s]) => window.renderStaff(w, f, s), [who, framing, size]);
  if (!url.startsWith('data:image/webp')) throw new Error('This browser cannot encode WebP');
  writeFileSync(`${OUT}/${file}`, Buffer.from(url.split(',')[1], 'base64'));
  console.log('wrote', `${OUT}/${file}`);
}
const icons = [
  [512, 1.4, 'icon-512.png'],
  [192, 1.4, 'icon-192.png'],
  [180, 1.4, 'apple-touch-icon.png'],
  [512, 1.85, 'icon-maskable-512.png'],
];
for (const [size, room, file] of icons) {
  const url = await page.evaluate(([s, r]) => window.renderIcon(s, r), [size, room]);
  writeFileSync(`${OUT}/${file}`, Buffer.from(url.split(',')[1], 'base64'));
  console.log('wrote', `${OUT}/${file}`);
}
await browser.close();
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
