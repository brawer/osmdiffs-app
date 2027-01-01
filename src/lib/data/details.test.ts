// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { deflateRawSync } from 'node:zlib';
import type { Geometry, Position } from 'geojson';
import { describe, expect, it, vi } from 'vitest';
import { detailPoint, DetailsLookup, linkEnd, MAX_SEARCHED_BLOCKS, parseBlock, type DetailRow } from './details.ts';
import type { EditsTiles, Properties, TileFeature } from './editsTiles.ts';

const AT: Position = [8.54, 47.37];

const shop: DetailRow = {
  fid: 10,
  match: { relation: 'same', rule: 'brand_name', distance_m: 7.4 },
  atp: {
    spider: 'avis',
    spider_name: 'Avis',
    fetched: '2026-11-21',
    tags: { brand: 'Avis', ref: 'zr9', website: 'https://www.avis.com/zr9', opening_hours: 'Mo-Fr 07:30-18:00' },
    address_line: { text: 'Main St 5, Mall', unparsed: [11] },
  },
  osm: {
    type: 'way',
    id: 77,
    version: 3,
    tags: { name: 'Avis Zürich', opening_hours: 'Mo-Fr 08:00-18:00' },
    shape: { type: 'LineString', coordinates: [[8.54, 47.37], [8.541, 47.37]] },
  },
  address: {
    context: {
      country: { code: 'CH', near_border: true },
      state: { osm_tag: { key: 'addr:state', value: 'ZH', expected: false } },
      city: { names: { de: 'Zürich', en: 'Zurich' }, osm_tag: { key: 'addr:city', value: 'Zürich' }, wikidata_id: 'Q72' },
      postcode: { osm_tag: { value: '8001' } },
    },
  },
  warnings: [
    { code: 'position_corrected', params: ['google_camera', '0.0022'] },
    { code: 'side_nearby', params: ['way/1'] },
    { code: 'unit_guessed', params: ['5'] },
  ],
  edit: {
    id: 'aa',
    action: 'modify',
    sources: [10, 12],
    proposed: [
      { key: 'brand', value: 'Avis', approved: true, reason: 'missing_in_osm' },
      { key: 'opening_hours', value: 'Mo-Fr 08:00-18:00', approved: false, reason: 'needs_review' },
    ],
    warnings: [{ code: 'sources_disagree', params: ['phone'] }],
  },
};
const atm: DetailRow = {
  fid: 12,
  match: { relation: 'located_in' },
  atp: { spider: 'atms', tags: { amenity: 'atm' } },
  osm: shop.osm!,
};
const cafe: DetailRow = {
  fid: 11,
  match: { relation: 'located_in', distance_m: 2 },
  atp: { spider: 'coffee', tags: { name: 'Coffee\u2028Bar', brand: 'Coffee' } },
  osm: { type: 'node', id: 5, version: 1, tags: { name: 'Station' } },
  edit: {
    id: 'bb',
    action: 'create',
    sources: [11],
    proposed: [{ key: 'name', value: 'Coffee Bar', approved: true, reason: 'missing_in_osm' }],
  },
};
const same: DetailRow = {
  fid: 20,
  match: { relation: 'same', distance_m: 30 },
  atp: { spider: 'post', spider_name: { de: 'Die Post', en: 'Swiss Post' }, fetched: '2026-12-01', tags: { name: 'Post' } },
  osm: { type: 'node', id: 9, version: 2, tags: { name: 'Post' } },
};

// Blocks one after the other, as in the file.
function archive(...blocks: DetailRow[][]) {
  const parts = blocks.map((rows) => deflateRawSync(rows.map((r) => `${JSON.stringify(r)}\n`).join('')));
  const file = Buffer.concat(parts);
  const where = parts.map((p, i) => ({
    detail_offset: parts.slice(0, i).reduce((n, q) => n + q.length, 0),
    detail_length: p.length,
  }));
  const fetchFn = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const [, first, last] = /^bytes=(\d+)-(\d+)$/.exec((init!.headers as Record<string, string>).Range!)!;
    return new Response(file.subarray(Number(first), Number(last) + 1), { status: 206 });
  });
  return { where, fetchFn: fetchFn as unknown as typeof fetch, requests: fetchFn };
}

function feature(layer: string, properties: Properties, geometry: Geometry | Position = AT): TileFeature {
  const g: Geometry = Array.isArray(geometry) ? { type: 'Point', coordinates: geometry } : geometry;
  return { layer, properties, geometry: () => g };
}

function tiles(...features: TileFeature[]) {
  const search = vi.fn(async (_near: Position, find: (f: TileFeature[]) => unknown) => find(features));
  return { search } as unknown as EditsTiles & { search: typeof search };
}

describe('parseBlock', () => {
  it('ends lines only at \\n', () => {
    const rows = parseBlock(`${JSON.stringify(cafe)}\n${JSON.stringify(same)}\n`);
    expect(rows.map((r) => r.fid)).toEqual([11, 20]);
    expect(rows[0]!.atp!.tags.name).toBe('Coffee\u2028Bar');
  });
});

describe('detailPoint and linkEnd', () => {
  it('has none for the overview, or for a link', () => {
    expect(detailPoint('edits', { class: 'food', action: 'modify' }, AT)).toBeUndefined();
    expect(detailPoint('edits', { id: 'a', part: 'link', detail_offset: 1, detail_length: 2 }, AT)).toBeUndefined();
  });

  it('takes the longest piece of a link that tiles have cut', () => {
    const line = (...coordinates: Position[]): Geometry => ({ type: 'LineString', coordinates });
    expect(linkEnd(AT, [line([8.541, 47.37], AT), line([8.543, 47.37], AT)])).toEqual([8.543, 47.37]);
    expect(linkEnd(AT, [])).toBeUndefined();
  });
});

describe('DetailsLookup', () => {
  it('reads a clicked edit with one request, and its neighbour with none', async () => {
    const { where, fetchFn, requests } = archive([same], [shop, cafe, atm]);
    const t = tiles();
    const details = new DetailsLookup('details.zip', t, fetchFn);
    const props = { ...where[1]!, class: 'services', icon: 'maki-car', importance: 0.9 };
    details.remember(detailPoint('edits', { ...props, id: 'aa' }, AT)!);
    const edit = await details.lookup(AT, { id: 'aa' });
    expect(edit).toMatchObject({
      id: 'aa',
      action: 'modify',
      class: 'services',
      icon: 'maki-car',
      importance: 0.9,
      position: AT,
      osm: { type: 'way', id: 77, version: 3 },
      positionShiftDeg: 0.0022,
      changes: [
        { key: 'brand', old: null, new: 'Avis', approved: true },
        { key: 'opening_hours', old: 'Mo-Fr 08:00-18:00', new: 'Mo-Fr 08:00-18:00', atp: 'Mo-Fr 07:30-18:00', approved: false },
      ],
      sources: [
        { spider: 'avis', spiderName: 'Avis', fid: 10, fetched: '2026-11-21', atpRef: 'zr9', sourceUrl: 'https://www.avis.com/zr9', distanceM: 7.4 },
        { spider: 'atms', fid: 12, relation: 'located_in' },
      ],
      detail: { osmTags: shop.osm!.tags, atpTags: shop.atp!.tags, addressLine: shop.atp!.address_line, country: { code: 'CH', nearBorder: true }, stateTag: { key: 'addr:state', value: 'ZH', expected: false },
        addressContext: { city: { names: { de: 'Zürich', en: 'Zurich' }, tag: { key: 'addr:city', value: 'Zürich' }, wikidata: 'Q72' }, postcode: '8001' } },
    });
    expect(edit!.detail.shape!.features).toHaveLength(1);
    // Of the rows' warnings, those that go with this edit.
    expect(edit!.warnings.map((w) => w.code)).toEqual(['sources_disagree', 'position_corrected']);

    const create = await details.edit(detailPoint('edits', { ...props, id: 'bb' }, AT)!);
    expect(create).toMatchObject({ action: 'create', host: { type: 'node', id: 5, name: 'Station' } });
    expect(create!.osm).toBeUndefined();
    expect(create!.changes[0]!.old).toBeNull();
    expect(requests).toHaveBeenCalledTimes(1);
    expect(t.search).not.toHaveBeenCalled();
  });

  it('reads the claims to a disputed area, which has no country', async () => {
    const claims = [
      { country: { code: 'BR' }, state: { names: { pt: 'Rio Grande do Sul' }, wikidata_id: 'Q40030' }, boundaries: ['relation/1'] },
      { country: { code: 'UY' } },
    ];
    const { where, fetchFn } = archive([{ ...shop, address: { context: { claims } } }]);
    const details = new DetailsLookup('details.zip', tiles(), fetchFn);
    const { detail } = (await details.edit(detailPoint('edits', { ...where[0]!, id: 'aa' }, AT)!))!;
    expect(detail.country).toBeUndefined();
    expect(detail.addressContext?.claims).toEqual([
      { country: 'BR', state: { names: { pt: 'Rio Grande do Sul' }, wikidata: 'Q40030' }, boundaries: [{ type: 'relation', id: 1 }] },
      { country: 'UY', boundaries: [] },
    ]);
  });

  it('reads the parsed address of an edit and of a place without one', async () => {
    const address = { tags: { 'addr:street': 'Calle Mayor', nohousenumber: 'yes' } };
    const parsedAddress = { 'addr:street': 'Calle Mayor' };
    const bare = { ...same, fid: 22, address: { tags: {} } };
    const { where, fetchFn } = archive([{ ...shop, address }, { ...same, address }, bare]);
    const details = new DetailsLookup('details.zip', tiles(), fetchFn);
    const edit = await details.edit(detailPoint('edits', { ...where[0]!, id: 'aa' }, AT)!);
    expect(edit!.detail.parsedAddress).toEqual(parsedAddress);
    const context = (fid: number) => details.context(detailPoint('context', { ...where[0]!, fid, kind: 'matched' }, AT)!);
    expect((await context(20))!.detail.parsedAddress).toEqual(parsedAddress);
    expect((await context(22))!.detail).not.toHaveProperty('parsedAddress');
  });

  it('says how far a position was moved only if the edit has one source that is the place', async () => {
    const twin = { ...shop, fid: 13, edit: undefined } as unknown as DetailRow;
    const shift = async (rows: DetailRow[], sources: number[]) => {
      const first = { ...shop, edit: { ...shop.edit!, sources } };
      const { where, fetchFn } = archive([first, ...rows]);
      const details = new DetailsLookup('details.zip', tiles(), fetchFn);
      return (await details.edit(detailPoint('edits', { ...where[0]!, id: 'aa' }, AT)!))?.positionShiftDeg;
    };
    expect(await shift([], [10])).toBe(0.0022);
    expect(await shift([atm], [10, 12])).toBe(0.0022);
    expect(await shift([twin], [10, 13])).toBeUndefined();
  });

  it('finds an edit by id, or the nearest that agrees with a clicked overview point', async () => {
    const { where, fetchFn } = archive([shop, cafe, atm]);
    const near = feature('edits', { ...where[0]!, id: 'bb', class: 'food' });
    const far = feature('edits', { ...where[0]!, id: 'aa', class: 'services' }, [8.541, 47.371]);
    // Anew each time, so that no point is remembered.
    const find = async (options?: Parameters<DetailsLookup['lookup']>[1]) =>
      (await new DetailsLookup('details.zip', tiles(far, near), fetchFn).lookup(AT, options))?.id;
    expect(await find()).toBe('bb');
    expect(await find({ hint: { class: 'services' } })).toBe('aa');
    expect(await find({ hint: { spider: 'atms' } })).toBe('aa');
    expect(await find({ id: 'aa' })).toBe('aa');
    expect(await find({ id: 'gone' })).toBeUndefined();
  });

  it('asks again for a block that failed', async () => {
    const { where, fetchFn } = archive([same]);
    const failing = vi.fn(fetchFn).mockRejectedValueOnce(new Error('offline'));
    const details = new DetailsLookup('details.zip', tiles(), failing);
    const block = { offset: where[0]!.detail_offset, length: where[0]!.detail_length };
    await expect(details.block(block)).rejects.toThrow('offline');
    expect(await details.block(block)).toHaveLength(1);
  });

  it('finds the point of a link in the tiles, with where AllThePlaces put it', async () => {
    const { where, fetchFn } = archive([same]);
    const point = { ...where[0]!, fid: 20, kind: 'matched', class: 'services' };
    const details = new DetailsLookup(
      'details.zip',
      tiles(
        feature('context', { ...where[0]!, fid: 19, kind: 'deletion_candidate' }),
        feature('context', point, [8.5401, 47.37]),
        feature('context', { fid: 20, part: 'link' }, { type: 'LineString', coordinates: [[8.541, 47.37], [8.5401, 47.37]] }),
      ),
      fetchFn,
    );
    const place = (await details.lookupContext(AT, { spider: 'post' }))!;
    expect(place).toMatchObject({
      fid: 20,
      kind: 'matched',
      spider: 'post',
      spiderName: { de: 'Die Post', en: 'Swiss Post' },
      name: 'Post',
      osm: { type: 'node', id: 9, version: 2 },
      distanceM: 30,
      atpPosition: [8.541, 47.37],
      detail: { atpTags: { name: 'Post' }, osmTags: { name: 'Post' } },
    });
    expect(await details.lookupContext(AT, { spider: 'other' })).toBeUndefined();
  });

  it('finds a place that led to no edit in its spider’s file, not in the tiles', async () => {
    const moved: DetailRow = { ...same, atp: { ...same.atp!, position: [8.541, 47.37] } };
    const lacking: DetailRow = {
      fid: 21,
      match: { relation: 'missing_in_osm' },
      atp: { spider: 'post', tags: {} },
      warnings: [{ code: 'position_suspect', params: ['google_camera', '0.0022'] }],
    };
    const { where, fetchFn } = archive([moved, lacking]);
    const props = { ...where[0]!, class: 'services', icon: 'maki-post' };
    const key = tiles(
      feature('context', { ...where[0]!, fid: 19, kind: 'deletion_candidate' }),
      feature('context', { ...props, fid: 20, kind: 'matched' }, [8.5401, 47.37]),
      feature('context', { ...props, fid: 21, kind: 'unmatched' }, [8.5402, 47.37]),
    );
    const t = tiles();
    const spiderPlaces = vi.fn(async (spider: string) => (spider === 'post' ? key : undefined));
    const details = new DetailsLookup('details.zip', t, fetchFn, spiderPlaces);
    const place = (await details.lookupContext(AT, { spider: 'post' }))!;
    expect(place).toMatchObject({ fid: 20, icon: 'maki-post', atpPosition: [8.541, 47.37] });
    // Nothing left to look for in the tiles.
    expect(await details.addLink(place)).toBeUndefined();
    expect(t.search).not.toHaveBeenCalled();
    const unmatched = (await details.lookupContext(AT, { spider: 'post', fid: 21 }))!;
    expect(unmatched).toMatchObject({ position: [8.5402, 47.37], detail: { likelyShiftDeg: 0.0022 } });
    expect(await details.lookupContext(AT, { spider: 'other' })).toBeUndefined();
  });

  it('reads how far off a position likely is from its warning, not from the point', async () => {
    const missing: DetailRow = { fid: 30, match: { relation: 'missing_in_osm' }, atp: { spider: 'c_and_a', tags: {} } };
    const suspect = { ...missing, fid: 31, warnings: [{ code: 'position_suspect', params: ['google_camera', '0.0022116'] }] };
    const { where, fetchFn } = archive([missing, suspect]);
    const details = new DetailsLookup('details.zip', tiles(), fetchFn);
    const detail = async (fid: number) =>
      (await details.context(detailPoint('context', { ...where[0]!, fid, kind: 'unmatched', likely_shift_deg: 0.001 }, AT)!))?.detail;
    expect((await detail(31))?.likelyShiftDeg).toBe(0.0022116);
    expect((await detail(31))?.positionShiftDeg).toBeUndefined();
    expect(await detail(30)).not.toHaveProperty('likelyShiftDeg');
  });

  it('says why a place led to no edit, and which elements are similar', async () => {
    const place = (fid: number, no_edit?: DetailRow['no_edit']): DetailRow => ({
      fid,
      match: { relation: 'missing_in_osm' },
      atp: { spider: 'post', tags: {} },
      ...(no_edit && { no_edit }),
    });
    const { where, fetchFn } = archive([
      same,
      place(21, { code: 'similar_nearby', params: ['way/456', 'node/9', 'way/456', 'odd'] }),
      place(22, { code: 'twin', params: ['node/9'] }),
      place(23, { code: 'twin' }),
      place(24),
    ]);
    const details = new DetailsLookup('details.zip', tiles(), fetchFn);
    const why = async (fid: number) =>
      (await details.context(detailPoint('context', { ...where[0]!, fid, kind: 'unmatched' }, AT)!))!.detail.noEdit;
    // The block has a row of node/9, and so its name.
    expect(await why(21)).toEqual({
      code: 'similar_nearby',
      similar: [
        { type: 'way', id: 456 },
        { type: 'node', id: 9, name: 'Post' },
      ],
    });
    expect(await why(22)).toEqual({ code: 'twin', similar: [] });
    expect(await why(23)).toEqual({ code: 'twin', similar: [] });
    expect(await why(24)).toBeUndefined();
  });

  it('adds the link line to a place from a key’s GeoJSON', async () => {
    const { where, fetchFn } = archive([shop, cafe, atm]);
    const props = { ...where[0]!, id: 'aa' };
    const line: Geometry = { type: 'LineString', coordinates: [[8.541, 47.37], AT] };
    const details = new DetailsLookup('details.zip', tiles(feature('edits', props), feature('edits', { id: 'aa', part: 'link' }, line)), fetchFn);
    const edit = (await details.edit(detailPoint('edits', props, AT)!))!;
    expect(edit.atpPosition).toBeUndefined();
    const linked = (await details.addLink(edit))!;
    expect(linked.atpPosition).toEqual([8.541, 47.37]);
    expect(await details.addLink(linked)).toBeUndefined();
  });

  it('finds the edit or matched place of an OpenStreetMap element, not a place inside it', async () => {
    const { where, fetchFn } = archive([same], [shop, cafe, atm]);
    const details = new DetailsLookup(
      'details.zip',
      tiles(
        feature('edits', { ...where[1]!, id: 'bb', action: 'create' }),
        feature('edits', { ...where[1]!, id: 'aa', action: 'modify' }),
        feature('context', { ...where[0]!, fid: 20, kind: 'matched' }),
      ),
      fetchFn,
    );
    expect(await details.lookupOsm(AT, { type: 'way', id: 77 })).toMatchObject({ kind: 'edit', record: { id: 'aa' } });
    expect(await details.lookupOsm(AT, { type: 'node', id: 9 })).toMatchObject({ kind: 'context', record: { fid: 20 } });
    expect(await details.lookupOsm(AT, { type: 'node', id: 5 })).toBeUndefined();
  });

  it('gives up a search after a few blocks', async () => {
    const blocks = Array.from({ length: 40 }, (_, i) => [{ ...same, fid: i }]);
    const { where, fetchFn, requests } = archive(...blocks);
    const points = where.map((w, i) => feature('context', { ...w, fid: i, kind: 'matched' }, [8.54 + i * 1e-5, 47.37]));
    const details = new DetailsLookup('details.zip', tiles(...points), fetchFn);
    expect(await details.lookupContext(AT, { spider: 'other' })).toBeUndefined();
    expect(requests).toHaveBeenCalledTimes(MAX_SEARCHED_BLOCKS);
  });
});
