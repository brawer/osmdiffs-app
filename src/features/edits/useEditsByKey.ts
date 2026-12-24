// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Loads edits-by-key.zip (osmdiffs-app#54): its index once per release,
// when the search field or a filtered map first needs it, and one key's
// data at a time, keeping the last few. A key stored as PMTiles
// (osmdiffs-app#74) is not read in full: its archive is opened and added
// to the map's `pmtiles://` protocol, which reads the tiles in view.

import { useEffect, useState } from 'react';
import {
  openKeyTiles,
  readIndex,
  readKey,
  searchPlaces,
  tilesBbox,
  type KeyData,
  type KeyEntry,
  type KeyIndex,
  type KeyKind,
} from '../../lib/data/editsByKey.ts';
import type { FeatureSearch } from '../../lib/data/details.ts';
import { addArchive } from '../../map/pmtiles.ts';

// Idle until asked for, or when this release has no edits-by-key.zip.
export type KeyIndexState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; index: KeyIndex }
  | { status: 'error' };

export type KeyEditsState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; data: KeyData }
  // The key has no edits this week.
  | { status: 'missing' }
  | { status: 'error' };

const indexes = new Map<string, Promise<KeyIndex>>();

export function loadKeyIndex(url: string): Promise<KeyIndex> {
  let promise = indexes.get(url);
  if (!promise) {
    promise = readIndex(url);
    promise.catch(() => indexes.delete(url));
    indexes.set(url, promise);
  }
  return promise;
}

const collections = new Map<string, Promise<KeyData>>();

async function readKeyData(url: string, entry: KeyEntry): Promise<KeyData> {
  if (entry.format === 'geojson') return { format: 'geojson', collection: await readKey(url, entry) };
  const archive = openKeyTiles(url, entry);
  // Reads the header, which also checks that the archive is there.
  const bbox = await tilesBbox(archive);
  addArchive(archive);
  return { format: 'pmtiles', archive, sourceUrl: `pmtiles://${archive.source.getKey()}`, bbox };
}

function loadKey(url: string, index: KeyIndex, kind: KeyKind, key: string): Promise<KeyData> | undefined {
  const entry = index[kind][key];
  if (!entry) return undefined;
  // Keys with the same data share it.
  const id = `${url}#${entry.offset}`;
  let promise = collections.get(id);
  if (!promise) {
    promise = readKeyData(url, entry);
    promise.catch(() => collections.delete(id));
    collections.set(id, promise);
    // The largest keys have tens of thousands of edits.
    if (collections.size > 8) collections.delete(collections.keys().next().value!);
  }
  return promise;
}

// The places of a spider that led to no edit, for a lookup; undefined for
// a spider that isn't in this release.
export async function spiderPlaces(url: string, spider: string): Promise<FeatureSearch | undefined> {
  const data = await loadKey(url, await loadKeyIndex(url), 'spider', spider);
  return data && searchPlaces(data);
}

// `wanted` is false until something needs the index, so the plain map
// doesn't download it.
export function useKeyIndex(url: string | undefined, wanted: boolean): KeyIndexState {
  const [loaded, setLoaded] = useState<{ url: string; state: KeyIndexState } | null>(null);
  useEffect(() => {
    if (!url || !wanted) return;
    let live = true;
    loadKeyIndex(url).then(
      (index) => live && setLoaded({ url, state: { status: 'ready', index } }),
      (err: unknown) => {
        console.error('Failed to load the index of edits by key:', err);
        if (live) setLoaded({ url, state: { status: 'error' } });
      },
    );
    return () => {
      live = false;
    };
  }, [url, wanted]);
  if (!url || !wanted) return { status: 'idle' };
  return loaded?.url === url ? loaded.state : { status: 'loading' };
}

export function useKeyEdits(
  url: string | undefined,
  index: KeyIndexState,
  kind: KeyKind | undefined,
  key: string | undefined,
): KeyEditsState {
  const id = url && kind && key ? `${url}#${kind}/${key}` : '';
  const [loaded, setLoaded] = useState<{ id: string; state: KeyEditsState } | null>(null);
  const ready = index.status === 'ready' ? index.index : undefined;
  useEffect(() => {
    if (!url || !kind || !key || !ready) return;
    const promise = loadKey(url, ready, kind, key);
    if (!promise) return;
    let live = true;
    promise.then(
      (data) => live && setLoaded({ id, state: { status: 'ready', data } }),
      (err: unknown) => {
        console.error(`Failed to load the edits of ${key}:`, err);
        if (live) setLoaded({ id, state: { status: 'error' } });
      },
    );
    return () => {
      live = false;
    };
  }, [url, ready, kind, key, id]);
  if (!id) return { status: 'idle' };
  if (index.status === 'error') return { status: 'error' };
  if (!ready) return { status: 'loading' };
  if (!ready[kind!][key!]) return { status: 'missing' };
  return loaded?.id === id ? loaded.state : { status: 'loading' };
}
