#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Syncs the interface's messages with Hosted Weblate (see weblate.mjs and
// docs/localization.md): uploads what changed in en.yaml, sets each
// message's explanation to its note there, and writes the finished
// translations to src/locales/<language>.json.
//
//   WEBLATE_TOKEN=... WEBLATE_COMPONENT=project/component \
//     node scripts/sync-weblate.mjs [--dry-run]
//
// WEBLATE_URL defaults to https://hosted.weblate.org. With --dry-run,
// uploads nothing, but still writes src/locales/.

import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compileSource, DIR as LOCALES, readSources, SOURCE_LANGUAGE } from './messages.mjs';
import { sync, syncExplanations, Weblate } from './weblate.mjs';

const dryRun = process.argv.includes('--dry-run');

const sources = readSources();
const source = compileSource(sources.source);
if (source.errors) {
  console.error(`${SOURCE_LANGUAGE}.yaml has problems; run npm run messages for details`);
  process.exit(1);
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

let result;
let explained;
try {
  result = await sync(weblate, source, sources.translations, { dryRun, log: (line) => console.log(line) });
  explained = await syncExplanations(weblate, source, { dryRun });
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
const { uploaded, translations, warnings } = result;
for (const w of warnings) console.warn(`warning: ${w}`);
for (const [language, json] of Object.entries(translations)) {
  writeFileSync(join(LOCALES, `${language}.json`), json);
}

const languages = Object.keys(translations);
const summary = [
  `Weblate sync${dryRun ? ' (dry run)' : ''}: ${Object.keys(source.messages).length} messages.`,
  uploaded.length ? `Uploaded: ${uploaded.join(', ')}.` : 'Uploaded nothing; Weblate already had every message.',
  languages.length ? `Downloaded: ${languages.join(', ')}.` : 'No translations on Weblate yet.',
  explained.length ? `${dryRun ? 'Explanations to set' : 'Explanations set'} from en.yaml's notes: ${explained.join(', ')}.` : 'Every explanation already matched its note in en.yaml.',
  ...warnings.map((w) => `Warning: ${w}`),
];
console.log(summary.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary.map((l) => `- ${l}\n`).join(''));
