// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The full record of a selected edit (osmdiffs-app#52), from its block of
// details.zip.

import { useEffect, useState } from 'react';
import type { DetailsLookup } from '../../lib/data/details.ts';
import type { EditRecord } from '../../lib/data/editsTiles.ts';
import type { Selection } from '../../lib/route.ts';

export type EditDetailState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; record: EditRecord }
  // No edit with this id near its position, as for a link from an
  // older week.
  | { status: 'unavailable' }
  | { status: 'error' };

type EditSelection = Selection & { kind: 'edit' };

// Records already looked up, per release and edit id, so that going back
// to an earlier edit doesn't fetch again; a click hands its record over
// before the panel asks.
const cache = new WeakMap<DetailsLookup, Map<string, EditRecord>>();

export function rememberEdit(details: DetailsLookup, record: EditRecord): void {
  let byId = cache.get(details);
  if (!byId) cache.set(details, (byId = new Map()));
  byId.set(record.id, record);
  if (byId.size > 200) byId.delete(byId.keys().next().value!);
}

function remembered(details: DetailsLookup, id: string): EditRecord | undefined {
  return cache.get(details)?.get(id);
}

export function useEditDetail(details: DetailsLookup | null, selection: Selection | undefined): EditDetailState {
  const edit: EditSelection | undefined = selection?.kind === 'edit' ? selection : undefined;
  const id = edit?.id ?? '';
  const [result, setResult] = useState<{ details: DetailsLookup; id: string; state: EditDetailState } | null>(null);
  const lat = edit?.lat;
  const lng = edit?.lng;

  useEffect(() => {
    if (!details || !id || lat === undefined || lng === undefined) return;
    let stale = false;
    const show = (record: EditRecord | undefined) => {
      if (record) rememberEdit(details, record);
      setResult({ details, id, state: record ? { status: 'ready', record } : { status: 'unavailable' } });
    };
    const known = remembered(details, id);
    (known ? Promise.resolve(known) : details.lookup([lng, lat], { id })).then(
      (record) => {
        if (stale) return;
        if (!known) show(record);
        // The panel doesn't wait for the marker where AllThePlaces put it.
        if (!record) return;
        details.addLink(record).then(
          (linked) => {
            if (linked && !stale) show(linked);
          },
          (err: unknown) => console.error('Failed to look up where AllThePlaces put the place:', err),
        );
      },
      (err: unknown) => {
        console.error('Failed to look up the edit:', err);
        if (!stale) setResult({ details, id, state: { status: 'error' } });
      },
    );
    return () => {
      stale = true;
    };
  }, [details, id, lat, lng]);

  if (!details || !id) return { status: 'idle' };
  const known = remembered(details, id);
  if (known) return { status: 'ready', record: known };
  if (result && result.details === details && result.id === id) return result.state;
  return { status: 'loading' };
}
