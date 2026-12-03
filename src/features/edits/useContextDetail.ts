// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// A selected place from AllThePlaces that led to no edit (osmdiffs-app#52):
// its point in the `context` layer of edits.pmtiles, then, by its fid, its
// row in conflated.pmtiles, which has every AllThePlaces tag and where
// AllThePlaces put it.

import { useEffect, useState } from 'react';
import type { ConflatedRecord, ConflatedTiles } from '../../lib/data/conflatedTiles.ts';
import type { ContextRecord, EditsTiles } from '../../lib/data/editsTiles.ts';
import { selectionToString, type Selection } from '../../lib/route.ts';

export type ContextDetailState =
  | { status: 'idle' }
  | { status: 'loading' }
  // `row` is undefined while it loads, or if it can't be found.
  | { status: 'ready'; record: ContextRecord; row?: ConflatedRecord | undefined; rowStatus: 'loading' | 'done' }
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

export function useContextDetail(
  tiles: EditsTiles | null,
  conflated: ConflatedTiles | null,
  selection: Selection | undefined,
): ContextDetailState {
  const atp = selection?.kind === 'atp' ? selection : undefined;
  const key = atp ? selectionToString(atp) : '';
  const [result, setResult] = useState<{ key: string; state: ContextDetailState } | null>(null);

  useEffect(() => {
    if (!tiles || !key) return;
    const [, spider, lat, lng] = key.split('/') as [string, string, string, string];
    let stale = false;
    const done = (state: ContextDetailState) => {
      if (!stale) setResult({ key, state });
    };
    (async () => {
      const record = await tiles.lookupContext([Number(lng), Number(lat)], { spider, fid: fids.get(key) });
      if (!record) return done({ status: 'unavailable' });
      done({ status: 'ready', record, rowStatus: 'loading' });
      let row: ConflatedRecord | undefined;
      if (conflated && record.fid !== undefined) {
        row = await conflated.lookupFid(record.fid, record.position).catch((err: unknown) => {
          console.error('Failed to look up the AllThePlaces tags:', err);
          return undefined;
        });
      }
      done({ status: 'ready', record, row, rowStatus: 'done' });
    })().catch((err: unknown) => {
      console.error('Failed to look up the place:', err);
      done({ status: 'error' });
    });
    return () => {
      stale = true;
    };
  }, [tiles, conflated, key]);

  if (!tiles || !key) return { status: 'idle' };
  if (result && result.key === key) return result.state;
  return { status: 'loading' };
}
