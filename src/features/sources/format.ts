// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Dates on the Sources page and in the data line, always in UTC so that
// a build's date is the same everywhere.

import { versionDate } from '../../lib/data/bom.ts';

const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const longDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const dateTime = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
});

// "23 Nov"
export const formatShortDate = (date: Date) => shortDate.format(date);
// "23 Nov 2026"
export const formatDate = (date: Date) => longDate.format(date);
// "23 Nov 2026, 01:00"
export const formatDateTime = (date: Date) => dateTime.format(date);

// A version that is a date is shown as one; others as they are.
export function formatVersion(version: string): string {
  const date = versionDate(version);
  return date ? formatDate(date) : version;
}

// "today", "1 day old", "9 days old"
export function formatAge(days: number): string {
  if (days === 0) return 'from today';
  return days === 1 ? '1 day old' : `${days} days old`;
}

// "5 weeks", for ages past STALE_DAYS.
export function formatWeeks(days: number): string {
  return `${Math.floor(days / 7)} weeks`;
}
