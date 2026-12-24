// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CLASS_KEYS, classKey, decodeTile, EDITS_LAYER, iconOf, parseOsmRef } from './editsTiles.ts';

// One edit of every icon in the z2 tiles of the 2026-11-23 planet's
// edits.pmtiles, with its overview properties, drawn into one z0 tile.
// scripts/sprite.test.mjs checks that the sprite has all of its icons.
const fixture = decodeTile(readFileSync(new URL('./testdata/edits-icons.mvt', import.meta.url)), 0, 0, 0);

describe('the edits.pmtiles fixture', () => {
  it('has edits with the overview properties', () => {
    expect(fixture.length).toBeGreaterThan(100);
    for (const f of fixture) {
      expect(f.layer).toBe(EDITS_LAYER);
      expect(Object.keys(f.properties).sort()).toEqual(['action', 'class', 'icon', 'importance']);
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

describe('parseOsmRef', () => {
  it('reads an element, and nothing else', () => {
    expect(parseOsmRef('way/123')).toEqual({ type: 'way', id: 123 });
    for (const odd of ['way/0', 'way/1x', 'street/1', 'way', '']) expect(parseOsmRef(odd)).toBeUndefined();
  });
});
