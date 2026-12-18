// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The payment methods that the contact card's Payment group knows, from
// payments.yaml as scripts/build-payments.mjs compiles it: their names,
// logos and kinds, which of them a place's country uses most, and search
// by name in any language. The app never asks taginfo; how often
// OpenStreetMap uses each key comes with the config.

import { appLanguage } from '../../../lib/language.ts';
import data from './payments.gen.json';

export type Names = Readonly<{ default: string } & Record<string, string>>;

// A Simple Icons logo: one path, drawn in the brand's colour.
export interface PathLogo {
  viewBox: string;
  d: string;
  color: string;
  title: string;
}

// One of our own drawings, as [tag, attributes, children or text].
export type DrawnNode = readonly [string, Readonly<Record<string, string>>, readonly DrawnNode[] | string];

export interface DrawnLogo {
  viewBox: string;
  attrs: Readonly<Record<string, string>>;
  children: readonly DrawnNode[];
}

export type Logo = PathLogo | DrawnLogo;

export interface Method {
  id: string;
  name: Names;
  // The keys without payment:, the method's own id first, then other
  // spellings.
  keys: readonly string[];
  category: string;
  regions: readonly string[];
  // How many objects in OpenStreetMap have one of the keys.
  uses: number;
  aliases?: readonly string[];
  logo?: string;
  dark?: 'none' | 'invert' | 'auto';
  short?: string;
  label?: false;
  parents?: readonly string[];
  priority?: Readonly<Record<string, number>>;
  status?: string;
  replacedBy?: string;
  abstract?: true;
}

export interface Category {
  id: string;
  name: Names;
}

interface Data {
  categories: readonly Category[];
  methods: readonly Method[];
  logos: Readonly<Record<string, Logo>>;
  // Official languages by country, most-spoken first, from CLDR.
  languages: Readonly<Record<string, readonly string[]>>;
}

const DATA = data as unknown as Data;

export const CATEGORIES: readonly Category[] = DATA.categories;
export const METHODS: readonly Method[] = DATA.methods;

// The kind of a key that isn't in the config, as a section of its own.
export const OTHERS = 'others';

const BY_KEY = new Map(METHODS.flatMap((m) => m.keys.map((k) => [k, m] as const)));
const BY_ID = new Map(METHODS.map((m) => [m.id, m]));

export const PREFIX = 'payment:';

// The key for a method, payment:<id>.
export function keyOf(id: string): string {
  return PREFIX + id;
}

// Whether a tag key is one payment method's, such as payment:visa, as
// opposed to a modifier such as payment:cash:denominations, or
// payment:others.
export function isMethodKey(key: string): boolean {
  if (!key.startsWith(PREFIX)) return false;
  const rest = key.slice(PREFIX.length);
  return rest !== '' && !rest.includes(':') && rest !== 'others' && rest !== 'none';
}

// The method a key belongs to, by any of its spellings.
export function methodOfKey(key: string): Method | undefined {
  return key.startsWith(PREFIX) ? BY_KEY.get(key.slice(PREFIX.length)) : undefined;
}

export function methodById(id: string): Method | undefined {
  return BY_ID.get(id);
}

export function logoOf(method: Method | undefined): Logo | undefined {
  return method?.logo ? DATA.logos[method.logo] : undefined;
}

// Whether the method shows a logo, rather than its name as a mark.
export function hasLogo(method: Method | undefined): boolean {
  return logoOf(method) !== undefined;
}

// The languages to look for, from the reader's: each tag as given, then
// with its script, then the language alone, so that zh-TW finds zh-Hant
// and de-CH finds de.
function languageChain(languages: readonly string[]): string[] {
  const chain: string[] = [];
  for (const tag of languages) {
    chain.push(tag);
    try {
      const max = new Intl.Locale(tag).maximize();
      if (max.script) chain.push(`${max.language}-${max.script}`);
      chain.push(max.language);
    } catch {
      // Not a language tag.
    }
  }
  return chain;
}

// The reader's language is the app's, from the URL's `lang` parameter
// (language.ts), rather than the browser's, so that the names match the
// rest of the interface.
function readerLanguages(): readonly string[] {
  return [appLanguage()];
}

// A name in the reader's language, if the config has one.
export function nameIn(names: Names, languages: readonly string[] = readerLanguages()): string {
  for (const tag of languageChain(languages)) {
    const name = names[tag];
    if (name !== undefined) return name;
  }
  return names.default;
}

// The name that people use in the country, in one of its official
// languages, if the config has one: Мир in Russia, 支付寶 in Taiwan.
export function localNameIn(names: Names, country: string | undefined): string | undefined {
  if (!country) return undefined;
  for (const language of DATA.languages[country] ?? []) {
    // zh in China is zh-Hans; zh-Hant in Taiwan stays as it is.
    for (const tag of languageChain([`${language}-${country}`])) {
      const name = names[tag];
      if (name !== undefined) return name;
    }
  }
  return undefined;
}

// The name in the reader's language, and after it the local one if that
// is different, so that a mapper can match it with the sign at the
// place: "Mir · Мир".
export function bilingualName(names: Names, country: string | undefined, languages?: readonly string[]): string {
  const name = nameIn(names, languages);
  const local = localNameIn(names, country);
  return local === undefined || fold(local) === fold(name) ? name : `${name} · ${local}`;
}

// What to call a key that isn't in the config: payment:coop_supercard
// is "Coop Supercard".
export function titleOfKey(key: string): string {
  const rest = key.startsWith(PREFIX) ? key.slice(PREFIX.length) : key;
  return rest
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

// A method's name, or for a key not in the config, the key's title.
// With a country, the local name too, as bilingualName() has it.
export function nameOfKey(key: string, languages?: readonly string[], country?: string): string {
  const method = methodOfKey(key);
  if (!method) return titleOfKey(key);
  return country ? bilingualName(method.name, country, languages) : nameIn(method.name, languages);
}

// ---------------------------------------------------------------------
// Where methods are used.

const EU = new Set(
  'AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK'.split(' '),
);

export function usedIn(method: Method, country: string | undefined): boolean {
  return method.regions.some((r) => r === '001' || (country !== undefined && (r === country || (r === 'EU' && EU.has(country)))));
}

// The order of methods within a kind, for a country: by the config's
// priority there (1 first), then by how often OpenStreetMap uses them.
export function byPriority(country: string | undefined) {
  return (a: Method, b: Method): number => {
    const pa = (country ? a.priority?.[country] : undefined) ?? Infinity;
    const pb = (country ? b.priority?.[country] : undefined) ?? Infinity;
    if (pa !== pb) return pa - pb;
    return b.uses - a.uses || a.id.localeCompare(b.id);
  };
}

// The methods the editor offers of a kind, in their order: those used in
// the country, without abstract ones or deprecated ones, which only a
// place that has the tag shows.
export function offered(category: string, country: string | undefined): Method[] {
  return METHODS.filter(
    (m) => m.category === category && !m.abstract && m.status !== 'deprecated' && usedIn(m, country),
  ).sort(byPriority(country));
}

// ---------------------------------------------------------------------
// Search.

// Text as search compares it: compatibility forms folded (NFKC), case
// folded, and accents stripped, so that "cheque", "Chèque" and "ＣＨＥＱＵＥ"
// match.
export function fold(text: string): string {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').normalize('NFKC').toLowerCase().trim();
}

function searchTexts(method: Method): string[] {
  return [
    ...Object.values(method.name),
    ...(method.aliases ?? []),
    method.short ?? '',
    ...method.keys.flatMap((k) => [k, k.replace(/[_-]/g, ' ')]),
  ].filter(Boolean).map(fold);
}

const TEXTS = new Map(METHODS.map((m) => [m.id, searchTexts(m)]));

// How well a method matches: 0 for a name that starts with the query,
// 1 for a word that does, 2 for the query anywhere, undefined for no
// match.
function matchRank(method: Method, query: string): number | undefined {
  const texts = TEXTS.get(method.id) ?? [];
  if (texts.some((t) => t.startsWith(query))) return 0;
  if (texts.some((t) => t.split(/[\s_:-]+/).some((w) => w.startsWith(query)))) return 1;
  if (texts.some((t) => t.includes(query))) return 2;
  return undefined;
}

// The methods whose name, other names or key match `query`, best first:
// names that start with it, then words that do, then matches elsewhere;
// within each, those used in the country first,
// then by use. Deprecated methods only where `present` has them.
export function searchMethods(
  query: string,
  country: string | undefined,
  present: ReadonlySet<string> = new Set(),
  limit = 8,
): Method[] {
  const q = fold(query.startsWith(PREFIX) ? query.slice(PREFIX.length) : query);
  if (q === '') return [];
  const hits: { method: Method; rank: number }[] = [];
  for (const method of METHODS) {
    if (method.abstract) continue;
    if (method.status === 'deprecated' && !present.has(method.id)) continue;
    const rank = matchRank(method, q);
    if (rank !== undefined) hits.push({ method, rank: rank * 2 + (usedIn(method, country) ? 0 : 1) });
  }
  return hits
    .sort((a, b) => a.rank - b.rank || b.method.uses - a.method.uses)
    .slice(0, limit)
    .map((h) => h.method);
}

// A key that an experienced mapper types: payment: and then lowercase
// letters, digits and underscores, as OpenStreetMap's keys have them.
// Modifiers such as payment:cash:denominations aren't methods.
const RAW_KEY = /^payment:[a-z0-9]+(_[a-z0-9]+)*$/;

// The key that `text` names, if it is one: only when it starts with
// payment:, so that a word that someone types to search never becomes
// a tag. A key that some method spells differently goes to that method.
export function rawKey(text: string): string | undefined {
  const key = text.trim();
  if (!RAW_KEY.test(key) || key === 'payment:others' || key === 'payment:none') return undefined;
  return key;
}
