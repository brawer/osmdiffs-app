// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The shape of the OpenStreetMap object that the selected item of the
// edits map is about, for its outline (osmdiffs-app#60): from details.zip,
// or else the live one.

import { useEffect, useState } from 'react';
import type { OsmRef, PlaceDetail } from '../../lib/data/editsTiles.ts';
import { lookupShape, type OsmShape } from '../../lib/data/osmShape.ts';
import type { OsmType } from '../../lib/route.ts';

// What to outline for a selected edit or context place: the element it
// is about (a modify, a matched place), or else the place a create, or
// a place missing from OpenStreetMap, lies inside.
export function outlineTarget(
  record: { osm?: OsmRef | undefined; host?: OsmRef | undefined } | undefined,
): { ref: OsmRef; host: boolean } | undefined {
  if (record?.osm) return { ref: record.osm, host: false };
  if (record?.host) return { ref: record.host, host: true };
  return undefined;
}

// `detail` is what details.zip has of the place, if it comes from there:
// all but the largest shapes. A node has none, and needs no outline.
export function useOsmShape(ref: OsmRef | undefined, detail?: PlaceDetail): OsmShape | undefined {
  const recorded = ref ? detail?.shape : undefined;
  const wanted = ref && !recorded && !(detail && ref.type === 'node');
  const key = wanted ? `${ref.type}/${ref.id}` : '';
  const [result, setResult] = useState<{ key: string; shape: OsmShape | undefined } | null>(null);

  useEffect(() => {
    if (!key) return;
    const [type, id] = key.split('/') as [OsmType, string];
    let stale = false;
    lookupShape(type, Number(id)).then(
      (shape) => {
        if (!stale) setResult({ key, shape });
      },
      (err: unknown) => {
        console.error('Failed to fetch the shape from the OpenStreetMap API:', err);
        if (!stale) setResult({ key, shape: undefined });
      },
    );
    return () => {
      stale = true;
    };
  }, [key]);

  if (recorded) return recorded;
  return result && result.key === key ? result.shape : undefined;
}
