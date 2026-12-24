// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Links from the detail panels to a place on OpenStreetMap and on the
// AllThePlaces map, and what to call the AllThePlaces side.

import type { SpiderName } from '../../lib/data/editsTiles.ts';
import { pickLanguage } from '../../lib/language.ts';

export function osmUrl(osm: { type: string; id: number }): string {
  return `https://www.openstreetmap.org/${osm.type}/${osm.id}`;
}

// The AllThePlaces map around a place. It can't open the place's own
// bubble, but shows what else AllThePlaces has around it.
export function atpMapUrl(position: number[]): string {
  return `https://alltheplaces.xyz/map.html#19/${position[1]!.toFixed(7)}/${position[0]!.toFixed(7)}`;
}

// The head of OpenStreetMap's column, without the version line.
export function osmLink(osm: { type: string; id: number }): { href: string; title: string } {
  return { href: osmUrl(osm), title: `${osm.type}/${osm.id} on openstreetmap.org` };
}

// The names of spiders in the index of edits-by-key.zip.
type IndexNames = Readonly<Record<string, { name?: string }>>;

// A source, or a place that led to no edit.
type Named = { spider: string; spiderName?: SpiderName | undefined };

// A spider's name in the interface language, if it has one.
export function spiderDisplayName(spiderName: SpiderName | undefined): string | undefined {
  return (typeof spiderName === 'object' ? pickLanguage(spiderName) : spiderName) || undefined;
}

// What to call a spider: its name in the interface language, such as
// "Stadt Zürich", or else its ID. Releases from before
// brawer/osmdiffs#1336 have names only in the index of edits-by-key.zip,
// if that is loaded for something else; it is about 300 KB, so opening a
// place doesn't load it.
export function spiderLabel(
  { spider, spiderName }: Named,
  names?: IndexNames | undefined,
): string {
  return spiderDisplayName(spiderName) || names?.[spider]?.name || spider;
}

// What to call the AllThePlaces side of a place: its brand there, such
// as "Lidl". A place without one goes by its spiders, such as
// "OpenTransportData.swiss" or "hyundai_kr · toyota_kr".
export function sourceName(
  brand: string | undefined,
  sources: readonly Named[],
  names: IndexNames | undefined,
): string | undefined {
  if (brand) return brand;
  const unique = [...new Set(sources.map((s) => spiderLabel(s, names)))];
  return unique.length > 0 ? unique.join(' · ') : undefined;
}
