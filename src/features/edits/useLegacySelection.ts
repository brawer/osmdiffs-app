// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// An old link of the matches map that selected an OpenStreetMap element,
// `?sel=node/…`, `?sel=way/…` or `?sel=relation/…` (osmdiffs-app#61):
// it now selects the element's edit, or else, in releases from
// before osmdiffs#1341, its matched place from AllThePlaces that led to no
// edit. The element is looked for around the link's camera, where the
// matches map was showing it, and if it isn't there, around where it is on
// OpenStreetMap now.

import type { Position } from 'geojson';
import { useEffect, useRef, useState } from 'react';
import type { DetailsLookup } from '../../lib/data/details.ts';
import type { OsmMatch } from '../../lib/data/editsTiles.ts';
import { lookupShape } from '../../lib/data/osmShape.ts';
import type { Camera, OsmType, Selection } from '../../lib/route.ts';

export type LegacySelectionState =
  | { status: 'idle' }
  | { status: 'loading' }
  // Nothing on this week's map.
  | { status: 'unavailable'; type: OsmType; id: number }
  | { status: 'error'; type: OsmType; id: number };

// A point of an element's live shape, good enough to search around.
async function livePosition(type: OsmType, id: number): Promise<Position | undefined> {
  const shape = await lookupShape(type, id);
  for (const feature of shape?.features ?? []) {
    const g = feature.geometry;
    const at =
      g.type === 'Point'
        ? g.coordinates
        : g.type === 'LineString'
          ? g.coordinates[Math.floor(g.coordinates.length / 2)]
          : g.type === 'Polygon'
            ? g.coordinates[0]?.[0]
            : g.type === 'MultiPolygon'
              ? g.coordinates[0]?.[0]?.[0]
              : undefined;
    if (at) return at;
  }
  return undefined;
}

// Finds what an OpenStreetMap selection stands for, and hands it to
// `onFound`, which replaces the selection.
export function useLegacySelection(
  details: DetailsLookup | null,
  selection: Selection | undefined,
  camera: Camera | undefined,
  onFound: (match: OsmMatch) => void,
): LegacySelectionState {
  const osm = selection?.kind === 'osm' ? selection : undefined;
  const key = osm ? `${osm.type}/${osm.id}` : '';
  const [result, setResult] = useState<{ key: string; state: LegacySelectionState } | null>(null);
  // Only where the link opened: panning later doesn't search again.
  const [start] = useState(camera);
  const onFoundRef = useRef(onFound);
  useEffect(() => {
    onFoundRef.current = onFound;
  }, [onFound]);

  useEffect(() => {
    if (!details || !key) return;
    const [type, idText] = key.split('/') as [OsmType, string];
    const id = Number(idText);
    let stale = false;
    (async () => {
      let match = start ? await details.lookupOsm([start.lng, start.lat], { type, id }) : undefined;
      if (!match) {
        const at = await livePosition(type, id).catch(() => undefined);
        if (at) match = await details.lookupOsm(at, { type, id });
      }
      if (stale) return;
      if (match) onFoundRef.current(match);
      else setResult({ key, state: { status: 'unavailable', type, id } });
    })().catch((err: unknown) => {
      console.error('Failed to look up the OpenStreetMap element:', err);
      if (!stale) setResult({ key, state: { status: 'error', type, id } });
    });
    return () => {
      stale = true;
    };
  }, [details, key, start]);

  if (!key) return { status: 'idle' };
  if (result && result.key === key) return result.state;
  return { status: 'loading' };
}
