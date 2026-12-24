// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The OpenStreetMap side of the detail panel (osmdiffs-app#45): the
// element as it was when the pipeline ran, from details.zip, until
// something asks for a check, and then as it is now, from the
// OpenStreetMap API (osmdiffs-app#157).

import { useEffect, useState } from 'react';
import { lookupElement, type OsmLookup } from '../../lib/data/osmApi.ts';
import type { OsmType } from '../../lib/route.ts';

// The element as details.zip has it, which the panel shows until someone
// goes on to edit the place.
export interface RecordedElement {
  status: 'recorded';
  version: number;
  tags: Record<string, string>;
  // Whether the check failed.
  unchecked?: boolean;
}

// What the panel shows of the element; idle if there is none, as for a
// new place.
export type OsmElementState = { status: 'idle' } | RecordedElement | OsmLookup;

// The element as it is now, while and after asking the OpenStreetMap API.
export type LiveElementState = { status: 'idle' } | { status: 'loading' } | OsmLookup | { status: 'error' };

// The element's tags, as it is now or else as recorded.
export function knownTags(osm: OsmElementState): Record<string, string> | undefined {
  return osm.status === 'found' || osm.status === 'recorded' ? osm.tags : undefined;
}

// What to show of an element that details.zip has: the live one once it
// was checked, and until then, or if the check failed, the recorded one.
export function sinceRecorded(recorded: RecordedElement, live: LiveElementState): OsmElementState {
  if (live.status === 'found' || live.status === 'deleted') return live;
  return live.status === 'error' ? { ...recorded, unchecked: true } : recorded;
}

// Any OpenStreetMap object as it is now, such as the one an edit is for.
export function useOsmObject(ref: { type: OsmType; id: number } | undefined): LiveElementState {
  const key = ref ? `${ref.type}/${ref.id}` : '';
  const [result, setResult] = useState<{ key: string; state: LiveElementState } | null>(null);

  useEffect(() => {
    if (!key) return;
    const [type, id] = key.split('/') as [OsmType, string];
    let stale = false;
    lookupElement(type, Number(id)).then(
      (state) => {
        if (!stale) setResult({ key, state });
      },
      (err: unknown) => {
        console.error('Failed to fetch from the OpenStreetMap API:', err);
        if (!stale) setResult({ key, state: { status: 'error' } });
      },
    );
    return () => {
      stale = true;
    };
  }, [key]);

  if (!key) return { status: 'idle' };
  if (result && result.key === key) return result.state;
  return { status: 'loading' };
}
