// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// All AllThePlaces tags of the place an edit is about, for the edit
// panel's tag sheet: the row of its first source that is the same place
// (not one `located_in` it, such as an ATM in a shop), looked up by its
// `fid` in conflated.pmtiles (brawer/osmdiffs#1138). Files from before
// that have no `fid`, and the sheet then makes do with the edit's own
// changes. An edit from details.zip has them already.

import { useEffect, useState } from 'react';
import type { ConflatedRecord, ConflatedTiles } from '../../lib/data/conflatedTiles.ts';
import type { EditRecord, EditSource } from '../../lib/data/editsTiles.ts';

export type EditAtpState =
  // No source with a `fid` that is the same place.
  | { status: 'none' }
  | { status: 'loading'; source: EditSource }
  // `row` is undefined if the lookup failed or found nothing.
  | { status: 'done'; source: EditSource; row?: ConflatedRecord | undefined };

// The edit's first source that is the place itself.
export function samePlaceSource(record: EditRecord): EditSource | undefined {
  return record.sources.find((s) => s.relation !== 'located_in');
}

export function useEditAtp(conflated: ConflatedTiles | null, record: EditRecord | undefined): EditAtpState {
  const source = record && !record.detail && record.action !== 'create' ? samePlaceSource(record) : undefined;
  const fid = source?.fid;
  const near = record?.atpPosition ?? record?.position;
  const key = conflated && fid !== undefined && near ? `${fid}@${near.join(',')}` : '';
  const [result, setResult] = useState<{ key: string; row: ConflatedRecord | undefined } | null>(null);

  useEffect(() => {
    if (!conflated || fid === undefined || !near || !key) return;
    let stale = false;
    conflated
      .lookupFid(fid, near)
      .catch((err: unknown) => {
        console.error('Failed to look up the AllThePlaces tags:', err);
        return undefined;
      })
      .then((row) => {
        if (!stale) setResult({ key, row });
      });
    return () => {
      stale = true;
    };
    // `near` is part of `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conflated, fid, key]);

  if (!source || !key) return { status: 'none' };
  if (result?.key === key) return { status: 'done', source, row: result.row };
  return { status: 'loading', source };
}
