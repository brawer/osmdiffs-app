// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// MapLibre reads PMTiles archives through one `pmtiles://` protocol,
// registered on first use. Each archive is added to it, so that the map
// and the app's own lookups share its header and directory caches.

import * as maplibregl from 'maplibre-gl';
import { Protocol, type PMTiles } from 'pmtiles';

let protocol: Protocol | null = null;

export function addArchive(archive: PMTiles): void {
  if (!protocol) {
    protocol = new Protocol();
    maplibregl.addProtocol('pmtiles', protocol.tile);
  }
  protocol.add(archive);
}
