// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The interface's message catalogs (osmdiffs-app#124): the English source
// in src/locales/en.yaml, written by hand, and its translations next to
// it, such as src/locales/de-CH.json, which come from Weblate. compile()
// checks them and makes messages.gen.json, which src/lib/messages.ts
// formats.
//
// A problem in en.yaml stops the build. A problem in a translation only
// drops that message, with a warning, so that one translator's slip
// doesn't keep a release from going out; the app shows the English
// message instead.

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load as loadYaml } from 'js-yaml';
import { parseMessage, validate, visit } from 'messageformat';

export const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'locales');
export const SOURCE_LANGUAGE = 'en';

// The catalogs, by name: the app's own, and the metrics dashboard's, which
// is apart because it loads with the dashboard only, and isn't on Weblate
// yet (osmdiffs-app#201). Each folder has an en.yaml, its translations,
// and the messages.gen.json that build-messages.mjs writes.
export const CATALOGS = { app: DIR, metrics: join(DIR, 'metrics') };

/** Where the compiled messages of the catalog in `dir` go. */
export const outFile = (dir) => join(dir, 'messages.gen.json');

// Lowercase words, separated by dots: class.food, edits.count.
const ID = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$/;

/**
 * Reads the catalogs from `dir`: { source, translations }, where source is
 * the text of en.yaml and translations maps each language tag to the text
 * of its JSON file.
 */
export function readSources(dir = DIR) {
  const source = readFileSync(join(dir, `${SOURCE_LANGUAGE}.yaml`), 'utf-8');
  const translations = {};
  for (const name of readdirSync(dir).sort()) {
    if (!name.endsWith('.json') || name.endsWith('.gen.json')) continue;
    translations[name.slice(0, -'.json'.length)] = readFileSync(join(dir, name), 'utf-8');
  }
  return { source, translations };
}

// The names of the variables that a message takes from the code, such as
// "count" for {$count}, or an error if it isn't valid MessageFormat 2.
function check(text) {
  let message;
  try {
    message = parseMessage(text);
    validate(message);
  } catch (e) {
    return { error: e.message };
  }
  const variables = new Set();
  const declared = new Set();
  visit(message, {
    declaration(d) {
      if (d.type === 'local') declared.add(d.name);
    },
    value(v) {
      if (v.type === 'variable') variables.add(v.name);
    },
  });
  // A .local declares a variable of the message's own.
  for (const name of declared) variables.delete(name);
  return { variables };
}

// A message's note for translators, with its variables' examples added.
// XLIFF 2.0 could hold them as the `disp` of <ph> elements, but Weblate
// doesn't show that yet (https://github.com/WeblateOrg/weblate/issues/23828).
function noteWithExamples(note, examples) {
  const sentences = Object.entries(examples).map(([name, value]) => `{$${name}} is, for example, “${value}”.`);
  return [...(note === undefined ? [] : [note]), ...sentences].join(' ');
}

/**
 * Parses and checks en.yaml. Returns { errors } if it has problems, else
 * { messages, notes, examples, variables }, each keyed by message id. The
 * examples, such as { distance: '165 m' }, are also told in the notes.
 */
export function compileSource(text) {
  const errors = [];
  let doc;
  try {
    doc = loadYaml(text);
  } catch (e) {
    return { errors: [e.message] };
  }
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) {
    return { errors: ['must be a mapping from message ids to messages'] };
  }
  const messages = {};
  const notes = {};
  const examples = {};
  const variables = {};
  for (const [id, value] of Object.entries(doc)) {
    if (!ID.test(id)) {
      errors.push(`${id}: ids are lowercase words separated by dots, such as class.food`);
      continue;
    }
    let message;
    let note;
    let example = {};
    if (typeof value === 'string') {
      message = value;
    } else if (value !== null && typeof value === 'object' && !Array.isArray(value) && typeof value.message === 'string') {
      const extra = Object.keys(value).filter((k) => !['message', 'note', 'examples'].includes(k));
      if (extra.length) errors.push(`${id}: unknown ${extra.join(', ')}; a message has only message, note and examples`);
      if (value.note !== undefined && typeof value.note !== 'string') errors.push(`${id}: note must be text`);
      if (value.examples !== undefined) {
        const given = value.examples;
        if (given !== null && typeof given === 'object' && Object.values(given).every((v) => typeof v === 'string')) example = given;
        else errors.push(`${id}: examples must be a mapping from variables to text`);
      }
      message = value.message;
      note = value.note;
    } else {
      errors.push(`${id}: must be a message, or { message, note, examples }`);
      continue;
    }
    if (message.trim() === '') {
      errors.push(`${id}: message is empty`);
      continue;
    }
    const checked = check(message);
    if (checked.error) {
      errors.push(`${id}: ${checked.error}`);
      continue;
    }
    const unknown = Object.keys(example).filter((name) => !checked.variables.has(name));
    if (unknown.length) {
      errors.push(`${id}: has examples for ${unknown.map((v) => `{$${v}}`).join(', ')}, which the message doesn't use`);
      continue;
    }
    messages[id] = message;
    examples[id] = example;
    if (note !== undefined || Object.keys(example).length) notes[id] = noteWithExamples(note, example);
    variables[id] = checked.variables;
  }
  if (errors.length) return { errors };
  return { messages, notes, examples, variables };
}

/**
 * Checks the translation for `language` against the source, as compiled
 * by compileSource(). Returns { messages, warnings }: the messages that
 * passed, and why the others were left out.
 */
export function compileTranslation(language, text, source) {
  const warnings = [];
  const fail = (why) => ({ messages: {}, warnings: [`${language}.json: ${why}`] });
  let canonical;
  try {
    canonical = Intl.getCanonicalLocales(language)[0];
  } catch {
    return fail('the file name is not a BCP 47 language tag');
  }
  if (canonical !== language) return fail(`the file name should be ${canonical}.json`);
  if (language === SOURCE_LANGUAGE) return fail(`English is in ${SOURCE_LANGUAGE}.yaml`);
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (e) {
    return fail(e.message);
  }
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) {
    return fail('must be an object from message ids to messages');
  }
  const messages = {};
  for (const [id, message] of Object.entries(doc)) {
    const where = `${language}.json: ${id}`;
    if (!Object.hasOwn(source.messages, id)) {
      warnings.push(`${where}: not in ${SOURCE_LANGUAGE}.yaml`);
      continue;
    }
    // Weblate leaves the messages that nobody has translated yet empty.
    if (message === '') continue;
    if (typeof message !== 'string') {
      warnings.push(`${where}: must be text`);
      continue;
    }
    const checked = check(message);
    if (checked.error) {
      warnings.push(`${where}: ${checked.error}`);
      continue;
    }
    const unknown = [...checked.variables].filter((v) => !source.variables[id].has(v));
    if (unknown.length) {
      warnings.push(`${where}: uses ${unknown.map((v) => `{$${v}}`).join(', ')}, which the English message doesn't have`);
      continue;
    }
    messages[id] = message;
  }
  return { messages, warnings };
}

/**
 * Compiles the catalogs that readSources() read. Returns { errors } if
 * en.yaml has problems, else { data, warnings }, where data is the
 * contents of messages.gen.json: the messages of each language, keyed by
 * its BCP 47 tag, English first.
 */
export function compile({ source, translations }) {
  const compiled = compileSource(source);
  if (compiled.errors) return { errors: compiled.errors };
  const data = { [SOURCE_LANGUAGE]: compiled.messages };
  const warnings = [];
  for (const [language, text] of Object.entries(translations)) {
    const translated = compileTranslation(language, text, compiled);
    warnings.push(...translated.warnings);
    if (Object.keys(translated.messages).length) data[language] = translated.messages;
  }
  return { data, warnings };
}
