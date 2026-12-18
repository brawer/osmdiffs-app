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
// a translation into German, but English stays English.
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
    return mf.format(values, (error) => console.warn(`message ${id} in ${tag}:`, error));
  }
  return id;
}

// A message in the interface language, with the values for its variables,
// such as t('edits.count', { count: 3 }).
export function t(id: MessageId, values?: Record<string, unknown>): string {
  return formatMessage(catalogs, appLanguage(), id, values);
}
