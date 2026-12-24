// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Positions copied from Google Maps place URLs (brawer/osmdiffs#973): the
// `@lat,lon` of such a URL is the map's camera center, about 0.0022° of
// longitude west of the place. For a selected place that matched
// nothing, the panel warns that the place may lie east of its dot; for
// one matched at the corrected position, it links to AllThePlaces's own
// pin, which lies west of the dot.

import type { Position } from 'geojson';
import type { ContextRecord } from '../../lib/data/editsTiles.ts';
import type { CameraStats } from '../../lib/data/spiderStats.ts';
import { hasGoogleCameraCoords } from '../../lib/flags.ts';

export interface CameraCorrection {
  // `moved`: the pipeline matched the place at the corrected position,
  // where the map draws it. `guessed`: a place of a flagged spider that
  // matched nothing, drawn where AllThePlaces put it; it may be east by
  // the spider's median offset, or it may be right where it is.
  kind: 'moved' | 'guessed';
  // Where AllThePlaces put the place, as [lng, lat].
  published: Position;
  // Where the place is, or likely is.
  corrected: Position;
  // How far east, in degrees of longitude.
  shiftDeg: number;
}

// Where AllThePlaces put a place that the pipeline moved `shiftDeg`
// degrees of longitude east, to `corrected`.
export function publishedPosition(corrected: Position, shiftDeg: number): Position {
  return [corrected[0]! - shiftDeg, corrected[1]!];
}

// `stats` is the spider's row of spider-stats.parquet, if loaded, as on
// a map filtered to a spider or brand: there, the point of an unmatched
// place comes from edits-by-key.zip, which lacks the likely shift that
// the points of edits.pmtiles have.
export function cameraCorrection(
  record: ContextRecord | undefined,
  stats: CameraStats | undefined,
): CameraCorrection | undefined {
  if (!record) return undefined;
  const { positionShiftDeg, likelyShiftDeg } = record.detail;
  const at = record.atpPosition ?? record.position;
  const [lng, lat] = at as [number, number];
  if (positionShiftDeg !== undefined) {
    const shiftDeg = positionShiftDeg;
    return { kind: 'moved', published: publishedPosition(at, shiftDeg), corrected: [lng, lat], shiftDeg };
  }
  if (likelyShiftDeg !== undefined) {
    const shiftDeg = likelyShiftDeg;
    return { kind: 'guessed', published: [lng, lat], corrected: [lng + shiftDeg, lat], shiftDeg };
  }
  const offset = stats?.googleCameraCoordsOffsetDeg ?? null;
  if (record.relation === 'missing_in_osm' && stats && offset !== null && hasGoogleCameraCoords(stats)) {
    // The offset is ATP minus OSM, so the place lies the other way.
    const shiftDeg = -offset;
    return { kind: 'guessed', published: [lng, lat], corrected: [lng + shiftDeg, lat], shiftDeg };
  }
  return undefined;
}
