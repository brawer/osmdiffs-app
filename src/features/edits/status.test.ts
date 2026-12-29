// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import type { ContextRecord, EditRecord, NoEdit } from '../../lib/data/editsTiles.ts';
import { cameraStatus, contextStatus, editStatus } from './status.ts';

const matched: ContextRecord = {
  kind: 'matched',
  class: 'food',
  position: [8.5, 47.4],
  osm: { type: 'node', id: 1, version: 5 },
  detail: { linkKnown: true },
};

describe('contextStatus', () => {
  it('is green when OpenStreetMap is unchanged', () => {
    const lines = contextStatus(matched, { status: 'found', version: 5, tags: {} });
    expect(lines.map((l) => [l.level, l.title])).toEqual([['ok', 'No changes suggested.']]);
  });

  it('is red, without the green line, when OpenStreetMap is newer than the run', () => {
    const lines = contextStatus(matched, { status: 'found', version: 6, tags: {} });
    expect(lines.map((l) => l.level)).toEqual(['error']);
    expect(lines[0]!.text).toContain('Version 5 then, 6 now');
  });

  it('is green for an element as the pipeline saw it, and says if a check failed', () => {
    const recorded = { status: 'recorded', version: 5, tags: {} } as const;
    expect(contextStatus(matched, recorded).map((l) => l.level)).toEqual(['ok']);
    expect(contextStatus(matched, { ...recorded, unchecked: true })[0]).toMatchObject({
      level: 'warning',
      text: expect.stringContaining('Couldn’t check OpenStreetMap'),
    });
  });

  it('is red when the element was deleted since the run', () => {
    expect(contextStatus(matched, { status: 'deleted' })[0]!.level).toBe('error');
  });

  it('is neutral for a place that led to no edit without a reason', () => {
    const lines = contextStatus({ ...matched, kind: 'unmatched', osm: undefined } as never, {
      status: 'idle',
    });
    expect(lines).toEqual([{ level: 'info', title: 'Not suggested as a new place.' }]);
  });

  const unmatched = (code: string, similar: NoEdit['similar'] = []): ContextRecord => {
    const { osm: _, ...rest } = matched;
    return { ...rest, kind: 'unmatched', detail: { linkKnown: true, noEdit: { code, similar } } };
  };
  const idle = { status: 'idle' } as const;

  it.each([
    ['matched_site', 'May already be on OpenStreetMap.'],
    ['kind', 'We don’t suggest edits for this kind of place.'],
    ['shared_position', 'The exact location is uncertain.'],
    ['twin', 'The source data is incomplete or unreliable.'],
    ['from_the_future', 'Not suggested as a new place.'],
  ])('says in one line why a place led to no edit: %s', (code, title) => {
    expect(contextStatus(unmatched(code), idle)).toEqual([{ level: 'info', title }]);
  });

  it('links similar places by name, if it has one', () => {
    const similar = [{ type: 'way', id: 4, name: 'Hotel Contiki' }, { type: 'node', id: 9 }] as const;
    expect(contextStatus(unmatched('similar_nearby', [...similar]), idle)).toEqual([
      {
        level: 'info',
        title: 'May already be on OpenStreetMap.',
        links: [
          { href: 'https://www.openstreetmap.org/way/4', label: 'Hotel Contiki' },
          { href: 'https://www.openstreetmap.org/node/9', label: 'Similar place nearby' },
        ],
      },
    ]);
  });

  it('gives the reason for a matched place, unless it was deleted since', () => {
    const why = (code: string): ContextRecord => ({ ...matched, detail: { linkKnown: true, noEdit: { code, similar: [] } } });
    const found = { status: 'found', version: 5, tags: {} } as const;
    expect(contextStatus(why('charging_station'), found).map((l) => l.level)).toEqual(['info']);
    expect(contextStatus(why('no_change'), found)).toEqual([{ level: 'ok', title: 'No changes suggested.' }]);
    expect(contextStatus(why('charging_station'), { status: 'deleted' }).map((l) => l.level)).toEqual(['error']);
  });

  it('doesn’t say twice that the position is uncertain', () => {
    const at = { published: [7.5883, 47.5555], corrected: [7.5905, 47.5555], shiftDeg: 0.0022 };
    const lines = contextStatus(unmatched('spider_position'), idle, { kind: 'guessed', ...at });
    expect(lines.map((l) => l.title)).toEqual(['Position may be off.']);
  });
});

describe('editStatus', () => {
  const edit = {
    action: 'modify',
    osm: { type: 'node', id: 1, version: 5 },
    warnings: [{ code: 'replaces_email', params: [] }],
  } as unknown as EditRecord;

  it('says nothing when OpenStreetMap is unchanged and there are no warnings', () => {
    expect(editStatus({ ...edit, warnings: [] }, { status: 'found', version: 5, tags: {} })).toEqual([]);
  });

  it('puts a newer OpenStreetMap version first, in red, then the warnings in yellow', () => {
    const lines = editStatus(edit, { status: 'found', version: 7, tags: {} });
    expect(lines.map((l) => [l.level, l.title])).toEqual([
      ['error', 'Edited on OpenStreetMap since this run.'],
      ['warning', 'Look before applying.'],
    ]);
    expect(lines[0]!.text).toContain('Version 5 then, 7 now.');
  });

  it('links the OpenStreetMap elements that a warning names', () => {
    const warnings = [{ code: 'side_nearby', params: ['way/82546462', 'relation/456', 'odd'] }];
    const [line] = editStatus({ ...edit, warnings }, { status: 'idle' });
    expect(line!.links).toEqual([
      { href: 'https://www.openstreetmap.org/way/82546462', label: 'way/82546462' },
      { href: 'https://www.openstreetmap.org/relation/456', label: 'relation/456' },
    ]);
  });

  it('tells the shift of a corrected position in meters where the place is', () => {
    const warnings = [{ code: 'position_corrected', params: ['google_camera', '0.0022'] }];
    const [line] = editStatus({ ...edit, position: [7.5905, 47.5555], warnings }, { status: 'idle' });
    expect(line).toMatchObject({ level: 'warning', title: 'We moved this position.' });
    expect(line!.text).toContain('165 m');
  });
});

describe('cameraStatus', () => {
  const published = [7.5883, 47.5555];
  const corrected = [7.5905, 47.5555];

  it('warns that an unmatched place of a flagged spider may lie east', () => {
    const line = cameraStatus({ kind: 'guessed', published, corrected, shiftDeg: 0.0022 }, 'HEMA');
    expect(line?.level).toBe('warning');
    expect(line?.title).toBe('Position may be off.');
    expect(line?.text).toMatch(/^HEMA’s coordinates often look copied from Google Maps\./);
    expect(line?.text).toMatch(/is actually 165 m east of where they put it\. Photos there:$/);
    expect(line?.links?.map((l) => l.label)).toEqual(['Mapillary', 'Panoramax']);
    expect(line?.links?.[0]?.href).toBe('https://www.mapillary.com/app/?lat=47.5555000&lng=7.5905000&z=19');
  });

  it('says nothing for a place already matched at the corrected position', () => {
    expect(cameraStatus({ kind: 'moved', published, corrected, shiftDeg: 0.0022 })).toBeUndefined();
    expect(cameraStatus(undefined)).toBeUndefined();
  });

  it('adds the warning after the line that the place led to no edit', () => {
    const unmatched = { ...matched, kind: 'unmatched', osm: undefined } as never;
    const lines = contextStatus(
      unmatched,
      { status: 'idle' },
      { kind: 'guessed', published, corrected, shiftDeg: 0.0022 },
    );
    expect(lines.map((l) => l.title)).toEqual(['Not suggested as a new place.', 'Position may be off.']);
  });
});
