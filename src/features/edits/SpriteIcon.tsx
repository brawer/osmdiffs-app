// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// An icon of the edits sprite (osmdiffs-app#53) outside the map, such as
// in the edit panel's title. The sprite holds signed distance fields, not
// pictures, so the icon is drawn onto a canvas: every texel whose distance
// is past the edge (alpha 0.75, as in scripts/sprite.mjs) is filled with
// the colour, with a texel of smoothing for the edge. That reuses the
// sprite the map has loaded already, rather than shipping the SVGs too.

import { useEffect, useRef } from 'react';

interface SpriteImage {
  x: number;
  y: number;
  width: number;
  height: number;
  pixelRatio: number;
}

interface Sprite {
  index: Record<string, SpriteImage>;
  image: HTMLImageElement;
}

const SPRITE_URL = '/sprites/edits@2x';
let sprite: Promise<Sprite> | null = null;

function loadSprite(): Promise<Sprite> {
  sprite ??= (async () => {
    const res = await fetch(`${SPRITE_URL}.json`);
    if (!res.ok) throw new Error(`GET ${SPRITE_URL}.json: ${res.status}`);
    const index = (await res.json()) as Record<string, SpriteImage>;
    const image = new Image();
    image.src = `${SPRITE_URL}.png`;
    await image.decode();
    return { index, image };
  })().catch((err: unknown) => {
    sprite = null;
    throw err;
  });
  return sprite;
}

// The SDF's edge, and how far alpha falls per texel of the @2x sheet.
const EDGE = 0.75 * 255;
const STEP = 255 / 8 / 2;

function parseColor(color: string): [number, number, number] {
  const m = color.trim().match(/^#([0-9a-f]{6})$/i);
  if (!m) return [255, 255, 255];
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

interface SpriteIconProps {
  icon: string;
  // A #rrggbb colour.
  color: string;
  // In CSS pixels.
  size: number;
}

export default function SpriteIcon({ icon, color, size }: SpriteIconProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let stale = false;
    loadSprite().then(
      ({ index, image }) => {
        const canvas = ref.current;
        const box = index[icon];
        const ctx = canvas?.getContext('2d', { willReadFrequently: true });
        if (stale || !canvas || !ctx) return;
        const ratio = window.devicePixelRatio || 1;
        canvas.width = Math.round(size * ratio);
        canvas.height = Math.round(size * ratio);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        if (!box) return;
        // The distance field, scaled so the icon fills the canvas; the
        // field's buffer around it is mostly empty.
        const scale = canvas.width / Math.max(box.width, box.height);
        const w = box.width * scale;
        const h = box.height * scale;
        ctx.drawImage(image, box.x, box.y, box.width, box.height, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const [r, g, b] = parseColor(color);
        const d = pixels.data;
        for (let i = 0; i < d.length; i += 4) {
          const t = Math.min(1, Math.max(0, (d[i + 3]! - EDGE) / (STEP / scale) + 0.5));
          d[i] = r;
          d[i + 1] = g;
          d[i + 2] = b;
          d[i + 3] = Math.round(255 * t);
        }
        ctx.putImageData(pixels, 0, 0);
      },
      (err: unknown) => console.warn('Failed to load the icon sprite:', err),
    );
    return () => {
      stale = true;
    };
  }, [icon, color, size]);
  return <canvas ref={ref} className="sprite-icon" style={{ width: size, height: size }} aria-hidden="true" />;
}
