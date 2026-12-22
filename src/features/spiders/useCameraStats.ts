// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Whether the positions of one spider look copied from Google Maps, for a
// selected place that is missing from OpenStreetMap. Reads only those
// columns of spider-stats.parquet, not the whole file.

import { useEffect, useState } from 'react';
import { getResource, type DataPackage } from '../../lib/data/datapackage.ts';
import type { CameraStats } from '../../lib/data/spiderStats.ts';

const loads = new Map<string, Promise<CameraStats | undefined>>();

function load(url: string, bytes: number | undefined, spider: string): Promise<CameraStats | undefined> {
  const key = `${url}#${spider}`;
  let promise = loads.get(key);
  if (!promise) {
    // The Parquet reader is loaded only when it is needed.
    promise = import('../../lib/data/spiderStats.ts').then(({ fetchCameraStats }) => fetchCameraStats(url, spider, bytes));
    promise.catch(() => loads.delete(key));
    loads.set(key, promise);
  }
  return promise;
}

// `spider` is undefined while nothing needs its stats.
export function useCameraStats(datapackage: DataPackage | null, spider: string | undefined): CameraStats | undefined {
  const resource = datapackage ? getResource(datapackage, 'spider-stats') : undefined;
  const url = resource?.url;
  const bytes = resource?.bytes;
  const key = url && spider ? `${url}#${spider}` : '';
  const [loaded, setLoaded] = useState<{ key: string; stats: CameraStats | undefined } | null>(null);

  useEffect(() => {
    if (!url || !spider) return;
    let live = true;
    load(url, bytes, spider).then(
      (stats) => live && setLoaded({ key, stats }),
      (err: unknown) => console.error('Failed to load the spider\'s stats:', err),
    );
    return () => {
      live = false;
    };
  }, [url, bytes, spider, key]);

  return key && loaded?.key === key ? loaded.stats : undefined;
}
