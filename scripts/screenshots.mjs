#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Takes the screenshots that translators see next to each message on
// Weblate (osmdiffs-app#124; docs/localization.md), and finds out which
// messages each of them shows.
//
//   node scripts/screenshots.mjs OUTDIR
//
// Expects the app at BASE_URL (default http://localhost:4173, where
// `vite preview` serves it). Opens each screen of SCREENS below with
// ?l10n=ids, which makes every message carry its id in invisible
// characters (see tagMessage() in src/lib/messages.ts), and writes
// OUTDIR/<screen>.png and OUTDIR/screenshots.json: for each screen, its
// name, its file and the ids of the messages that are visible on it.
//
// To use a Chromium other than Playwright's own, set CHROMIUM_PATH.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

// The screens to take. Keep the names: Weblate keeps a screenshot by its
// name, and replaces its image when one with the same name comes again.
export const SCREENS = [
  { name: 'Map', path: '/', viewport: { width: 1280, height: 800 } },
  { name: 'Map on a phone', path: '/', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
];

// How long to let the map settle once the network is quiet.
const SETTLE_MS = 2000;

// In the page: the ids of the messages whose text is visible in the
// viewport. Each tagged text ends with U+E0001, the id in tag characters,
// and U+E007F (see taggedIds() in src/lib/messages.ts).
function visibleMessageIds() {
  /* global document, NodeFilter, innerHeight, innerWidth -- runs in the page */
  const ids = new Set();
  const pattern = /\u{E0001}([\u{E0020}-\u{E007E}]+)\u{E007F}/gu;
  const inView = (r) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent ?? '';
    if (!text.includes('\u{E0001}')) continue;
    const element = node.parentElement;
    if (!element?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    if (![...range.getClientRects()].some(inView)) continue;
    for (const match of text.matchAll(pattern)) {
      ids.add([...match[1]].map((c) => String.fromCharCode(c.codePointAt(0) - 0xe0000)).join(''));
    }
  }
  return [...ids].sort();
}

export function fileName(screen) {
  return `${screen.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
}

export async function takeScreenshots(outDir, { baseUrl = 'http://localhost:4173', screens = SCREENS } = {}) {
  mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const taken = [];
  try {
    for (const screen of screens) {
      const { name, path, ...contextOptions } = screen;
      const context = await browser.newContext({ colorScheme: 'light', locale: 'en-US', ...contextOptions });
      const page = await context.newPage();
      const url = new URL(path, baseUrl);
      url.searchParams.set('l10n', 'ids');
      await page.goto(url.href, { waitUntil: 'networkidle' });
      await page.evaluate(() => globalThis.document.fonts.ready);
      await page.waitForTimeout(SETTLE_MS);
      const ids = await page.evaluate(visibleMessageIds);
      const file = fileName(screen);
      await page.screenshot({ path: join(outDir, file) });
      await context.close();
      taken.push({ name, file, ids });
      console.log(`${file}: ${ids.length} messages`);
    }
  } finally {
    await browser.close();
  }
  writeFileSync(join(outDir, 'screenshots.json'), JSON.stringify(taken, null, 2) + '\n');
  return taken;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const outDir = process.argv[2];
  if (!outDir) {
    console.error('usage: node scripts/screenshots.mjs OUTDIR');
    process.exit(2);
  }
  await takeScreenshots(outDir, { baseUrl: process.env.BASE_URL || undefined });
}
