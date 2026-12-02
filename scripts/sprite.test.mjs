// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { readFileSync } from 'node:fs';
import { VectorTile } from '@mapbox/vector-tile';
import { decode } from 'fast-png';
import { PbfReader } from 'pbf';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildSprite, ICON_SIZE, initRenderer, readIcons, SDF_BUFFER, toSdf } from './sprite.mjs';

describe('readIcons', () => {
  const icons = readIcons();
  const ids = icons.map((icon) => icon.id);

  it('names every icon like the icon property of edits.pmtiles', () => {
    for (const id of ids) expect(id).toMatch(/^(maki|temaki)-[A-Za-z0-9_-]+$/);
    expect(new Set(ids).size).toBe(ids.length);
    // Maki's Japanese variants keep their capitals, such as maki-post-JP.
    expect(ids).toContain('maki-post-JP');
  });

  it('includes all of both sets', () => {
    expect(ids.filter((id) => id.startsWith('maki-')).length).toBeGreaterThan(200);
    expect(ids.filter((id) => id.startsWith('temaki-')).length).toBeGreaterThan(500);
    // A few that the 2026-11-23 planet uses, from issue #53.
    for (const id of ['maki-shop', 'maki-entrance-alt1', 'temaki-post_box', 'temaki-temaki', 'temaki-atm2']) {
      expect(ids).toContain(id);
    }
  });
});

describe('toSdf', () => {
  // A 10×10 filled square, with 4 texels of buffer and a radius of 8.
  const sdf = toSdf({ width: 10, height: 10, alpha: new Uint8Array(100).fill(255) }, 4, 8);
  const at = (x, y) => sdf.alpha[y * sdf.width + x];

  it('adds the buffer on every side', () => {
    expect([sdf.width, sdf.height]).toEqual([18, 18]);
  });

  it('puts the edge at alpha 0.75 and falls by 1/radius per texel', () => {
    // Texel centres half a texel inside and outside the edge at x = 4.
    expect((at(4, 9) + at(3, 9)) / 2).toBeCloseTo(0.75 * 255, 0);
    expect(at(3, 9) - at(2, 9)).toBeCloseTo(255 / 8, -0.5);
    expect(at(9, 9)).toBe(255);
  });
});

describe('buildSprite', () => {
  const icons = readIcons().filter(({ id }) => ['maki-cafe', 'temaki-post_box', 'temaki-milestone'].includes(id));
  beforeAll(() => initRenderer());

  for (const pixelRatio of [1, 2]) {
    it(`lays out SDF images at pixel ratio ${pixelRatio}`, () => {
      const { json, png } = buildSprite(icons, pixelRatio);
      const sheet = decode(png);
      expect(Object.keys(json)).toEqual(['maki-cafe', 'temaki-milestone', 'temaki-post_box']);
      const boxes = Object.values(json);
      for (const { x, y, width, height, pixelRatio: ratio, sdf } of boxes) {
        expect(ratio).toBe(pixelRatio);
        expect(sdf).toBe(true);
        expect(height).toBe((ICON_SIZE + 2 * SDF_BUFFER) * pixelRatio);
        expect(width).toBeLessThanOrEqual(height);
        expect(x + width).toBeLessThanOrEqual(sheet.width);
        expect(y + height).toBeLessThanOrEqual(sheet.height);
      }
      // No two images overlap.
      for (const a of boxes) {
        for (const b of boxes) {
          if (a === b) continue;
          const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
          expect(apart).toBe(true);
        }
      }
      // The cup of maki-cafe reaches well inside the edge.
      const cafe = json['maki-cafe'];
      let max = 0;
      for (let y = cafe.y; y < cafe.y + cafe.height; y++) {
        for (let x = cafe.x; x < cafe.x + cafe.width; x++) {
          max = Math.max(max, sheet.data[(y * sheet.width + x) * sheet.channels + sheet.channels - 1]);
        }
      }
      expect(max).toBeGreaterThan(0.8 * 255);
    });
  }
});

describe('the sprite and edits.pmtiles', () => {
  // One edit of every icon in the z2 tiles of the 2026-11-23 planet's
  // edits.pmtiles, drawn into one tile (src/lib/data/testdata/).
  const tile = new VectorTile(
    new PbfReader(readFileSync(new URL('../src/lib/data/testdata/edits-icons.mvt', import.meta.url))),
  );
  const layer = tile.layers.edits;
  const used = new Set();
  for (let i = 0; i < layer.length; i++) used.add(layer.feature(i).properties.icon);
  used.delete('');

  it('has an image for every icon in use', () => {
    expect(used.size).toBeGreaterThan(100);
    const ids = new Set(readIcons().map((icon) => icon.id));
    expect([...used].filter((icon) => !ids.has(icon))).toEqual([]);
  });
});
