// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Numbers and dates on the metrics dashboard, in the interface language.

import { appLanguage, formatNumber } from '../../lib/language.ts';

// Formats are costly to make, so each is kept.
const numbers = new Map<string, Intl.NumberFormat>();

function number(options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const id = `${appLanguage()} ${JSON.stringify(options)}`;
  let format = numbers.get(id);
  if (!format) numbers.set(id, (format = new Intl.NumberFormat(appLanguage(), options)));
  return format;
}

// A count in a table: "57,452", or "3.13M" from a hundred thousand on.
export function formatCount(n: number): string {
  return n < 1e5 ? formatNumber(n) : number({ notation: 'compact', maximumSignificantDigits: 3 }).format(n);
}

// A count on an axis: "0", "500", "20K", "1.5M".
export function formatTick(n: number): string {
  return n < 1e4 ? formatNumber(n) : number({ notation: 'compact', maximumFractionDigits: 2 }).format(n);
}

// A share from 0 to 1, as "51.0%"; a dash if there is none.
export function formatShare(share: number | null, digits = 1): string {
  if (share === null) return '–';
  return number({ style: 'percent', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(share);
}

// The same without the sign, for a column headed by it: "51.0".
export function formatPercent(share: number | null): string {
  if (share === null) return '–';
  return number({ minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(100 * share);
}

// A change of a share, in percentage points: "+6.0", "−0.3", "0.0".
export function formatPoints(delta: number | null): string {
  if (delta === null) return '–';
  const format = number({ minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero' });
  return format.format(100 * delta).replace('-', '−');
}

// Like the rest of the app, English dates are written the British way.
const dates = new Map<string, Intl.DateTimeFormat>();

function date(iso: string, options: Intl.DateTimeFormatOptions): string {
  const language = appLanguage() === 'en' ? 'en-GB' : appLanguage();
  const id = `${language} ${JSON.stringify(options)}`;
  let format = dates.get(id);
  if (!format) dates.set(id, (format = new Intl.DateTimeFormat(language, { ...options, timeZone: 'UTC' })));
  return format.format(new Date(`${iso}T00:00:00Z`));
}

// "30 Dec 2026"
export const formatDay = (iso: string) => date(iso, { day: 'numeric', month: 'short', year: 'numeric' });
// "30 Dec"
export const formatShortDay = (iso: string) => date(iso, { day: 'numeric', month: 'short' });
// "Feb"
export const formatMonth = (iso: string) => date(iso, { month: 'short' });
// "2028"
export const formatYear = (iso: string) => date(iso, { year: 'numeric' });
