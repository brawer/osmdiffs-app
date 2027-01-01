// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The interface's messages, in the language that language.ts picks
// (osmdiffs-app#124). They are written in English in src/locales/en.yaml
// and translated on Weblate; scripts/build-messages.mjs compiles them all
// into messages.gen.json, and t() formats them as Unicode MessageFormat 2.

import { MessageFormat } from 'messageformat';
import catalogs from '../locales/messages.gen.json';
import { appLanguage, DEFAULT_LANGUAGE, languageChain } from './language.ts';

// The id of a message in en.yaml, such as 'class.food'; a typo is a type
// error.
export type MessageId = keyof (typeof catalogs)['en'];

// Messages by id, for each language by its BCP 47 tag.
export type Catalogs = Readonly<Record<string, Readonly<Record<string, string>> | undefined>>;

const formatters = new WeakMap<Catalogs, Map<string, MessageFormat>>();

// Formats message `id` in `language`: the translation for the language, or
// for a more general one (de-CH, then de), else the English message. The
// message is formatted for the reader's language even when it falls back
// to a more general one, so that de-CH gets Swiss number formatting from
// a translation into German, but English stays English. A value can be a
// function that gets this language, such as for a distance with its unit.
export function formatMessage(
  catalogs: Catalogs,
  language: string,
  id: string,
  values?: Record<string, unknown>,
): string {
  let cache = formatters.get(catalogs);
  if (!cache) {
    cache = new Map();
    formatters.set(catalogs, cache);
  }
  const chain = languageChain([language]);
  for (const tag of [...chain, DEFAULT_LANGUAGE]) {
    const source = catalogs[tag]?.[id];
    if (source === undefined) continue;
    const locale = chain.includes(tag) ? language : DEFAULT_LANGUAGE;
    const key = `${locale}\u0000${tag}\u0000${id}`;
    let mf = cache.get(key);
    if (!mf) {
      mf = new MessageFormat(locale, source);
      cache.set(key, mf);
    }
    const resolved =
      values &&
      Object.fromEntries(
        Object.entries(values).map(([name, value]) => [name, typeof value === 'function' ? (value(locale) as unknown) : value]),
      );
    return mf.format(resolved, (error) => console.warn(`message ${id} in ${tag}:`, error));
  }
  return id;
}

// Whether messages carry their ids, for screenshots (see tagMessage()).
const tagging = globalThis.location !== undefined && new URLSearchParams(globalThis.location.search).get('l10n') === 'ids';

// The t() of a catalog. A part of the app with a catalog of its own, such
// as the metrics dashboard, makes its own; see docs/localization.md.
export function translator<Id extends string>(
  catalogs: Catalogs & { en: Record<Id, string> },
): (id: Id, values?: Record<string, unknown>) => string {
  return (id, values) => {
    const text = formatMessage(catalogs, appLanguage(), id, values);
    return tagging ? tagMessage(id, text) : text;
  };
}

// A message in the interface language, with the values for its variables,
// such as t('edits.count', { count: 3 }).
export const t = translator<MessageId>(catalogs);

// For the screenshots that translators see on Weblate, the page can be
// opened with ?l10n=ids, and then every message carries its id in
// invisible characters, so that scripts/screenshots.mjs can tell which
// messages a screenshot shows. The id is spelled in Unicode's tag
// characters (U+E0020 to U+E007E, one for each ASCII character), between
// U+E0001 LANGUAGE TAG and U+E007F CANCEL TAG; browsers draw none of
// them.
const TAG_START = '\u{E0001}';
const TAG_END = '\u{E007F}';

export function tagMessage(id: string, text: string): string {
  let tag = TAG_START;
  for (const c of id) tag += String.fromCodePoint(0xe0000 + c.charCodeAt(0));
  return text + tag + TAG_END;
}

// The ids that tagMessage() put into `text`, in order.
export function taggedIds(text: string): string[] {
  const ids: string[] = [];
  for (const match of text.matchAll(/\u{E0001}([\u{E0020}-\u{E007E}]+)\u{E007F}/gu)) {
    ids.push([...match[1]!].map((c) => String.fromCharCode(c.codePointAt(0)! - 0xe0000)).join(''));
  }
  return ids;
}

