// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// How each kind of place (edits.pmtiles' `class`) is named and coloured in
// the interface. The colours are the theme's --class-* tokens, the same
// ones the map paints.

import type { ClassKey } from '../../lib/data/editsTiles.ts';

export const CLASS_LABELS: Record<ClassKey, string> = {
  shopping: 'Shopping',
  services: 'Services',
  food: 'Food & drink',
  infrastructure: 'Infrastructure',
  health: 'Health',
  leisure: 'Leisure',
  lodging: 'Lodging',
  tree: 'Trees',
  other: 'Other',
};

export function classToken(key: ClassKey): string {
  return `var(--class-${key})`;
}
