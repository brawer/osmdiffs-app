#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Moves the interface's messages between src/locales/ and the XLIFF 2.0
// files that Weblate holds (osmdiffs-app#124; see xliff.mjs).
//
//   node scripts/l10n.mjs export DIR
//
// Writes DIR/en.xliff, the template with the English messages, and
// DIR/<language>.xliff for every language that has a translation in
// src/locales/ or a file in DIR already. A file in DIR is taken as
// Weblate's current one, and brought up to date with en.yaml; a language
// without one starts from its JSON in src/locales/.
//
//   node scripts/l10n.mjs import DIR
//
// Writes src/locales/<language>.json from each DIR/<language>.xliff, with
// the finished translations that are valid MessageFormat 2.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compileSource, compileTranslation, DIR as LOCALES, readSources, SOURCE_LANGUAGE } from './messages.mjs';
import { mergeXliff, readXliff, translationJson } from './xliff.mjs';

const [command, dir] = process.argv.slice(2);
if (!['export', 'import'].includes(command) || !dir) {
  console.error('usage: node scripts/l10n.mjs export|import DIR');
  process.exit(2);
}

const sources = readSources();
const source = compileSource(sources.source);
if (source.errors) {
  console.error(`${SOURCE_LANGUAGE}.yaml has problems; run npm run messages for details`);
  process.exit(1);
}

const xliffFiles = existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.xliff')).sort() : [];
const languageOf = (name) => name.slice(0, -'.xliff'.length);

if (command === 'export') {
  mkdirSync(dir, { recursive: true });
  const languages = new Set([...Object.keys(sources.translations), ...xliffFiles.map(languageOf)]);
  languages.delete(SOURCE_LANGUAGE);
  writeFileSync(join(dir, `${SOURCE_LANGUAGE}.xliff`), mergeXliff(source, SOURCE_LANGUAGE));
  for (const language of [...languages].sort()) {
    const path = join(dir, `${language}.xliff`);
    const existing = existsSync(path) ? readFileSync(path, 'utf-8') : undefined;
    const seed = existing === undefined && sources.translations[language] ? JSON.parse(sources.translations[language]) : {};
    writeFileSync(path, mergeXliff(source, language, { existing, seed }));
  }
  console.log(`l10n: ${Object.keys(source.messages).length} messages → ${dir}/, for en and ${languages.size} other ${languages.size === 1 ? 'language' : 'languages'}`);
} else {
  let count = 0;
  for (const name of xliffFiles) {
    const language = languageOf(name);
    if (language === SOURCE_LANGUAGE) continue;
    let read;
    try {
      read = readXliff(readFileSync(join(dir, name), 'utf-8'));
    } catch (e) {
      console.error(`${name}: ${e.message}`);
      process.exit(1);
    }
    let canonical;
    try {
      canonical = Intl.getCanonicalLocales(language)[0];
    } catch {
      canonical = undefined;
    }
    if (read.language !== language || canonical !== language) {
      console.error(`${name}: is for ${read.language}; Weblate's language code style should be BCP 47`);
      process.exit(1);
    }
    // Leaves out what the build would drop anyway, such as a translation
    // that isn't valid MessageFormat 2, so that git never holds it.
    const { messages, warnings } = compileTranslation(language, JSON.stringify(read.messages), source);
    for (const w of warnings) console.warn(`warning: ${w}`);
    writeFileSync(join(LOCALES, `${language}.json`), translationJson(source, messages));
    count++;
  }
  console.log(`l10n: ${count} ${count === 1 ? 'language' : 'languages'} → src/locales/`);
}
