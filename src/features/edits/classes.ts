// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// How each kind of place (edits.pmtiles' `class`) is named and coloured in
// the interface. The colours are the theme's --class-* tokens, the same
// ones the map paints.

import type { ClassKey } from '../../lib/data/editsTiles.ts';
import { t } from '../../lib/messages.ts';

// The name of a kind of place, in the interface language; the English
// names are the class.* messages in src/locales/en.yaml.
export function classLabel(key: ClassKey): string {
  return t(`class.${key}`);
}

export function classToken(key: ClassKey): string {
  return `var(--class-${key})`;
}

// The text colour on a fill of classToken(key): --edit-paper, or dark ink
// where that has too little contrast (see theme.css).
export function classInkToken(key: ClassKey): string {
  return `var(--class-${key}-ink, var(--edit-paper))`;
}

// The panel's accent for a kind of place, and the text on it, as custom
// properties for a style attribute.
export function classAccent(key: ClassKey): Record<'--line-accent' | '--line-accent-ink', string> {
  return { '--line-accent': classToken(key), '--line-accent-ink': classInkToken(key) };
}
