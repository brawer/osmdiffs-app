#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Writes the edits sprite (see sprite.mjs) to public/sprites/, from where
// Vite serves it in `npm run dev` and copies it into dist/ on
// `npm run build`. The style loads it as /sprites/edits, and MapLibre
// adds .json/.png, or @2x.json/@2x.png on high-density screens.
// public/sprites/ is generated, so it is git-ignored.

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildSprite, initRenderer, readIcons } from './sprite.mjs';

const outDir = fileURLToPath(new URL('../public/sprites/', import.meta.url));
const started = performance.now();

await initRenderer();
const icons = readIcons();
mkdirSync(outDir, { recursive: true });
for (const [pixelRatio, suffix] of [
  [1, ''],
  [2, '@2x'],
]) {
  const { json, png } = buildSprite(icons, pixelRatio);
  writeFileSync(`${outDir}edits${suffix}.json`, JSON.stringify(json) + '\n');
  writeFileSync(`${outDir}edits${suffix}.png`, png);
}

const ms = Math.round(performance.now() - started);
console.log(`sprite: ${icons.length} icons → public/sprites/edits{,@2x}.{json,png} in ${ms} ms`);
