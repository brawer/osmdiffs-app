// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The language of the app's interface (osmdiffs-app#124).
//
// Until the app has a language picker, it is chosen only by a `lang`
// parameter in the URL, such as `?lang=de-CH` or `?lang=ar`, which the
// app keeps on every link and navigation (see withStickyParams() in
// route.ts). Without one, the app is in English, whatever the browser's
// languages, so that work on other languages doesn't reach readers who
// didn't ask for it.
//
// The language picks the interface's messages (messages.ts), the names
// of payment methods, and whether the page is laid out left-to-right or
// right-to-left.

export const DEFAULT_LANGUAGE = 'en';

// A BCP 47 language tag in its canonical form ("de-ch" -> "de-CH",
// "iw" -> "he"), or undefined if the value isn't one.
export function parseLanguage(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  try {
    return Intl.getCanonicalLocales(value)[0];
  } catch {
    return undefined;
  }
}

// Scripts that are written right-to-left, by ISO 15924 code. Unicode's
// list, except for historic scripts that no interface would use.
const RTL_SCRIPTS = new Set([
  'Adlm', // Adlam, for Fulani
  'Arab', // Arabic, Persian, Urdu, Pashto, Sorani Kurdish, ...
  'Hebr', // Hebrew, Yiddish
  'Mand', // Mandaic
  'Mend', // Mende Kikakui
  'Nkoo', // N'Ko
  'Rohg', // Hanifi Rohingya
  'Samr', // Samaritan
  'Syrc', // Syriac
  'Thaa', // Thaana, for Dhivehi
]);

// Which way a language is written, from its script: the one in the tag,
// or else the one CLDR's likely subtags give the language, so that "ar"
// and "ur" are right-to-left but "az-Latn" and "pa" are not. Decided
// here rather than by Intl.Locale's getTextInfo(), which not all
// browsers have.
export function textDirection(tag: string): 'ltr' | 'rtl' {
  try {
    const script = new Intl.Locale(tag).maximize().script;
    return script !== undefined && RTL_SCRIPTS.has(script) ? 'rtl' : 'ltr';
  } catch {
    return 'ltr';
  }
}

// The languages to look for, from the reader's: each tag as given, then
// with its script, then the language alone, so that zh-TW finds zh-Hant
// and de-CH finds de.
export function languageChain(languages: readonly string[]): string[] {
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

// Of some names by BCP 47 language tag, the one for a reader of
// `language`: one that languageChain() finds, else one of a region where
// the language is written the same way, so that de finds de-CH, but
// zh-Hans not zh-TW. Undefined if there is none.
export function nameIn(names: Readonly<Record<string, string>>, language: string = appLanguage()): string | undefined {
  const tags = Object.keys(names).sort();
  const written = (tag: string) => languageChain([tag])[1];
  for (const link of languageChain([language])) {
    const tag = tags.find((t) => parseLanguage(t) === link);
    if (tag !== undefined) return names[tag];
  }
  const tag = tags.find((t) => written(t) !== undefined && written(t) === written(language));
  return tag === undefined ? undefined : names[tag];
}

// The best of some names by BCP 47 language tag for a reader of
// `language`: the one nameIn() finds, failing that, the English one, or
// else the first by tag.
export function pickLanguage(names: Readonly<Record<string, string>>, language: string = appLanguage()): string | undefined {
  const best = nameIn(names, language) ?? nameIn(names, DEFAULT_LANGUAGE);
  if (best !== undefined) return best;
  const first = Object.keys(names).sort()[0];
  return first === undefined ? undefined : names[first];
}

let current = DEFAULT_LANGUAGE;

// The interface language, as a canonical BCP 47 tag.
export function appLanguage(): string {
  return current;
}

// Which way the interface runs; on 'rtl', the side panel is on the right.
export function appDirection(): 'ltr' | 'rtl' {
  return textDirection(current);
}

// Switches the interface to a language, or back to the default one, and
// marks up the page with it: <html lang="..." dir="...">, so that the
// browser picks fonts, hyphenation and the reading direction, and CSS
// with logical properties (margin-inline-start, ...) mirrors the layout.
export function setAppLanguage(tag: string | undefined, root: HTMLElement | undefined = globalThis.document?.documentElement): void {
  current = tag ?? DEFAULT_LANGUAGE;
  if (!root) return;
  root.lang = current;
  root.dir = textDirection(current);
}

const numberFormats = new Map<string, Intl.NumberFormat>();

// A number such as a count of edits, written the way the interface
// language writes it: "16,183" in English and Hebrew, "16.183" in German,
// "16'183" in Swiss German. Not in the browser's language, which can
// differ from the interface's: "16'183" from a Swiss browser comes out
// as "183'16" on a right-to-left page, because Unicode's bidirectional
// algorithm treats the apostrophe as a neutral between two numbers, and
// places it the way the page runs.
export function formatNumber(n: number): string {
  let format = numberFormats.get(current);
  if (!format) {
    format = new Intl.NumberFormat(current);
    numberFormats.set(current, format);
  }
  return format.format(n);
}

const regionNames = new Map<string, Intl.DisplayNames>();

// The short name of a country in the interface language, from its ISO
// 3166-1 code: "Switzerland" for CH, "Schweiz" in German, and "Hong Kong"
// for HK, not "Hong Kong SAR China". A value that isn't such a code, or
// that has no name, comes back as it is, so that a mistake such as "ch"
// or "UK" in a tag stays visible.
export function countryName(code: string): string {
  // Other codes make of() throw. ZZ is CLDR's "Unknown Region".
  if (!/^[A-Z]{2}$/.test(code) || code === 'ZZ') return code;
  // of() also names aliases and former countries, such as UK for GB.
  if (new Intl.Locale(`und-${code}`).region !== code) return code;
  let names = regionNames.get(current);
  if (!names) {
    names = new Intl.DisplayNames([current, DEFAULT_LANGUAGE], { type: 'region', style: 'short', fallback: 'none' });
    regionNames.set(current, names);
  }
  return names.of(code) ?? code;
}
