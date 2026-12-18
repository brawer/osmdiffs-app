#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Checks src/features/edits/payments/payments.yaml and writes
// payments.gen.json next to it, which the app imports (see payments.mjs).
// The JSON is generated, so it is git-ignored; `npm run dev`, `build`,
// `typecheck` and `test` write it first. With --check, only checks, and
// writes nothing.

import { writeFileSync } from 'node:fs';
import { compile, initRenderer, OUT, readSources } from './payments.mjs';

const check = process.argv.includes('--check');
const started = performance.now();

await initRenderer();
let sources;
try {
  sources = readSources();
} catch (e) {
  // A YAML syntax error, with the line and a snippet.
  console.error(`payments.yaml: ${e.message}`);
  process.exit(1);
}
const { errors, data } = compile(sources);
if (errors) {
  console.error(`payments.yaml has ${errors.length === 1 ? 'a problem' : `${errors.length} problems`}:`);
  for (const e of errors) console.error(`  ${e}`);
  process.exit(1);
}
if (!check) writeFileSync(OUT, JSON.stringify(data) + '\n');

const ms = Math.round(performance.now() - started);
const what = `${data.methods.length} methods, ${Object.keys(data.logos).length} logos`;
console.log(check ? `payments: ${what}, all fine` : `payments: ${what} → payments.gen.json in ${ms} ms`);
