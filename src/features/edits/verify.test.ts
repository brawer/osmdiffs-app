// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isVerified, markVerified, preferredEditor, setPreferredEditor } from './verify.ts';

function fakeStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, v),
  };
}

describe('verify', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', fakeStorage());
    vi.stubGlobal('sessionStorage', fakeStorage());
  });

  it('opens iD until JOSM is picked', () => {
    expect(preferredEditor()).toBe('id');
    setPreferredEditor('josm');
    expect(preferredEditor()).toBe('josm');
  });

  it('remembers verified edits', () => {
    expect(isVerified('a')).toBe(false);
    markVerified('a');
    markVerified('b');
    markVerified('a');
    expect(isVerified('a')).toBe(true);
    expect(isVerified('b')).toBe(true);
    expect(isVerified('c')).toBe(false);
  });

  it('works without storage', () => {
    vi.stubGlobal('localStorage', undefined);
    vi.stubGlobal('sessionStorage', undefined);
    markVerified('a');
    expect(isVerified('a')).toBe(false);
    expect(preferredEditor()).toBe('id');
  });
});
