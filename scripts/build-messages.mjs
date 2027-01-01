#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Checks the message catalogs in src/locales/ and src/locales/metrics/,
// and writes a messages.gen.json next to each, which the app imports (see
// messages.mjs). The JSON is generated, so it is git-ignored; `npm run
// dev`, `build`, `typecheck` and `test` write it first. With --check, only
// checks, and writes nothing.

import { writeFileSync } from 'node:fs';
import { CATALOGS, compile, outFile, readSources, SOURCE_LANGUAGE } from './messages.mjs';

const check = process.argv.includes('--check');

for (const [name, dir] of Object.entries(CATALOGS)) {
  const { errors, warnings, data } = compile(readSources(dir));
  if (errors) {
    console.error(`${name}: ${SOURCE_LANGUAGE}.yaml has ${errors.length === 1 ? 'a problem' : `${errors.length} problems`}:`);
    for (const e of errors) console.error(`  ${e}`);
    process.exit(1);
  }
  for (const w of warnings) console.warn(`warning: ${name}: ${w}`);
  if (!check) writeFileSync(outFile(dir), JSON.stringify(data) + '\n');

  const count = Object.keys(data[SOURCE_LANGUAGE]).length;
  const languages = Object.keys(data).length;
  const what = `${count} messages in ${languages} ${languages === 1 ? 'language' : 'languages'}`;
  console.log(check ? `messages (${name}): ${what}, all fine` : `messages (${name}): ${what} → messages.gen.json`);
}
