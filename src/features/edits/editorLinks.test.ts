// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import type { EditRecord, TagChange } from '../../lib/data/editsTiles.ts';
import { changesAsText, contextAsEdit, josmAddTags, josmRequests } from './editorLinks.ts';
import { planOf, type Decisions } from './plan.ts';
import { sheetRows } from './sheetRows.ts';
import { tagRows } from './tagDiff.ts';

function record(fields: Partial<EditRecord>): EditRecord {
  return {
    id: 'e1',
    action: 'modify',
    class: 'shop',
    importance: 0,
    position: [8.5, 47.25],
    changes: [],
    warnings: [],
    sources: [],
    ...fields,
  } as EditRecord;
}

function change(key: string, old: string | null, value: string | null, reason = 'atp'): TagChange {
  return { key, old, new: value, reason };
}

// The changes the sheet plans for an element with `live` tags.
function plan(changes: TagChange[], live: Record<string, string> | undefined, decisions: Decisions = {}) {
  const tags = live ?? {};
  return planOf(sheetRows(tagRows(changes, live), tags, {}), decisions);
}

function params(url: string): URLSearchParams {
  return new URL(url).searchParams;
}

describe('josmAddTags', () => {
  it('passes no suggestion that the mapper didn’t pick', () => {
    const changes = plan(
      [change('opening_hours', 'Mo-Fr 08:00-18:00', 'Mo-Sa 08:00-18:00'), change('phone', null, '+41 44 000 00 00')],
      { opening_hours: 'Mo-Fr 08:00-18:00' },
    );
    expect(josmAddTags(changes)).toEqual({ addtags: '', skipped: [] });
  });

  it('adds, changes and removes the picked suggestions', () => {
    const changes = plan(
      [
        change('opening_hours', 'Mo-Fr 08:00-18:00', 'Mo-Sa 08:00-18:00'),
        change('phone', null, '+41 44 000 00 00'),
        change('fax', '+41 44 000 00 01', null),
        change('name', 'Migros', null, 'needs_review'),
        change('brand', 'Old', 'Migros'),
        change('website', null, 'https://migros.ch'),
      ],
      { opening_hours: 'Mo-Fr 08:00-18:00', fax: '+41 44 000 00 01', name: 'Migros', brand: 'Other', website: 'https://migros.ch' },
      {
        opening_hours: { kind: 'set', value: 'Mo-Sa 08:00-18:00' },
        phone: { kind: 'set', value: '+41 44 000 00 00' },
        fax: { kind: 'remove' },
        // Picked, but what OpenStreetMap has.
        website: { kind: 'set', value: 'https://migros.ch' },
      },
    );
    expect(josmAddTags(changes)).toEqual({
      addtags: 'fax=|opening_hours=Mo-Sa 08:00-18:00|phone=+41 44 000 00 00',
      skipped: [],
    });
  });

  it('passes only the changes the mapper chose', () => {
    const changes = plan(
      [change('opening_hours', 'Mo-Fr 08:00-18:00', 'Mo-Sa 08:00-18:00'), change('phone', null, '+41 44 000 00 00')],
      { opening_hours: 'Mo-Fr 08:00-18:00', check_date: '2020-01-01', name: 'Migros' },
      {
        opening_hours: { kind: 'set', value: 'Mo-Sa 08:00-19:00' },
        check_date: { kind: 'remove' },
        name: { kind: 'set', value: 'Migros Sihlcity' },
      },
    );
    expect(josmAddTags(changes)).toEqual({
      addtags: 'name=Migros Sihlcity|check_date=|opening_hours=Mo-Sa 08:00-19:00',
      skipped: [],
    });
  });

  it('skips what JOSM would split or trim', () => {
    const changes = [
      { key: 'destination', from: null, to: 'A|B' },
      { key: 'note', from: null, to: ' x' },
      { key: 'a=b', from: null, to: 'c' },
      { key: 'ref', from: null, to: 'x=1' },
    ] as const;
    expect(josmAddTags(changes)).toEqual({ addtags: 'ref=x=1', skipped: ['destination', 'note', 'a=b'] });
  });
});

describe('josmRequests', () => {
  it('loads an element with its tags, then sets the changeset', () => {
    const r = record({ osm: { type: 'node', id: 42 }, changes: [change('phone', null, '+41 1 2&3')] });
    const { urls, skipped } = josmRequests(r, plan(r.changes, {}, { phone: { kind: 'set', value: '+41 1 2&3' } }));
    expect(skipped).toEqual([]);
    expect(urls).toHaveLength(2);
    const [loadUrl, zoomUrl] = urls as [string, string];
    expect(loadUrl).toMatch(/^http:\/\/127\.0\.0\.1:8111\/load_object\?/);
    expect(loadUrl).toContain('phone%3D%2B41%201%202%263');
    const load = params(loadUrl);
    expect(load.get('objects')).toBe('n42');
    expect(load.get('new_layer')).toBe('false');
    expect(load.get('addtags')).toBe('phone=+41 1 2&3');
    const zoom = params(zoomUrl);
    expect(new URL(zoomUrl).pathname).toBe('/zoom');
    expect(zoom.get('select')).toBe('node42');
    expect(zoom.get('changeset_source')).toBe('AllThePlaces');
    expect(zoom.get('changeset_hashtags')).toBe('#osmdiffs');
    expect(zoom.get('changeset_comment')).toBeTruthy();
    expect(Number(zoom.get('left'))).toBeLessThan(8.5);
    expect(Number(zoom.get('top'))).toBeGreaterThan(47.25);
  });

  it('leaves out addtags when nothing is open', () => {
    const r = record({ osm: { type: 'way', id: 7 }, changes: [change('phone', null, '1')] });
    const [load, zoom] = josmRequests(r, plan(r.changes, { phone: '1' })).urls as [string, string];
    expect(params(load).has('addtags')).toBe(false);
    expect(params(zoom).get('select')).toBe('way7');
  });

  it('loads the area around a new place, with the changeset', () => {
    const r = record({ action: 'create', changes: [change('shop', null, 'bakery')] });
    const { urls } = josmRequests(r, []);
    expect(urls).toHaveLength(1);
    const [url] = urls as [string];
    expect(new URL(url).pathname).toBe('/load_and_zoom');
    const p = params(url);
    expect(p.has('addtags')).toBe(false);
    expect(p.has('select')).toBe(false);
    expect(p.get('changeset_hashtags')).toBe('#osmdiffs');
    expect(Number(p.get('right'))).toBeGreaterThan(8.5);
  });
});

describe('changesAsText', () => {
  it('writes a removal as an empty value', () => {
    expect(
      changesAsText([
        { key: 'phone', from: null, to: '+41 44 000 00 00' },
        { key: 'fax', from: '1', to: null },
      ]),
    ).toBe('phone=+41 44 000 00 00\nfax=');
  });
});

describe('contextAsEdit', () => {
  it('opens a matched place with no edit like an edit', () => {
    const edit = contextAsEdit({
      kind: 'matched',
      class: 'food',
      position: [8.5, 47.25],
      spider: 'burger_king',
      osm: { type: 'node', id: 42 },
      detail: { linkKnown: true },
    });
    expect(edit).toMatchObject({ action: 'modify', osm: { type: 'node', id: 42 }, changes: [], sources: [{ spider: 'burger_king' }] });
    expect(josmRequests(edit!, [{ key: 'name', from: 'A', to: 'B' }]).urls[0]).toContain('addtags=name%3DB');
  });

  it('has nothing to open for a place OpenStreetMap lacks', () => {
    expect(contextAsEdit({ kind: 'unmatched', class: 'food', position: [8.5, 47.25], detail: { linkKnown: true } })).toBeUndefined();
  });
});
