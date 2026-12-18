#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Checks the message catalogs in src/locales/ and writes messages.gen.json
// next to them, which the app imports (see messages.mjs). The JSON is
// generated, so it is git-ignored; `npm run dev`, `build`, `typecheck`
// and `test` write it first. With --check, only checks, and writes
// nothing.

import { writeFileSync } from 'node:fs';
import { compile, OUT, readSources, SOURCE_LANGUAGE } from './messages.mjs';

const check = process.argv.includes('--check');

const { errors, warnings, data } = compile(readSources());
if (errors) {
  console.error(`${SOURCE_LANGUAGE}.yaml has ${errors.length === 1 ? 'a problem' : `${errors.length} problems`}:`);
  for (const e of errors) console.error(`  ${e}`);
  process.exit(1);
}
for (const w of warnings) console.warn(`warning: ${w}`);
if (!check) writeFileSync(OUT, JSON.stringify(data) + '\n');

const count = Object.keys(data[SOURCE_LANGUAGE]).length;
const languages = Object.keys(data).length;
const what = `${count} messages in ${languages} ${languages === 1 ? 'language' : 'languages'}`;
console.log(check ? `messages: ${what}, all fine` : `messages: ${what} → messages.gen.json`);
