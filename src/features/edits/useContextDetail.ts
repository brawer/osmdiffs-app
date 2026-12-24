// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// A selected place from AllThePlaces that led to no edit (osmdiffs-app#52):
// its point in its spider's file in edits-by-key.zip (in older releases,
// in the `context` layer of edits.pmtiles), and its row in details.zip.
//
// An AllThePlaces selection is a spider and a position. An old link of
// the matches map has where AllThePlaces put the place, which led to an
// edit or to a context point (osmdiffs-app#61): the nearest of that
// spider's edits and context points is taken, and if it is an edit, it
// is handed to `onEdit`, which selects it instead.

import type { Position } from 'geojson';
import { useEffect, useRef, useState } from 'react';
import type { DetailsLookup } from '../../lib/data/details.ts';
import { distanceMeters, type ContextRecord, type EditRecord } from '../../lib/data/editsTiles.ts';
import { selectionToString, type Selection } from '../../lib/route.ts';

export type ContextDetailState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; record: ContextRecord }
  | { status: 'unavailable' }
  | { status: 'error' };

// The fid of a context point clicked on a spider's map, whose file in
// edits-by-key.zip has it (osmdiffs-app#74), by selection: the lookup
// then finds that very point, not just the nearest of its spider.
const fids = new Map<string, number>();

export function rememberContextFid(selection: Selection, fid: number): void {
  fids.set(selectionToString(selection), fid);
  if (fids.size > 200) fids.delete(fids.keys().next().value!);
}

// How far an edit is from where an AllThePlaces selection points: from
// its dot, or from where AllThePlaces put its place.
function editDistance(edit: EditRecord, near: Position): number {
  const at = distanceMeters(near, edit.position);
  return edit.atpPosition ? Math.min(at, distanceMeters(near, edit.atpPosition)) : at;
}

export function useContextDetail(
  details: DetailsLookup | null,
  selection: Selection | undefined,
  onEdit?: (edit: EditRecord) => void,
): ContextDetailState {
  const atp = selection?.kind === 'atp' ? selection : undefined;
  const key = atp ? selectionToString(atp) : '';
  const [result, setResult] = useState<{ key: string; state: ContextDetailState } | null>(null);
  const onEditRef = useRef(onEdit);
  useEffect(() => {
    onEditRef.current = onEdit;
  }, [onEdit]);

  useEffect(() => {
    if (!details || !key) return;
    const [, spider, lat, lng] = key.split('/') as [string, string, string, string];
    let stale = false;
    const done = (state: ContextDetailState) => {
      if (!stale) setResult({ key, state });
    };
    (async () => {
      const near: Position = [Number(lng), Number(lat)];
      const fid = fids.get(key);
      const record = await details.lookupContext(near, { spider, fid });
      if (stale) return;
      // A clicked context point is that very point, and no edit can be
      // clearly nearer than one right at the selection.
      const exact = record && (fid !== undefined || distanceMeters(near, record.position) <= 1);
      const edit = exact ? undefined : await details.lookup(near, { hint: { spider } });
      if (stale) return;
      // A clicked context point is right at the selection; an edit only
      // wins if it is clearly nearer.
      if (edit && (!record || editDistance(edit, near) + 1 < distanceMeters(near, record.position))) {
        onEditRef.current?.(edit);
        return;
      }
      if (!record) return done({ status: 'unavailable' });
      done({ status: 'ready', record });
      // The panel doesn't wait for the marker where AllThePlaces put it.
      const linked = await details.addLink(record).catch((err: unknown) => {
        console.error('Failed to look up where AllThePlaces put the place:', err);
        return undefined;
      });
      if (linked) done({ status: 'ready', record: linked });
    })().catch((err: unknown) => {
      console.error('Failed to look up the place:', err);
      done({ status: 'error' });
    });
    return () => {
      stale = true;
    };
  }, [details, key]);

  if (!details || !key) return { status: 'idle' };
  if (result && result.key === key) return result.state;
  return { status: 'loading' };
}
