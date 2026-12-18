#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Puts the screenshots that scripts/screenshots.mjs took on Weblate, each
// linked to the messages it shows (see uploadScreenshots() in weblate.mjs
// and docs/localization.md).
//
//   WEBLATE_TOKEN=... WEBLATE_COMPONENT=project/component \
//     node scripts/upload-screenshots.mjs DIR
//
// DIR holds screenshots.json and the images it names. WEBLATE_URL
// defaults to https://hosted.weblate.org.

import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { uploadScreenshots, Weblate } from './weblate.mjs';

const dir = process.argv[2];
if (!dir) {
  console.error('usage: node scripts/upload-screenshots.mjs DIR');
  process.exit(2);
}

let weblate;
try {
  weblate = new Weblate({
    url: process.env.WEBLATE_URL || undefined,
    token: process.env.WEBLATE_TOKEN,
    component: process.env.WEBLATE_COMPONENT,
  });
} catch (e) {
  console.error(e.message);
  process.exit(2);
}

const shots = JSON.parse(readFileSync(join(dir, 'screenshots.json'), 'utf-8')).map((shot) => ({
  ...shot,
  png: readFileSync(join(dir, shot.file)),
}));

let warnings;
try {
  warnings = await uploadScreenshots(weblate, shots, { log: (line) => console.log(line) });
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
for (const w of warnings) console.warn(`warning: ${w}`);

const summary = [
  `Screenshots on Weblate: ${shots.map((s) => `${s.name} (${s.ids.length} messages)`).join(', ')}.`,
  ...warnings.map((w) => `Warning: ${w}`),
];
console.log(summary.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary.map((l) => `- ${l}\n`).join(''));
