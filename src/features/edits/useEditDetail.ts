// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The full record of a selected edit, from the detail tiles of
// edits.pmtiles around its position (osmdiffs-app#52).

import { useEffect, useState } from 'react';
import type { EditRecord, EditsTiles } from '../../lib/data/editsTiles.ts';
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

// Records already looked up, per archive and edit id, so that going back
// to an earlier edit doesn't fetch again; a click hands its record over
// before the panel asks.
const cache = new WeakMap<EditsTiles, Map<string, EditRecord>>();

export function rememberEdit(tiles: EditsTiles, record: EditRecord): void {
  let byId = cache.get(tiles);
  if (!byId) cache.set(tiles, (byId = new Map()));
  byId.set(record.id, record);
  if (byId.size > 200) byId.delete(byId.keys().next().value!);
}

function remembered(tiles: EditsTiles, id: string): EditRecord | undefined {
  return cache.get(tiles)?.get(id);
}

export function useEditDetail(tiles: EditsTiles | null, selection: Selection | undefined): EditDetailState {
  const edit: EditSelection | undefined = selection?.kind === 'edit' ? selection : undefined;
  const id = edit?.id ?? '';
  const [result, setResult] = useState<{ tiles: EditsTiles; id: string; state: EditDetailState } | null>(null);
  const lat = edit?.lat;
  const lng = edit?.lng;

  useEffect(() => {
    if (!tiles || !id || lat === undefined || lng === undefined || remembered(tiles, id)) return;
    let stale = false;
    tiles.lookup([lng, lat], { id }).then(
      (record) => {
        if (stale) return;
        if (record) rememberEdit(tiles, record);
        setResult({ tiles, id, state: record ? { status: 'ready', record } : { status: 'unavailable' } });
      },
      (err: unknown) => {
        console.error('Failed to look up the edit:', err);
        if (!stale) setResult({ tiles, id, state: { status: 'error' } });
      },
    );
    return () => {
      stale = true;
    };
  }, [tiles, id, lat, lng]);

  if (!tiles || !id) return { status: 'idle' };
  const known = remembered(tiles, id);
  if (known) return { status: 'ready', record: known };
  if (result && result.tiles === tiles && result.id === id) return result.state;
  return { status: 'loading' };
}
