// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// What the status box at the top of a no-edit panel says: green when
// OpenStreetMap already agrees, yellow for why a place led to no edit,
// red when OpenStreetMap changed after the pipeline ran, so this run's
// verdict may be stale.

import type { ContextRecord } from '../../lib/data/editsTiles.ts';
import type { OsmElementState } from '../conflation/useOsmElement.ts';
import { noEditReason } from './words.ts';

export type StatusLevel = 'ok' | 'warning' | 'error';

export interface StatusLine {
  level: StatusLevel;
  title: string;
  text?: string;
}

export function contextStatus(record: ContextRecord, osm: OsmElementState): StatusLine[] {
  const lines: StatusLine[] = [];
  const then = record.osm?.version;
  if (record.osm && osm.status === 'deleted') {
    lines.push({ level: 'error', title: 'Deleted from OpenStreetMap since this run' });
  } else if (record.osm && osm.status === 'found' && then !== undefined && osm.version !== then) {
    lines.push({
      level: 'error',
      title: 'Edited on OpenStreetMap since this run',
      text: `Version ${then} then, ${osm.version} now, so some differences may already be fixed.`,
    });
  }
  const matched = record.kind === 'matched';
  if (matched && (record.reason === 'no_change' || record.reason === '')) {
    if (lines.length === 0) {
      lines.push({
        level: 'ok',
        title: 'No significant changes',
        text: 'OpenStreetMap already agrees, or the differences are ones we don’t suggest edits for.',
      });
    }
  } else {
    const line: StatusLine = { level: 'warning', title: matched ? 'No edit' : 'Not suggested as a new place' };
    if (record.reason) line.text = noEditReason(record.reason);
    lines.push(line);
  }
  return lines;
}
