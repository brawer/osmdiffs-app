// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { PMTiles } from 'pmtiles';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { compileSource, readSources } from './messages.mjs';
import { SAMPLE_PLACES, sampleDetails, samplePath, samplePmtiles } from './sample-places.mjs';

// The app as the screenshots show it, with each message's id in it.
let captionOf, editStatus, taggedIds, EditsTiles, DetailsLookup, parseRoute;
beforeAll(async () => {
  vi.stubGlobal('location', { search: '?l10n=ids' });
  ({ captionOf } = await import('../src/features/edits/cardLines.ts'));
  ({ editStatus } = await import('../src/features/edits/status.ts'));
  ({ taggedIds } = await import('../src/lib/messages.ts'));
  ({ EditsTiles } = await import('../src/lib/data/editsTiles.ts'));
  ({ DetailsLookup } = await import('../src/lib/data/details.ts'));
  ({ parseRoute } = await import('../src/lib/route.ts'));
});
afterAll(() => vi.unstubAllGlobals());

// The edit that the app finds for a place's URL.
async function lookup(place) {
  const archive = samplePmtiles();
  const tiles = new EditsTiles('sample');
  tiles.archive = new PMTiles({
    getKey: () => 'sample',
    getBytes: async (offset, length) => ({ data: new Uint8Array(archive.subarray(offset, offset + length)).buffer }),
  });
  const { selection } = parseRoute(...samplePath(place).split(/(?=\?)/));
  const details = new DetailsLookup('details.zip', tiles, async () => new Response(sampleDetails(), { status: 206 }));
  return details.lookup([selection.lng, selection.lat], { id: selection.id });
}

describe('the sample places', () => {
  it('are found by the app', async () => {
    for (const place of SAMPLE_PLACES) {
      const edit = await lookup(place);
      expect(edit, place.name).toMatchObject({ id: place.id, warnings: place.warnings, osm: { id: place.osm.id } });
      expect(edit.position[0]).toBeCloseTo(place.position[0], 4);
      expect(edit.position[1]).toBeCloseTo(place.position[1], 4);
    }
  });

  it('show every warning that can be translated', async () => {
    const shown = new Set();
    for (const place of SAMPLE_PLACES) {
      const { osm } = place;
      const lines = editStatus(await lookup(place), { status: 'found', version: osm.version, tags: osm.tags });
      for (const { title = '', text = '' } of lines) for (const id of taggedIds(title + text)) shown.add(id);
    }
    const warnings = Object.keys(compileSource(readSources().source).messages).filter((id) => id.startsWith('warning.'));
    expect(warnings.length).toBeGreaterThan(0);
    // One missing here needs a place in sample-places.mjs that has it.
    expect(warnings.filter((id) => !shown.has(id))).toEqual([]);
  });

  it('show every label of an address that can be translated', async () => {
    const shown = new Set();
    for (const place of SAMPLE_PLACES.filter((p) => p.openAddress)) {
      const { detail } = await lookup(place);
      for (const key of Object.keys(detail.osmTags)) for (const id of taggedIds(captionOf(key, detail.country?.code) ?? '')) shown.add(id);
    }
    const labels = Object.keys(compileSource(readSources().source).messages).filter((id) => id.startsWith('address.'));
    expect(labels.length).toBeGreaterThan(0);
    expect(labels.filter((id) => !shown.has(id))).toEqual([]);
  });
});
