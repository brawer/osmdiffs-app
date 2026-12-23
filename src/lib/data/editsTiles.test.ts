// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CLASS_KEYS, classKey, decodeTile, EDITS_LAYER, findByOsm, findEdit, iconOf, parseChanges, parseEdit } from './editsTiles.ts';

// One edit of every icon in the z2 tiles of the 2026-11-23 planet's
// edits.pmtiles, with its overview properties, drawn into one z0 tile.
// scripts/sprite.test.mjs checks that the sprite has all of its icons.
const fixture = decodeTile(readFileSync(new URL('./testdata/edits-icons.mvt', import.meta.url)), 0, 0, 0);

describe('the edits.pmtiles fixture', () => {
  it('has edits with the overview properties', () => {
    expect(fixture.length).toBeGreaterThan(100);
    for (const f of fixture) {
      expect(f.layer).toBe(EDITS_LAYER);
      expect(Object.keys(f.properties).sort()).toEqual(['action', 'class', 'icon', 'importance', 'topic']);
      expect(f.geometry().type).toBe('Point');
    }
  });

  it('names its icons like the sprite, by set', () => {
    for (const f of fixture) {
      const icon = iconOf(f.properties);
      if (icon !== undefined) expect(icon).toMatch(/^(maki|temaki)-[A-Za-z0-9_-]+$/);
    }
  });

  it('has a colour for every class', () => {
    for (const f of fixture) {
      const key = classKey(f.properties.class);
      expect(CLASS_KEYS).toContain(key);
      if (f.properties.class !== '') expect(key).toBe(f.properties.class);
    }
  });
});

describe('iconOf', () => {
  it('takes an empty icon as none', () => {
    expect(iconOf({ icon: '' })).toBeUndefined();
    expect(iconOf({})).toBeUndefined();
    expect(iconOf({ icon: 'maki-cafe' })).toBe('maki-cafe');
  });
});

describe('parseEdit and findEdit', () => {
  const props = {
    id: '80285b256d962caf',
    action: 'modify',
    class: 'services',
    icon: 'maki-car-rental',
    importance: 0.96,
    topics: 'contact;wikidata',
    'osm:type': 'node',
    'osm:id': 12417377393,
    'osm:version': 1,
    changes:
      '[{"key":"brand:wikidata","new":"Q791136","old":null,"reason":"missing_in_osm"},{"key":"opening_hours","new":"Mo-Fr 08:00-18:00","old":"Mo-Fr 08:00-18:00","reason":"needs_review","atp":"Mo-Fr 07:30-18:00"}]',
    sources:
      '[{"fid":4711,"atp_ref":"zr9","distance_m":7.4,"fetched":"2026-11-21","relation":"same","rule":"brand_name","source_url":"https://www.avis.com/zr9","spider":"avis"}]',
    warnings: '[{"code":"sources_disagree","params":["phone"]}]',
  };
  const point = (p: Record<string, string | number>, at: [number, number]) => ({
    layer: 'edits',
    properties: p,
    geometry: () => ({ type: 'Point' as const, coordinates: at }),
  });

  it('reads every property of a detail point', () => {
    expect(parseEdit(props, [8.54, 47.37])).toEqual({
      id: '80285b256d962caf',
      action: 'modify',
      topics: ['contact', 'wikidata'],
      class: 'services',
      icon: 'maki-car-rental',
      importance: 0.96,
      position: [8.54, 47.37],
      osm: { type: 'node', id: 12417377393, version: 1 },
      changes: [
        { key: 'brand:wikidata', old: null, new: 'Q791136', reason: 'missing_in_osm' },
        { key: 'opening_hours', old: 'Mo-Fr 08:00-18:00', new: 'Mo-Fr 08:00-18:00', reason: 'needs_review', atp: 'Mo-Fr 07:30-18:00' },
      ],
      warnings: [{ code: 'sources_disagree', params: ['phone'] }],
      sources: [
        {
          spider: 'avis',
          fid: 4711,
          fetched: '2026-11-21',
          relation: 'same',
          atpRef: 'zr9',
          sourceUrl: 'https://www.avis.com/zr9',
          rule: 'brand_name',
          distanceM: 7.4,
        },
      ],
    });
  });

  it('reads the name for the title, once the tiles carry it', () => {
    expect(parseEdit({ id: 'x', name: 'Burger King' }, [0, 0])?.name).toBe('Burger King');
    expect(parseEdit({ id: 'x' }, [0, 0])).not.toHaveProperty('name');
  });

  it('survives broken JSON', () => {
    expect(parseEdit({ id: 'x', changes: '[{', sources: 'null' }, [0, 0])).toMatchObject({ changes: [], sources: [] });
  });

  it('reads warnings, and drops malformed ones', () => {
    const warnings = (value: string) => parseEdit({ id: 'x', warnings: value }, [0, 0])?.warnings;
    expect(
      warnings('[{"code":"invalid_phone","params":["phone","0800; FLOWERS"]},{"params":["a"]},null,{"code":"new_code","params":[1,"b"]},{"code":"bare"}]'),
    ).toEqual([
      { code: 'invalid_phone', params: ['phone', '0800; FLOWERS'] },
      { code: 'new_code', params: ['b'] },
      { code: 'bare', params: [] },
    ]);
    expect(warnings('[{"code":')).toEqual([]);
    expect(warnings('[]')).toEqual([]);
    expect(parseEdit({ id: 'x' }, [0, 0])?.warnings).toEqual([]);
  });

  it('reads how far the position was moved, from the warning or else the source', () => {
    const shift = (warnings: unknown[], sources: unknown[]) =>
      parseEdit({ id: 'x', warnings: JSON.stringify(warnings), sources: JSON.stringify(sources) }, [0, 0])?.positionShiftDeg;
    const warning = { code: 'position_corrected', params: ['google_camera', '0.0022116'] };
    const source = { spider: 'c_and_a', relation: 'same' };
    const old = { ...source, position: 'google_camera_coords', position_shift_deg: 0.0021 };
    expect(shift([warning], [source])).toBe(0.0022116);
    expect(shift([], [old])).toBe(0.0021);
    expect(shift([warning], [old])).toBe(0.0022116);
    expect(shift([{ ...warning, params: ['google_camera'] }], [source])).toBeUndefined();
    expect(shift([], [source])).toBeUndefined();
    // A place inside it doesn't count, but with several sources, the
    // edit doesn't say which one was moved.
    expect(shift([warning], [source, { spider: 'atm', relation: 'located_in' }])).toBe(0.0022116);
    expect(shift([warning], [source, source])).toBeUndefined();
  });

  it('reads the warnings of files from before they were JSON', () => {
    const { warnings } = parseEdit({ id: 'x', warnings: 'sources_disagree:email;replaces_email;side_nearby:way/1,way/2' }, [0, 0])!;
    expect(warnings).toEqual([
      { code: 'sources_disagree', params: ['email'] },
      { code: 'replaces_email', params: [] },
      { code: 'side_nearby', params: ['way/1', 'way/2'] },
    ]);
  });

  it('finds an edit by id, with where AllThePlaces put it', () => {
    const features = [
      point({ ...props, id: 'other' }, [8.5401, 47.3701]),
      point(props, [8.54, 47.37]),
      {
        layer: 'edits',
        properties: { id: props.id, action: 'modify', part: 'link' },
        geometry: () => ({ type: 'LineString' as const, coordinates: [[8.5402, 47.3702], [8.54, 47.37]] }),
      },
    ];
    const found = findEdit(features, [8.5401, 47.3701], { id: props.id });
    expect(found?.id).toBe(props.id);
    expect(found?.atpPosition).toEqual([8.5402, 47.3702]);
    expect(findEdit(features, [8.54, 47.37], { id: 'gone' })).toBeUndefined();
  });

  it('finds the nearest edit that agrees with a clicked overview point', () => {
    const features = [
      point({ ...props, id: 'near', class: 'food' }, [8.5400, 47.3700]),
      point({ ...props, id: 'far' }, [8.5410, 47.3710]),
    ];
    expect(findEdit(features, [8.54, 47.37], { hint: { class: 'services' } })?.id).toBe('far');
    expect(findEdit(features, [8.54, 47.37])?.id).toBe('near');
  });

  it('finds the edit of an OpenStreetMap element, or else its matched place', () => {
    const matched = {
      layer: 'context',
      properties: { fid: 9, kind: 'matched', class: 'food', spider: 'valora', 'osm:type': 'node', 'osm:id': 7 },
      geometry: () => ({ type: 'Point' as const, coordinates: [8.53, 47.36] }),
    };
    // A place inside the element only has it as its host.
    const inside = {
      layer: 'context',
      properties: { fid: 10, kind: 'unmatched', spider: 'sushi', 'host:type': 'way', 'host:id': 5 },
      geometry: () => ({ type: 'Point' as const, coordinates: [8.531, 47.361] }),
    };
    const features = [matched, inside, point(props, [8.54, 47.37])];
    const edit = findByOsm(features, { type: 'node', id: 12417377393 });
    expect(edit?.kind).toBe('edit');
    expect(edit?.record).toMatchObject({ id: props.id, position: [8.54, 47.37] });
    const place = findByOsm(features, { type: 'node', id: 7 });
    expect(place?.kind).toBe('context');
    expect(place?.record).toMatchObject({ fid: 9, spider: 'valora', position: [8.53, 47.36] });
    expect(findByOsm(features, { type: 'way', id: 5 })).toBeUndefined();
    expect(findByOsm(features, { type: 'way', id: 12417377393 })).toBeUndefined();
  });
});

describe('parseChanges', () => {
  it('reads whether the pipeline pre-approves a change, when the file says so', () => {
    const changes = parseChanges(
      JSON.stringify([
        { key: 'phone', old: null, new: '+41 44 000 00 00', reason: 'missing_in_osm', approved: true },
        { key: 'email', old: 'a@a.ch', new: 'b@a.ch', reason: 'differs', approved: false },
        { key: 'fax', old: '1', new: null, reason: 'differs' },
      ]),
    );
    expect(changes.map((c) => c.approved)).toEqual([true, false, undefined]);
  });
});
