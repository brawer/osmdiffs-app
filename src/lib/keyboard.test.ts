// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import { viewportInsets } from './keyboard.ts';

describe('viewportInsets', () => {
  it('is zero without a keyboard', () => {
    expect(viewportInsets({ height: 844, offsetTop: 0, scale: 1 }, 844)).toEqual({ top: 0, bottom: 0 });
  });

  it('leaves out a keyboard laid over the page', () => {
    expect(viewportInsets({ height: 508, offsetTop: 0, scale: 1 }, 844)).toEqual({ top: 0, bottom: 336 });
  });

  it('follows a page that Safari scrolled up', () => {
    expect(viewportInsets({ height: 508, offsetTop: 120, scale: 1 }, 844)).toEqual({ top: 120, bottom: 216 });
  });

  it('is zero while the page is pinch-zoomed', () => {
    expect(viewportInsets({ height: 300, offsetTop: 200, scale: 2 }, 844)).toEqual({ top: 0, bottom: 0 });
  });
});
