// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Links from the detail panels to a place on OpenStreetMap and on the
// AllThePlaces map.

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

// What to call the AllThePlaces side of a place: its brand there, such
// as "Lidl". A place without one goes by its spiders, such as
// "hyundai_kr · toyota_kr": by the names that details.zip gives them
// (brawer/osmdiffs#1336), else by those of the index of edits-by-key.zip
// if it is loaded, else by their IDs. The index is about 300 KB, so
// opening a place doesn't load it.
export function sourceName(
  brand: string | undefined,
  spiders: readonly { spider: string; spiderName?: string | undefined }[],
  names: Readonly<Record<string, { name?: string }>> | undefined,
): string | undefined {
  if (brand) return brand;
  const unique = [...new Set(spiders.map((s) => s.spiderName ?? names?.[s.spider]?.name ?? s.spider))];
  return unique.length > 0 ? unique.join(' · ') : undefined;
}
