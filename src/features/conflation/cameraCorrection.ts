// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Positions copied from Google Maps place URLs (brawer/osmdiffs#973): the
// `@lat,lon` of such a URL is the map's camera center, about 0.0022° of
// longitude west of the place. For a selected place that matched
// nothing, the panel warns that the place may lie east of its dot; for
// one matched at the corrected position, it links to AllThePlaces's own
// pin, which lies west of the dot.

import type { Position } from 'geojson';
import type { ConflatedRecord } from '../../lib/data/conflatedTiles.ts';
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

// `stats` is the spider's row of spider-stats.parquet, if loaded; only
// a guess for an unmatched place needs it, and only where the place's
// own point on the map doesn't say.
export function cameraCorrection(
  record: ConflatedRecord | undefined,
  stats: CameraStats | undefined,
): CameraCorrection | undefined {
  const at = record?.atpPosition;
  if (!record || !at) return undefined;
  const [lng, lat] = at as [number, number];
  if (record.positionShiftDeg !== undefined) {
    const shiftDeg = record.positionShiftDeg;
    return { kind: 'moved', published: publishedPosition(at, shiftDeg), corrected: [lng, lat], shiftDeg };
  }
  if (record.likelyShiftDeg !== undefined) {
    const shiftDeg = record.likelyShiftDeg;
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
