#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Takes the screenshots that translators see next to each message on
// Weblate (osmdiffs-app#124; docs/localization.md): one per message and
// screen, with everything but that message under a dark mask.
//
//   node scripts/screenshots.mjs OUTDIR
//
// Expects the app at BASE_URL (default http://localhost:4173, where
// `vite preview` serves it). Opens each screen of SCREENS below with
// ?l10n=ids, which makes every message carry its id in invisible
// characters (see tagMessage() in src/lib/messages.ts). For each message
// that the screen shows, scrolls it into view if it is below the fold,
// masks the rest, and writes OUTDIR/<screen>--<id>.png. Lists them all in
// OUTDIR/screenshots.json, and reports the messages of en.yaml that no
// screen shows.
//
// To use a Chromium other than Playwright's own, set CHROMIUM_PATH.

import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { compileSource, readSources } from './messages.mjs';
import { SAMPLE_PLACES, samplePath, serveSamplePlaces } from './sample-places.mjs';

/* global document, getComputedStyle, NodeFilter, innerHeight, innerWidth -- findMessages() and maskAllBut() run in the page */

// The screens to take. Keep the names: Weblate keeps a screenshot by its
// name, "<screen>: <message id>", and replaces its image when one with the
// same name comes again. A screen with `sample` shows made-up places instead
// of this week's edits, for messages that the live data may not need. One
// with `click` first clicks what each of these CSS selectors finds, one after
// the other, for messages that show only then.
export const SCREENS = [
  { name: 'Map', path: '/', viewport: { width: 1280, height: 800 } },
  { name: 'Map on a phone', path: '/', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  ...SAMPLE_PLACES.map((place) => ({
    name: place.name,
    path: samplePath(place),
    sample: true,
    ...(place.openAddress && { click: ['.card__address button', ...(place.openField ? [place.openField] : [])] }),
    viewport: { width: 1280, height: 800 },
  })),
];

// How long to let the map settle once the network is quiet, and after
// scrolling a message into view.
const SETTLE_MS = 2000;
const SCROLL_SETTLE_MS = 300;

// In the page: the messages that are shown, each with where its text is.
// Each tagged text ends with U+E0001, the id in tag characters, and
// U+E007F (see taggedIds() in src/lib/messages.ts). For each id, only its
// first shown occurrence counts. With `mark`, highlights the message with
// id `mark` instead: scrolls it into view if it isn't, and puts a mask over
// everything else, as an overlay that doesn't change the layout. Returns
// whether the message is now fully in view.
function findMessages(mark) {
  const pattern = /\u{E0001}([\u{E0020}-\u{E007E}]+)\u{E007F}/gu;
  const decode = (tag) => [...tag].map((c) => String.fromCharCode(c.codePointAt(0) - 0xe0000)).join('');
  const bounds = (node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    if (rects.length === 0) return null;
    const left = Math.min(...rects.map((r) => r.left));
    const top = Math.min(...rects.map((r) => r.top));
    const right = Math.max(...rects.map((r) => r.right));
    const bottom = Math.max(...rects.map((r) => r.bottom));
    return { left, top, right, bottom };
  };
  // Whether the text is fully on screen: inside the viewport, not clipped
  // by a scrolling or clipping ancestor (such as the legend in a bottom
  // sheet), and not covered by something else.
  const inView = (node, b) => {
    if (b.left < 0 || b.top < 0 || b.right > innerWidth || b.bottom > innerHeight) return false;
    for (let e = node.parentElement; e && e !== document.documentElement; e = e.parentElement) {
      const style = getComputedStyle(e);
      if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
      const clip = e.getBoundingClientRect();
      if (b.left < clip.left || b.top < clip.top || b.right > clip.right || b.bottom > clip.bottom) return false;
    }
    const hit = document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2);
    return hit !== null && (node.parentElement.contains(hit) || hit.contains(node.parentElement));
  };
  const found = new Map();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent ?? '';
    if (!text.includes('\u{E0001}')) continue;
    const element = node.parentElement;
    if (!element?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    if (!bounds(node)) continue;
    for (const match of text.matchAll(pattern)) {
      const id = decode(match[1]);
      if (!found.has(id)) found.set(id, node);
    }
  }
  if (mark === undefined) return [...found.keys()].sort();

  const node = found.get(mark);
  if (!node) return false;
  if (!inView(node, bounds(node))) node.parentElement.scrollIntoView({ block: 'center', inline: 'center' });
  return inView(node, bounds(node));
}

// In the page: puts a mask over everything but the message with id `id`,
// padded by half its font size, or takes it away if `id` is null.
function maskAllBut(id) {
  document.getElementById('l10n-mask')?.remove();
  if (id === null) return;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const tag = '\u{E0001}' + [...id].map((c) => String.fromCodePoint(c.charCodeAt(0) + 0xe0000)).join('') + '\u{E007F}';
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.includes(tag)) continue;
    const element = node.parentElement;
    if (!element?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    if (rects.length === 0) continue;
    const pad = parseFloat(getComputedStyle(element).fontSize) / 2;
    const left = Math.min(...rects.map((r) => r.left)) - pad;
    const top = Math.min(...rects.map((r) => r.top)) - pad;
    const right = Math.max(...rects.map((r) => r.right)) + pad;
    const bottom = Math.max(...rects.map((r) => r.bottom)) + pad;
    // A fixed box on top of everything, outside the layout; its huge shadow
    // is the mask.
    const mask = document.createElement('div');
    mask.id = 'l10n-mask';
    Object.assign(mask.style, {
      position: 'fixed',
      left: `${left}px`,
      top: `${top}px`,
      width: `${right - left}px`,
      height: `${bottom - top}px`,
      borderRadius: `${pad}px`,
      boxShadow: '0 0 0 100vmax rgba(0, 0, 0, 0.55)',
      pointerEvents: 'none',
      zIndex: '2147483647',
    });
    document.documentElement.append(mask);
    return;
  }
}

export function slug(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/**
 * Takes one screenshot per message and screen, with everything but that
 * message masked, and writes them to `outDir` with screenshots.json: for
 * each, its name, screen, file and message id. Returns { shots, missing },
 * where missing lists the ids in `ids` that no screen shows.
 */
export async function takeScreenshots(outDir, { baseUrl = 'http://localhost:4173', screens = SCREENS, ids = [] } = {}) {
  mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const shots = [];
  try {
    for (const screen of screens) {
      const { name, path, sample, click, ...contextOptions } = screen;
      const context = await browser.newContext({ colorScheme: 'light', locale: 'en-US', ...contextOptions });
      const page = await context.newPage();
      if (sample) await serveSamplePlaces(page);
      const url = new URL(path, baseUrl);
      url.searchParams.set('l10n', 'ids');
      await page.goto(url.href, { waitUntil: 'networkidle' });
      await page.evaluate(() => globalThis.document.fonts.ready);
      for (const selector of click ?? []) await page.click(selector);
      await page.waitForTimeout(SETTLE_MS);
      const shown = await page.evaluate(findMessages);
      let count = 0;
      for (const id of shown) {
        const wasInView = await page.evaluate(findMessages, id);
        if (!wasInView) {
          // It was scrolled into view: let it settle, then check again.
          await page.waitForTimeout(SCROLL_SETTLE_MS);
          if (!(await page.evaluate(findMessages, id))) {
            console.warn(`${name}: can't scroll ${id} into view`);
            continue;
          }
        }
        await page.evaluate(maskAllBut, id);
        const file = `${slug(name)}--${slug(id)}.png`;
        await page.screenshot({ path: join(outDir, file) });
        await page.evaluate(maskAllBut, null);
        shots.push({ name: `${name}: ${id}`, screen: name, file, ids: [id] });
        count++;
      }
      await context.close();
      console.log(`${name}: ${count} messages`);
    }
  } finally {
    await browser.close();
  }
  writeFileSync(join(outDir, 'screenshots.json'), JSON.stringify(shots, null, 2) + '\n');
  const seen = new Set(shots.flatMap((s) => s.ids));
  const missing = ids.filter((id) => !seen.has(id));
  return { shots, missing };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const outDir = process.argv[2];
  if (!outDir) {
    console.error('usage: node scripts/screenshots.mjs OUTDIR');
    process.exit(2);
  }
  const source = compileSource(readSources().source);
  if (source.errors) {
    console.error(source.errors.join('\n'));
    process.exit(1);
  }
  const { missing } = await takeScreenshots(outDir, { baseUrl: process.env.BASE_URL || undefined, ids: Object.keys(source.messages) });
  const summary = missing.length
    ? [`No screenshot shows these ${missing.length} messages; add a screen to SCREENS in scripts/screenshots.mjs that does:`, ...missing.map((id) => `  - ${id}`)]
    : ['Every message is on a screenshot.'];
  console.log(summary.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary.join('\n') + '\n');
}
