// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Builds the MapLibre sprite for the edits layer (issue #53) from the
// Maki and Temaki icon sets, pinned in package.json's devDependencies.
// Image ids are the icon names that edits.pmtiles carries in its `icon`
// property, with the set as a prefix: `maki-cafe`, `temaki-post_box`.
//
// Every icon becomes a signed distance field (`sdf: true`), so that the
// style can colour it freely, by action or for dark mode, and draw a halo.
// The encoding is the one MapLibre's symbol shader expects: the edge of
// the shape sits at alpha 0.75 (its 6/8 cutoff), and alpha drops by 1/8
// for every CSS pixel away from the edge. At pixel ratio 2 a CSS pixel is
// two texels, so the distance range and the buffer around each icon scale
// with the ratio, and a halo of the same width looks the same on both.
//
// We draw the SVGs with resvg (WebAssembly, so nothing native to install)
// and compute the distance field ourselves, with the same Felzenszwalb
// distance transform that MapLibre's own TinySDF uses for glyphs. Tools
// such as spreet would need a Rust binary in CI, and @basemaps/sprites has
// no SDF output.

import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { encode } from 'fast-png';
import potpack from 'potpack';
import { initWasm, Resvg } from '@resvg/resvg-wasm';

const require = createRequire(import.meta.url);

// The sets, by the prefix their ids carry in edits.pmtiles. Maki icons
// are 15×15. Most Temaki icons are too, but a few have a 48×48, 50×50 or
// 100×100 viewBox; we scale each icon so its longer side is ICON_SIZE.
export const ICON_SETS = [
  { prefix: 'maki-', dir: join(dirname(require.resolve('@mapbox/maki/package.json')), 'icons') },
  { prefix: 'temaki-', dir: join(dirname(require.resolve('@rapideditor/temaki/package.json')), 'icons') },
];

export const ICON_SIZE = 15; // CSS pixels, at icon-size 1
export const SDF_BUFFER = 3; // CSS pixels of distance field around each icon
export const SDF_RADIUS = 8; // CSS pixels from the edge to alpha 0 (or 1)
export const SDF_CUTOFF = 0.25; // 1 - 0.75, where the edge sits
const PADDING = 1; // texels between images in the sheet, against bleeding

/** All icons of all sets, as [{ id, svg }], sorted by id. */
export function readIcons(sets = ICON_SETS) {
  const icons = [];
  for (const { prefix, dir } of sets) {
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.svg')) continue;
      icons.push({ id: prefix + file.slice(0, -'.svg'.length), svg: readFileSync(join(dir, file), 'utf-8') });
    }
  }
  icons.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return icons;
}

let wasmReady;

/** Loads resvg's WebAssembly module, once. */
export function initRenderer() {
  wasmReady ??= initWasm(readFileSync(require.resolve('@resvg/resvg-wasm/index_bg.wasm')));
  return wasmReady;
}

/**
 * Draws one SVG so that its longer side is `size` texels, and returns its
 * coverage as { width, height, alpha }, where alpha holds one byte per
 * texel. The icons are single-colour shapes, so coverage is all we need.
 */
function rasterize(svg, size) {
  const natural = new Resvg(svg);
  const zoom = size / Math.max(natural.width, natural.height);
  natural.free();
  const resvg = new Resvg(svg, { fitTo: { mode: 'zoom', value: zoom } });
  const image = resvg.render();
  const { width, height, pixels } = image;
  const alpha = new Uint8Array(width * height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = pixels[4 * i + 3];
  image.free();
  resvg.free();
  return { width, height, alpha };
}

const INF = 1e20;

/**
 * Turns coverage into a signed distance field with `buffer` texels added
 * on every side. Returns { width, height, alpha } like rasterize().
 * Partly covered texels count as lying partway to the edge, as in TinySDF.
 */
export function toSdf({ width: w, height: h, alpha }, buffer, radius, cutoff = SDF_CUTOFF) {
  const width = w + 2 * buffer;
  const height = h + 2 * buffer;
  const n = width * height;
  const outer = new Float64Array(n).fill(INF);
  const inner = new Float64Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = alpha[y * w + x] / 255;
      if (a === 0) continue;
      const j = (y + buffer) * width + x + buffer;
      if (a === 1) {
        outer[j] = 0;
        inner[j] = INF;
      } else {
        const d = 0.5 - a;
        outer[j] = d > 0 ? d * d : 0;
        inner[j] = d < 0 ? d * d : 0;
      }
    }
  }
  const size = Math.max(width, height);
  const f = new Float64Array(size);
  const z = new Float64Array(size + 1);
  const v = new Uint16Array(size);
  edt(outer, width, height, f, v, z);
  edt(inner, width, height, f, v, z);
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const d = Math.sqrt(outer[i]) - Math.sqrt(inner[i]);
    out[i] = Math.max(0, Math.min(255, Math.round(255 - 255 * (d / radius + cutoff))));
  }
  return { width, height, alpha: out };
}

// Squared Euclidean distance transform of a 2D grid, in place, after
// Felzenszwalb and Huttenlocher, "Distance Transforms of Sampled
// Functions" (2012): one 1D pass down every column, then along every row.
function edt(grid, width, height, f, v, z) {
  for (let x = 0; x < width; x++) edt1d(grid, x, width, height, f, v, z);
  for (let y = 0; y < height; y++) edt1d(grid, y * width, 1, width, f, v, z);
}

function edt1d(grid, offset, stride, length, f, v, z) {
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  f[0] = grid[offset];
  for (let q = 1, k = 0; q < length; q++) {
    f[q] = grid[offset + q * stride];
    const q2 = q * q;
    let s;
    do {
      const r = v[k];
      s = (f[q] - f[r] + q2 - r * r) / (q - r) / 2;
    } while (s <= z[k] && --k > -1);
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  for (let q = 0, k = 0; q < length; q++) {
    while (z[k + 1] < q) k++;
    const r = v[k];
    const qr = q - r;
    grid[offset + q * stride] = f[r] + qr * qr;
  }
}

/**
 * Builds the sprite sheet for one pixel ratio. Returns { json, png }:
 * the MapLibre sprite index (an object keyed by image id) and the
 * encoded PNG. Call initRenderer() first.
 */
export function buildSprite(icons, pixelRatio) {
  const images = icons.map(({ id, svg }) => {
    let sdf;
    try {
      sdf = toSdf(rasterize(svg, ICON_SIZE * pixelRatio), SDF_BUFFER * pixelRatio, SDF_RADIUS * pixelRatio);
    } catch (err) {
      throw new Error(`cannot draw icon ${id}: ${err.message}`, { cause: err });
    }
    return { id, sdf, w: sdf.width + PADDING, h: sdf.height + PADDING, x: 0, y: 0 };
  });
  // potpack sorts its input in place; keep our id order for the index.
  const { w, h } = potpack([...images]);
  const width = Math.ceil(w);
  const height = Math.ceil(h);
  const data = new Uint8Array(width * height * 2);
  const json = {};
  for (const { id, sdf, x, y } of images) {
    for (let row = 0; row < sdf.height; row++) {
      for (let col = 0; col < sdf.width; col++) {
        // Black, with the distance in alpha: MapLibre reads only alpha
        // for SDF images and tints them with icon-color. Grey plus alpha
        // makes a smaller PNG than RGBA; browsers decode either.
        data[((y + row) * width + x + col) * 2 + 1] = sdf.alpha[row * sdf.width + col];
      }
    }
    json[id] = { x, y, width: sdf.width, height: sdf.height, pixelRatio, sdf: true };
  }
  return { json, png: encode({ width, height, data, channels: 2, depth: 8 }, { zlib: { level: 9 } }) };
}
