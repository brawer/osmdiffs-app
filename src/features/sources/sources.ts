// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// What the Sources page says about each input, beyond what the BOM
// carries: a name people know and what the input is used for. An input
// this table doesn't know yet is still listed, under its BOM name and
// description, so a new pipeline input shows up without a change here.

import { ATP_REF, ATP_RUN_FINISHED, OSM_REF, type Bom, type BomComponent } from '../../lib/data/bom.ts';

interface Known {
  title: string;
  use: string;
  // A page about the source, for those without a link of their own.
  homepage?: { label: string; url: string };
}

const KNOWN: Record<string, Known> = {
  [OSM_REF]: {
    title: 'OpenStreetMap',
    use: 'The places already mapped, to compare against.',
    homepage: { label: 'Copyright', url: 'https://www.openstreetmap.org/copyright' },
  },
  [ATP_REF]: {
    title: 'AllThePlaces',
    use: 'Places collected from the websites of shops, restaurants, banks and others.',
    homepage: { label: 'Website', url: 'https://alltheplaces.xyz/' },
  },
  'nsi.json': {
    title: 'Name Suggestion Index',
    use: 'Names of brands, operators and networks, for matching.',
  },
  'qrank.csv.gz': { title: 'QRank', use: 'How much each Wikidata item is viewed, to rank places.' },
  'osmviews.tiff': { title: 'OSMViews', use: 'How often each area is viewed on openstreetmap.org.' },
  'country-boundaries': { title: 'Country boundaries', use: 'Which country a place is in.' },
  'id-presets.json': { title: 'iD presets', use: 'The icons of the suggested edits.' },
};

const ORDER = Object.keys(KNOWN);

// Package versions from package.json, put in at build time (vite.config.ts).
declare const __VERSIONS__: Record<string, string>;
const v = (name: string) => __VERSIONS__[name] ?? '';

export interface SourceLink {
  label: string;
  url: string;
}

export interface Source {
  key: string;
  title: string;
  // A date for data, a version for software.
  version: string;
  use?: string;
  license?: { name: string; url?: string };
  // The copyright notice if there is one, else who supplies it.
  credit?: string;
  links: SourceLink[];
}

const LINK_LABELS: Record<string, string> = {
  distribution: 'Download',
  bom: 'BOM',
  evidence: 'Licence note',
};

export function sourceOf(component: BomComponent): Source {
  const known = KNOWN[component.ref];
  const source: Source = {
    key: component.ref,
    title: known?.title ?? component.name,
    // An AllThePlaces run is dated by when it finished, as in the
    // release file names.
    version: component.properties?.[ATP_RUN_FINISHED] ?? component.version,
    links: [],
  };
  const use = known?.use ?? component.description;
  if (use) source.use = use;
  const license = component.licenses[0];
  if (license) source.license = license;
  const credit = component.copyright ?? component.supplier;
  if (credit) source.credit = credit;
  if (known?.homepage) source.links.push(known.homepage);
  for (const link of component.links) {
    const label = LINK_LABELS[link.type];
    if (label) source.links.push({ label, url: link.url });
  }
  return source;
}

// The build's inputs, the well-known ones first.
export function dataSources(bom: Bom): Source[] {
  const rank = (c: BomComponent) => {
    const i = ORDER.indexOf(c.ref);
    return i < 0 ? ORDER.length : i;
  };
  return [...bom.components].sort((a, b) => rank(a) - rank(b)).map(sourceOf);
}

const ODBL = { name: 'ODbL-1.0', url: 'https://opendatacommons.org/licenses/odbl/1-0/' };
const CC0 = { name: 'CC0-1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/' };
const BSD3 = { name: 'BSD-3-Clause', url: 'https://spdx.org/licenses/BSD-3-Clause.html' };
const MIT = { name: 'MIT', url: 'https://spdx.org/licenses/MIT.html' };
const APACHE2 = { name: 'Apache-2.0', url: 'https://spdx.org/licenses/Apache-2.0.html' };

// What this app itself is made of.
export const APP_SOURCES: Source[] = [
  {
    key: 'basemap',
    title: 'Background map',
    version: '',
    use: 'Tiles from OpenFreeMap, in the OpenMapTiles schema.',
    license: ODBL,
    credit: '© OpenMapTiles · © OpenStreetMap contributors',
    links: [
      { label: 'OpenFreeMap', url: 'https://openfreemap.org/' },
      { label: 'OpenMapTiles', url: 'https://www.openmaptiles.org/' },
    ],
  },
  {
    key: 'maplibre',
    title: 'MapLibre GL JS',
    version: v('maplibre-gl'),
    use: 'Draws the map.',
    license: BSD3,
    links: [{ label: 'Website', url: 'https://maplibre.org/' }],
  },
  {
    key: 'maki',
    title: 'Maki',
    version: v('@mapbox/maki'),
    use: 'Icons for places and edits.',
    license: CC0,
    credit: 'Mapbox',
    links: [{ label: 'Website', url: 'https://labs.mapbox.com/maki-icons/' }],
  },
  {
    key: 'temaki',
    title: 'Temaki',
    version: v('@rapideditor/temaki'),
    use: 'More icons, for what Maki doesn’t cover.',
    license: CC0,
    links: [{ label: 'Website', url: 'https://github.com/rapideditor/temaki' }],
  },
  {
    key: 'karla',
    title: 'Karla',
    version: '',
    use: 'Typeface.',
    license: { name: 'OFL-1.1', url: 'https://openfontlicense.org/' },
    credit: 'The Karla Project Authors',
    links: [{ label: 'Website', url: 'https://github.com/googlefonts/karla' }],
  },
];

// Libraries without anything to see, listed in one line.
export const APP_LIBRARIES: Source[] = [
  { key: 'react', title: 'React', version: v('react'), license: MIT, links: [{ label: '', url: 'https://react.dev/' }] },
  { key: 'pmtiles', title: 'PMTiles', version: v('pmtiles'), license: BSD3, links: [{ label: '', url: 'https://github.com/protomaps/PMTiles' }] },
  { key: 'hyparquet', title: 'hyparquet', version: v('hyparquet'), license: MIT, links: [{ label: '', url: 'https://github.com/hyparam/hyparquet' }] },
  { key: 'fzstd', title: 'fzstd', version: v('fzstd'), license: MIT, links: [{ label: '', url: 'https://github.com/101arrowz/fzstd' }] },
  {
    key: 'messageformat',
    title: 'messageformat',
    version: v('messageformat'),
    license: APACHE2,
    links: [{ label: '', url: 'https://github.com/messageformat/messageformat' }],
  },
  { key: 'pbf', title: 'pbf', version: v('pbf'), license: BSD3, links: [{ label: '', url: 'https://github.com/mapbox/pbf' }] },
  {
    key: 'vector-tile',
    title: 'vector-tile',
    version: v('@mapbox/vector-tile'),
    license: BSD3,
    links: [{ label: '', url: 'https://github.com/mapbox/vector-tile-js' }],
  },
];

export const APP_SELF: Source = {
  key: 'osmdiffs-app',
  title: 'osmdiffs-app',
  version: v('osmdiffs-app'),
  use: 'This web app.',
  license: MIT,
  links: [{ label: 'Source code', url: 'https://github.com/brawer/osmdiffs-app' }],
};
