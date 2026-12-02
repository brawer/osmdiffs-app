// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Loads the build's CycloneDX BOM once per build. It is small (about
// 12 kB) and immutable, so the data line under the legend can load it on
// every visit.

import { useEffect, useState } from 'react';
import { fetchBom, type Bom } from '../../lib/data/bom.ts';
import { getResource, type DataPackage } from '../../lib/data/datapackage.ts';

export type BomState =
  // datapackage.json hasn't loaded yet.
  | { status: 'waiting' }
  // This build doesn't publish a BOM.
  | { status: 'unavailable' }
  | { status: 'loading' }
  | { status: 'ready'; bom: Bom; url: string }
  | { status: 'error'; message: string };

const loads = new Map<string, Promise<Bom>>();

function load(url: string): Promise<Bom> {
  let promise = loads.get(url);
  if (!promise) {
    promise = fetchBom(url);
    promise.catch(() => loads.delete(url));
    loads.set(url, promise);
  }
  return promise;
}

type Loaded = { url: string } & ({ status: 'ready'; bom: Bom } | { status: 'error'; message: string });

export function useBom(datapackage: DataPackage | null): BomState {
  const url = datapackage ? getResource(datapackage, 'bom')?.url : undefined;
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (!url) return;
    let live = true;
    load(url).then(
      (bom) => live && setLoaded({ url, status: 'ready', bom }),
      (err: unknown) => live && setLoaded({ url, status: 'error', message: String(err) }),
    );
    return () => {
      live = false;
    };
  }, [url]);

  if (!datapackage) return { status: 'waiting' };
  if (!url) return { status: 'unavailable' };
  if (!loaded || loaded.url !== url) return { status: 'loading' };
  return loaded.status === 'ready' ? { status: 'ready', bom: loaded.bom, url } : loaded;
}
