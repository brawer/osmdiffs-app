// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// What the edit panel's footer remembers: which edits someone verified
// in this session (so going back to one doesn't ask again), and which
// editor they picked last, across visits.

import type { EditRecord } from '../../lib/data/editsTiles.ts';
import { URL_LIKE } from './tagDiff.ts';

export type Editor = 'id' | 'josm';

const EDITOR_KEY = 'osmdiffs.editor';
const VERIFIED_KEY = 'osmdiffs.verified';
const MAX_VERIFIED = 500;

function storage(kind: 'local' | 'session'): Storage | undefined {
  try {
    return kind === 'local' ? globalThis.localStorage : globalThis.sessionStorage;
  } catch {
    // Storage can be blocked, as in some private windows.
    return undefined;
  }
}

export function preferredEditor(): Editor {
  return storage('local')?.getItem(EDITOR_KEY) === 'josm' ? 'josm' : 'id';
}

export function setPreferredEditor(editor: Editor): void {
  try {
    storage('local')?.setItem(EDITOR_KEY, editor);
  } catch {
    // Full or blocked; the choice then lasts for this panel only.
  }
}

function verifiedIds(): string[] {
  try {
    const parsed: unknown = JSON.parse(storage('session')?.getItem(VERIFIED_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function isVerified(editId: string): boolean {
  return verifiedIds().includes(editId);
}

export function markVerified(editId: string): void {
  const ids = verifiedIds().filter((id) => id !== editId);
  ids.push(editId);
  try {
    storage('session')?.setItem(VERIFIED_KEY, JSON.stringify(ids.slice(-MAX_VERIFIED)));
  } catch {
    // As above.
  }
}

// A page that can help verify an edit: a store page from one of its
// sources, or a URL in a tag, either in OpenStreetMap or in AllThePlaces
// (website, contact:website, website:en and so on).
export interface VerifyPage {
  url: string;
  site: string;
  // The spider whose store page this is, or the tag key holding it.
  via: string;
}

// The key order for tag URLs: website first, then its variants, then the rest.
function keyRank(key: string): number {
  if (key === 'website') return 0;
  if (key === 'contact:website') return 1;
  if (/(^|:)website(:|$)/.test(key)) return 2;
  return 3;
}

function siteOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function sameUrl(url: string): string {
  return url
    .replace(/^https?:\/\/(www\.)?/i, '')
    .replace(/\/+$/, '')
    .toLowerCase();
}

// Warnings that ask a mapper to look at the place itself; edits with one
// offer street-level photos around the place first.
const STREET_LEVEL_WARNINGS = new Set(['needs_street_level_verification', 'former_brand']);

// Street-level photos around a point, in Mapillary's and Panoramax's own
// viewers. Panoramax needs no account; Mapillary has more coverage.
export function streetLevelPages([lng = 0, lat = 0]: readonly number[]): VerifyPage[] {
  const la = lat.toFixed(7);
  const lo = lng.toFixed(7);
  return [
    { url: `https://www.mapillary.com/app/?lat=${la}&lng=${lo}&z=19`, site: 'Mapillary', via: 'photos nearby' },
    { url: `https://api.panoramax.xyz/#focus=map&map=19/${la}/${lo}`, site: 'Panoramax', via: 'photos nearby' },
  ];
}

// The distinct pages that can help verify an edit: street-level photos
// if a warning asks for them, its sources' store pages, in source order, then URL-like tag values from the live
// OpenStreetMap tags and the edit's old, new and AllThePlaces values.
export function verifyPages(record: EditRecord, live?: Readonly<Record<string, string>>): VerifyPage[] {
  const seen = new Set<string>();
  const pages: VerifyPage[] = [];
  const add = (url: string, via: string) => {
    const norm = sameUrl(url);
    if (seen.has(norm)) return;
    seen.add(norm);
    pages.push({ url, site: siteOf(url), via });
  };
  if (record.warnings.some((w) => STREET_LEVEL_WARNINGS.has(w.split(':')[0]!))) {
    for (const p of streetLevelPages(record.position)) {
      seen.add(sameUrl(p.url));
      pages.push(p);
    }
  }
  for (const s of record.sources) if (s.sourceUrl) add(s.sourceUrl, s.spider);
  const tagged: [string, string][] = [];
  const collect = (key: string, value: string | null | undefined) => {
    if (!value) return;
    for (const part of value.split(';')) {
      const url = part.trim();
      if (URL_LIKE.test(url)) tagged.push([key, url]);
    }
  };
  for (const [k, v] of Object.entries(live ?? {})) collect(k, v);
  for (const c of record.changes) {
    collect(c.key, c.old);
    collect(c.key, c.new);
    collect(c.key, c.atp);
  }
  tagged.sort((x, y) => keyRank(x[0]) - keyRank(y[0]) || x[0].localeCompare(y[0]));
  for (const [key, url] of tagged) add(url, key);
  return pages;
}
