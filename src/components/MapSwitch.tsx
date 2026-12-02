// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The switch between the two maps, at the top of the legend: the
// suggested edits, or the matches between AllThePlaces and OpenStreetMap.
// Each side is a link, so it can be opened in a new tab; switching keeps
// the camera.

import type { MapKind } from '../lib/route.ts';
import { switchMap } from '../lib/route.ts';
import Link from './Link.tsx';

const SIDES: { map: MapKind; label: string }[] = [
  { map: 'edits', label: 'Suggested edits' },
  { map: 'matches', label: 'Matches' },
];

export default function MapSwitch({ current }: { current: MapKind }) {
  return (
    <nav className="map-switch" aria-label="Map">
      {SIDES.map(({ map, label }) => (
        <Link
          key={map}
          to={(route) => switchMap(route, map)}
          className={`map-switch__side ${map === current ? 'map-switch__side--current' : ''}`}
          ariaCurrent={map === current}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
