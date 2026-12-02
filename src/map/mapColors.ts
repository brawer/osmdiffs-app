// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The colours MapLibre paints with. Paint properties can't read CSS
// variables, so these are read from theme.css (light or dark, whichever
// applies now) and the map is restyled when the system switches.

import { cssVar } from '../lib/theme.ts';
import type { KnownRelation } from '../lib/data/conflatedTiles.ts';
import { CLASS_KEYS, type ClassKey } from '../lib/data/editsTiles.ts';
import { BASEMAP_FALLBACK, currentBasemapColors, type BasemapColors } from './basemapStyle.ts';

export interface MapColors {
  basemap: BasemapColors;
  relation: Record<KnownRelation | 'other', string>;
  // The edits map's dots, by edits.pmtiles' `class`.
  editClass: Record<ClassKey, string>;
  // The centre of a create's ring, the halo around the edits' dots, and
  // an icon on a filled dot: white, or the land in the dark.
  editPaper: string;
  // The connector between an AllThePlaces point and its OSM shape.
  link: string;
  // Thin ring around dots, so overlapping ones stay apart.
  halo: string;
  // While something is selected, everything else is drawn in these:
  // the same colours, mostly faded into the land, so the selected place
  // stands out but the map still reads.
  dimmed: {
    relation: Record<KnownRelation | 'other', string>;
    editClass: Record<ClassKey, string>;
    link: string;
  };
}

// How much of its own colour a dimmed feature keeps; the rest is land.
const DIMMED_STRENGTH = 0.3;

function hexToRgb(hex: string): [number, number, number] | undefined {
  const m = hex.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return undefined;
  const h = m[1]!.length === 3 ? [...m[1]!].map((c) => c + c).join('') : m[1]!;
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

// `color` blended into `background`, keeping `strength` of `color`.
// Mixing, rather than lowering the opacity, keeps overlapping dots from
// adding up to dark clumps.
export function fade(color: string, background: string, strength = DIMMED_STRENGTH): string {
  const a = hexToRgb(color);
  const b = hexToRgb(background);
  if (!a || !b) return color;
  const mixed = a.map((v, i) => Math.round(v * strength + b[i]! * (1 - strength)));
  return '#' + mixed.map((v) => v.toString(16).padStart(2, '0')).join('');
}

function fadeAll<K extends string>(colors: Record<K, string>, land: string): Record<K, string> {
  return Object.fromEntries(Object.entries<string>(colors).map(([k, v]) => [k, fade(v, land)])) as Record<K, string>;
}

function withDimmed(colors: Omit<MapColors, 'dimmed'>): MapColors {
  const land = colors.basemap.land;
  return {
    ...colors,
    dimmed: {
      relation: fadeAll(colors.relation, land),
      editClass: fadeAll(colors.editClass, land),
      link: fade(colors.link, land),
    },
  };
}

// Light-theme fallbacks of the edits' class colours, for tests.
const CLASS_FALLBACK: Record<ClassKey, string> = {
  food: '#e8710a',
  shopping: '#1a73e8',
  lodging: '#d01884',
  health: '#d93025',
  leisure: '#12a4af',
  services: '#7b61c9',
  infrastructure: '#78868f',
  tree: '#188038',
  other: '#9aa0a6',
};

function editClassColors(get: (name: `--${string}`, fallback: string) => string): Record<ClassKey, string> {
  return Object.fromEntries(CLASS_KEYS.map((k) => [k, get(`--class-${k}`, CLASS_FALLBACK[k])])) as Record<
    ClassKey,
    string
  >;
}

// Light-theme fallbacks, for when theme.css hasn't been applied (tests).
const FALLBACK = {
  same: '#3d6f96',
  missing: '#8c3f5c',
  locatedIn: '#e2823f',
  deletion: '#c1523a',
  other: '#6a6454',
};

export function currentMapColors(): MapColors {
  const get = (name: `--${string}`, fallback: string) => cssVar(name) || fallback;
  const basemap = currentBasemapColors();
  return withDimmed({
    basemap,
    relation: {
      same: get('--rel-same', FALLBACK.same),
      missing_in_osm: get('--rel-missing', FALLBACK.missing),
      located_in: get('--rel-located-in', FALLBACK.locatedIn),
      deletion_candidate: get('--rel-deletion', FALLBACK.deletion),
      other: get('--rel-other', FALLBACK.other),
    },
    editClass: editClassColors(get),
    editPaper: get('--edit-paper', '#ffffff'),
    link: get('--ink-faint', FALLBACK.other),
    halo: basemap.land,
  });
}

export function fallbackMapColors(): MapColors {
  return withDimmed({
    basemap: BASEMAP_FALLBACK,
    relation: {
      same: FALLBACK.same,
      missing_in_osm: FALLBACK.missing,
      located_in: FALLBACK.locatedIn,
      deletion_candidate: FALLBACK.deletion,
      other: FALLBACK.other,
    },
    editClass: editClassColors((_name, fallback) => fallback),
    editPaper: '#ffffff',
    link: FALLBACK.other,
    halo: BASEMAP_FALLBACK.land,
  });
}
