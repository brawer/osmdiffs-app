// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import { parseExperiments } from './experiments.ts';

describe('parseExperiments', () => {
  it('reads x=', () => {
    expect(parseExperiments('?x=card')).toEqual(['card']);
    expect(parseExperiments('?sel=edit/1/2/3&x=foo,card')).toEqual(['card']);
  });

  it('is empty without x=', () => {
    expect(parseExperiments('')).toEqual([]);
    expect(parseExperiments('?x=')).toEqual([]);
    expect(parseExperiments('?x=nope')).toEqual([]);
  });
});
