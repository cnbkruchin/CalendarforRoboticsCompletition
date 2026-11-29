// สร้างไอคอน PNG ทุกขนาดจาก icons/favicon.svg (ต้องมี Playwright + Chromium)
// ใช้งาน: node scripts/build-icons.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const svg = readFileSync(join(root, 'icons/favicon.svg'), 'utf8');
const inner = svg.match(/<g id="mark">([\s\S]*?)<\/g>/)[1];
const defs = svg.match(/<defs>[\s\S]*?<\/defs>/)[0];

// ไอคอนแบบเต็มพื้นที่ (maskable / apple-touch) — ย่อสัญลักษณ์ให้อยู่ใน safe zone
const fullBleed = (scale) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${defs}
  <rect width="512" height="512" fill="url(#g)"/>
  <g transform="translate(256 262) scale(${scale}) translate(-256 -250)">${inner}</g></svg>`;

// ไอคอน badge (ขาวล้วนบนพื้นโปร่งใส สำหรับแถบแจ้งเตือน Android)
const badge = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <mask id="m"><rect width="512" height="512" fill="#fff"/>
    <circle cx="200" cy="292" r="36" fill="#000"/><circle cx="312" cy="292" r="36" fill="#000"/>
    <rect x="212" y="350" width="88" height="20" rx="10" fill="#000"/><rect x="100" y="200" width="312" height="14" fill="#000"/></mask>
  <g mask="url(#m)" fill="#fff"><rect x="100" y="128" width="312" height="284" rx="48"/>
  <rect x="166" y="80" width="36" height="90" rx="18"/><rect x="310" y="80" width="36" height="90" rx="18"/></g></svg>`;

const jobs = [
  ['icons/icon-192.png', svg, 192, true],
  ['icons/icon-512.png', svg, 512, true],
  ['icons/icon-maskable-512.png', fullBleed(0.78), 512, false],
  ['icons/apple-touch-icon.png', fullBleed(0.86), 180, false],
  ['icons/badge-96.png', badge, 96, true],
];

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const [out, src, size, transparent] of jobs) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">
    <img src="data:image/svg+xml;base64,${Buffer.from(src).toString('base64')}" width="${size}" height="${size}" style="display:block"></body></html>`);
  await page.waitForFunction(() => document.querySelector('img').complete);
  await page.screenshot({ path: join(root, out), omitBackground: transparent, clip: { x: 0, y: 0, width: size, height: size } });
  console.log('✓', out);
}
await browser.close();
