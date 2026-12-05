// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import { toAllEdits, toKeyEdits } from '../../components/linkTo.ts';
import { routeToUrl } from '../../lib/route.ts';
import { actionCount, keyLabel } from './keyLabel.ts';

describe('keyLabel', () => {
  it('names a Wikidata ID by its name, if it has one', () => {
    expect(keyLabel('wikidata', 'Q680727', { offset: 0, length: 1, format: 'geojson', edits: 3, context: 0, name: 'Migros' })).toBe('Migros');
    expect(keyLabel('wikidata', 'Q1', { offset: 0, length: 1, format: 'geojson', edits: 3, context: 0 })).toBe('Q1');
    expect(keyLabel('spider', 'migros_ch', undefined)).toBe('migros_ch');
  });

  it('counts edits by action', () => {
    expect(actionCount('modify', 1)).toBe('1 change');
    expect(actionCount('create', 12)).toBe('12 new places');
  });
});

describe('links to a key', () => {
  it('go to its page without a camera, so that the filtered map fits its edits', () => {
    expect(routeToUrl(toKeyEdits('spider', 'migros_ch')())).toBe('/spiders/migros_ch');
    expect(routeToUrl(toKeyEdits('wikidata', 'Q680727')())).toBe('/wikidata/Q680727');
  });

  it('come back to all edits where the camera is', () => {
    const camera = { zoom: 9, lat: 47, lng: 8 };
    expect(toAllEdits({ view: { kind: 'wikidata', qid: 'Q1' }, camera })).toEqual({
      view: { kind: 'map' },
      camera,
    });
  });
});
