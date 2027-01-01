// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Loads metrics-history.zip for the dashboard and the trend charts: each
// part once, when something first needs it.

import { useEffect, useMemo, useState } from 'react';
import {
  readDirectory,
  readMetricsIndex,
  readPlace,
  readSlices,
  type Directory,
  type DirectoryKind,
  type MetricsIndex,
  type PlaceDetail,
  type Slice,
} from '../../lib/data/metricsHistory.ts';

export type Loaded<T> = { status: 'idle' } | { status: 'loading' } | { status: 'error' } | { status: 'ready'; value: T };

interface Source<T> {
  id: string;
  load: () => Promise<T>;
}

const promises = new Map<string, Promise<unknown>>();

// Keeps the promise of each source, unless it fails.
function once<T>({ id, load }: Source<T>): Promise<T> {
  let promise = promises.get(id) as Promise<T> | undefined;
  if (!promise) {
    promise = load();
    promise.catch(() => promises.delete(id));
    promises.set(id, promise);
  }
  return promise;
}

const indexSource = (url: string): Source<MetricsIndex> => ({ id: url, load: () => readMetricsIndex(url) });

const directorySource = (index: MetricsIndex, kind: DirectoryKind): Source<Directory> => ({
  id: `${index.url}#${kind}`,
  load: () => readDirectory(index, kind),
});

const placeSource = (index: MetricsIndex, code: string): Source<PlaceDetail | undefined> => ({
  id: `${index.url}#place/${code}`,
  load: () => readPlace(index, code),
});

const sliceSource = (index: MetricsIndex, kind: DirectoryKind, key: string): Source<Slice[] | undefined> => ({
  id: `${index.url}#${kind}/${key}`,
  load: async () => {
    const entry = (await once(directorySource(index, kind))).get(key);
    return entry && readSlices(index, kind, entry);
  },
});

function useLoaded<T>(source: Source<T> | undefined): Loaded<T> {
  const [loaded, setLoaded] = useState<{ id: string; state: Loaded<T> } | null>(null);
  useEffect(() => {
    if (!source) return;
    let live = true;
    once(source).then(
      (value) => live && setLoaded({ id: source.id, state: { status: 'ready', value } }),
      (err: unknown) => {
        console.error(`Failed to load ${source.id}:`, err);
        if (live) setLoaded({ id: source.id, state: { status: 'error' } });
      },
    );
    return () => {
      live = false;
    };
  }, [source]);
  if (!source) return { status: 'idle' };
  return loaded?.id === source.id ? loaded.state : { status: 'loading' };
}

export function useMetricsIndex(url: string | undefined): Loaded<MetricsIndex> {
  return useLoaded(useMemo(() => (url === undefined ? undefined : indexSource(url)), [url]));
}

export function useDirectory(index: MetricsIndex | undefined, kind: DirectoryKind | undefined): Loaded<Directory> {
  return useLoaded(useMemo(() => (index && kind ? directorySource(index, kind) : undefined), [index, kind]));
}

export function usePlace(index: MetricsIndex | undefined, code: string | undefined): Loaded<PlaceDetail | undefined> {
  return useLoaded(useMemo(() => (index && code !== undefined ? placeSource(index, code) : undefined), [index, code]));
}

// The value is undefined if the history has no such key.
export function useSlices(
  index: MetricsIndex | undefined,
  kind: DirectoryKind | undefined,
  key: string | undefined,
): Loaded<Slice[] | undefined> {
  return useLoaded(
    useMemo(
      () => (index && kind && key !== undefined ? sliceSource(index, kind, key) : undefined),
      [index, kind, key],
    ),
  );
}
