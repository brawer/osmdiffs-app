// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Labels of Wikidata items, for the Wikidata IDs in the edit panel
// (osmdiffs-app#52): one wbgetentities call per panel for the IDs that
// aren't known yet, in the browser's language with English as fallback.
// A failed call leaves the IDs without labels, and is retried the next
// time they are asked for.

export const WIKIDATA_API = 'https://www.wikidata.org/w/api.php';
// wbgetentities takes at most 50 IDs per call.
const MAX_IDS = 50;

const labels = new Map<string, string | null>();

export function knownLabel(qid: string): string | undefined {
  return labels.get(qid) ?? undefined;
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

// Fetches the labels of the IDs not known yet.
export async function fetchLabels(qids: readonly string[], fetchFn: typeof fetch = fetch): Promise<void> {
  const missing = [...new Set(qids)].filter((q) => !labels.has(q)).slice(0, MAX_IDS);
  if (missing.length === 0) return;
  const languages = preferredLanguages();
  const res = await fetchFn(entitiesUrl(missing, languages));
  if (!res.ok) throw new Error(`Wikidata API: HTTP ${res.status}`);
  for (const [qid, label] of parseLabels(await res.json(), languages)) labels.set(qid, label);
  // IDs the answer leaves out have no label to wait for.
  for (const qid of missing) if (!labels.has(qid)) labels.set(qid, null);
}
