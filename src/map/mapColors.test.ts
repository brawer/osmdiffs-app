// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import { fade } from './mapColors.ts';

describe('fade', () => {
  it('blends a colour into the background', () => {
    expect(fade('#ff0000', '#ffffff', 0.3)).toBe('#ffb3b3');
    expect(fade('#000', '#ffffff', 1)).toBe('#000000');
    expect(fade('rgb(1, 2, 3)', '#ffffff')).toBe('rgb(1, 2, 3)');
  });
});
