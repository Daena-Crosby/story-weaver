// Renders public/favicon.svg to the PNG sizes that notifications and home screens need.
// Run `npx tsx scripts/make-icons.ts` after changing the favicon.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const file = (name: string) => fileURLToPath(new URL(`../public/${name}`, import.meta.url));
const svg = readFileSync(file('favicon.svg'), 'utf8');

const browser = await chromium.launch();
const page = await browser.newPage();
for (const size of [192, 512]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  writeFileSync(file(`icon-${size}.png`), await page.screenshot({ omitBackground: true }));
}
await browser.close();
