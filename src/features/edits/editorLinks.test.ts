// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import type { EditRecord, TagChange } from '../../lib/data/editsTiles.ts';
import { josmAddTags, josmRequests } from './editorLinks.ts';
import { tagRows } from './tagDiff.ts';

function record(fields: Partial<EditRecord>): EditRecord {
  return {
    id: 'e1',
    action: 'modify',
    topics: [],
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

function params(url: string): URLSearchParams {
  return new URL(url).searchParams;
}

describe('josmAddTags', () => {
  it('adds, changes and removes open suggestions only', () => {
    const rows = tagRows(
      [
        change('opening_hours', 'Mo-Fr 08:00-18:00', 'Mo-Sa 08:00-18:00'),
        change('phone', null, '+41 44 000 00 00'),
        change('fax', '+41 44 000 00 01', null),
        change('name', 'Migros', null, 'needs_review'),
        change('brand', 'Old', 'Migros'),
        change('website', null, 'https://migros.ch'),
      ],
      { opening_hours: 'Mo-Fr 08:00-18:00', fax: '+41 44 000 00 01', name: 'Migros', brand: 'Other', website: 'https://migros.ch' },
    );
    // name: review; brand: changed since the run; website: done.
    expect(josmAddTags(rows)).toEqual({
      addtags: 'opening_hours=Mo-Sa 08:00-18:00|phone=+41 44 000 00 00|fax=',
      skipped: [],
    });
  });

  it('skips what JOSM would split or trim', () => {
    const rows = tagRows(
      [change('destination', null, 'A|B'), change('note', null, ' x'), change('a=b', null, 'c'), change('ref', null, 'x=1')],
      undefined,
    );
    expect(josmAddTags(rows)).toEqual({ addtags: 'ref=x=1', skipped: ['destination', 'note', 'a=b'] });
  });
});

describe('josmRequests', () => {
  it('loads an element with its tags, then sets the changeset', () => {
    const r = record({ osm: { type: 'node', id: 42 }, changes: [change('phone', null, '+41 1 2&3')] });
    const { urls, skipped } = josmRequests(r, tagRows(r.changes, {}));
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
    const [load, zoom] = josmRequests(r, tagRows(r.changes, { phone: '1' })).urls as [string, string];
    expect(params(load).has('addtags')).toBe(false);
    expect(params(zoom).get('select')).toBe('way7');
  });

  it('loads the area around a new place, with the changeset', () => {
    const r = record({ action: 'create', changes: [change('shop', null, 'bakery')] });
    const { urls } = josmRequests(r, tagRows(r.changes, undefined));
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
