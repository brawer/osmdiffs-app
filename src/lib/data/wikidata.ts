// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Labels of Wikidata items, for the Wikidata IDs in the edit panel
// (osmdiffs-app#52): one wbgetentities call per panel for the IDs that
// aren't known yet, in the browser's language with English as fallback.
// The same call gives the items' names in the interface language, for the
// cities and states of addresses.
// A failed call leaves the IDs without labels, and is retried the next
// time they are asked for.

import { appLanguage } from '../language.ts';

export const WIKIDATA_API = 'https://www.wikidata.org/w/api.php';
// wbgetentities takes at most 50 IDs per call.
const MAX_IDS = 50;

const labels = new Map<string, string | null>();
// By interface language and ID.
const names = new Map<string, string | null>();
const nameKey = (qid: string) => `${appLanguage()} ${qid}`;

export function knownLabel(qid: string): string | undefined {
  return labels.get(qid) ?? undefined;
}

// An item's name in the interface language, without English as fallback.
export function knownName(qid: string): string | undefined {
  return names.get(nameKey(qid)) ?? undefined;
}

export function entitiesUrl(qids: readonly string[], languages: readonly string[]): string {
  const params = new URLSearchParams({
    action: 'wbgetentities',
    ids: qids.join('|'),
    props: 'labels',
    languages: languages.join('|'),
    languagefallback: '1',
    format: 'json',
    origin: '*',
  });
  return `${WIKIDATA_API}?${params.toString()}`;
}

// Reads the labels from a wbgetentities answer, the first language that
// has one winning.
export function parseLabels(body: unknown, languages: readonly string[]): Map<string, string | null> {
  const result = new Map<string, string | null>();
  const entities = (body as { entities?: Record<string, { labels?: Record<string, { value?: unknown }> }> } | null)
    ?.entities;
  if (!entities) return result;
  for (const [qid, entity] of Object.entries(entities)) {
    let label: string | null = null;
    for (const lang of languages) {
      const value = entity.labels?.[lang]?.value;
      if (typeof value === 'string') {
        label = value;
        break;
      }
    }
    if (label === null) {
      const any = Object.values(entity.labels ?? {})[0]?.value;
      if (typeof any === 'string') label = any;
    }
    result.set(qid, label);
  }
  return result;
}

// Reads the names in `language` from a wbgetentities answer. Where an item
// has none, Wikidata falls back to other languages: a variant of the same
// language is fine, and so is `mul`, its name in most languages.
export function parseNames(body: unknown, language: string): Map<string, string | null> {
  const result = new Map<string, string | null>();
  const entities = (
    body as { entities?: Record<string, { labels?: Record<string, { language?: string; value?: unknown }> }> } | null
  )?.entities;
  const base = (tag: string) => tag.toLowerCase().split('-')[0]!;
  const wanted = preferredLanguages([language]).filter((code) => base(code) === base(language));
  for (const [qid, entity] of Object.entries(entities ?? {})) {
    const label = wanted
      .map((code) => entity.labels?.[code])
      .find((l) => typeof l?.value === 'string' && [base(language), 'mul'].includes(base(l.language ?? language)));
    result.set(qid, (label?.value as string | undefined) ?? null);
  }
  return result;
}

// The browser's languages, base codes first ("de-CH" also asks for
// "de"), and English last.
export function preferredLanguages(navigatorLanguages: readonly string[] = navigator.languages ?? []): string[] {
  const out: string[] = [];
  for (const tag of navigatorLanguages) {
    for (const code of [tag.toLowerCase(), tag.toLowerCase().split('-')[0]!]) {
      if (code && !out.includes(code)) out.push(code);
    }
  }
  if (!out.includes('en')) out.push('en');
  return out.slice(0, 8);
}

// Fetches the labels and names of the IDs not known yet.
export async function fetchLabels(qids: readonly string[], fetchFn: typeof fetch = fetch): Promise<void> {
  const missing = [...new Set(qids)].filter((q) => !labels.has(q) || !names.has(nameKey(q))).slice(0, MAX_IDS);
  if (missing.length === 0) return;
  const languages = preferredLanguages();
  const language = appLanguage();
  const asked = [...new Set([...languages, ...preferredLanguages([language])])];
  const res = await fetchFn(entitiesUrl(missing, asked));
  if (!res.ok) throw new Error(`Wikidata API: HTTP ${res.status}`);
  const body: unknown = await res.json();
  const [newLabels, newNames] = [parseLabels(body, languages), parseNames(body, language)];
  // IDs the answer leaves out have no label to wait for.
  for (const qid of missing) {
    labels.set(qid, newLabels.get(qid) ?? null);
    names.set(`${language} ${qid}`, newNames.get(qid) ?? null);
  }
}
