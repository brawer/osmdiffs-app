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

// What to call the AllThePlaces side of a place: the display names of
// its spiders, such as "Lidl" or "Hyundai · Toyota", from the index of
// edits-by-key.zip, or a spider's ID where the index has no name.
export function spiderNames(spiders: readonly string[], names: Readonly<Record<string, { name?: string }>> | undefined): string | undefined {
  const unique = [...new Set(spiders.map((s) => names?.[s]?.name ?? s))];
  return unique.length > 0 ? unique.join(' · ') : undefined;
}
