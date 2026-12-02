// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// What to call a key of edits-by-key.zip, and its edits by action.

import type { KeyEntry, KeyKind } from '../../lib/data/editsByKey.ts';

// A Wikidata ID's name from the index, or else the ID; a spider's name.
export function keyLabel(kind: KeyKind, key: string, entry: KeyEntry | undefined): string {
  return kind === 'wikidata' ? (entry?.name ?? key) : key;
}

const numberFormat = new Intl.NumberFormat();

// "12 changes", "1 new place".
export function actionCount(action: string, n: number): string {
  const count = numberFormat.format(n);
  switch (action) {
    case 'modify':
      return `${count} ${n === 1 ? 'change' : 'changes'}`;
    case 'create':
      return `${count} new ${n === 1 ? 'place' : 'places'}`;
    case 'delete':
      return `${count} ${n === 1 ? 'removal' : 'removals'}`;
    default:
      return `${count} ${action.replaceAll('_', ' ')}`;
  }
}
