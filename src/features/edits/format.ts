// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { appLanguage, DEFAULT_LANGUAGE } from '../../lib/language.ts';

const formats = new Map<string, Intl.NumberFormat>();

function formatUnit(value: number, unit: 'meter' | 'kilometer', digits: number, language: string): string {
  const key = `${language} ${unit} ${digits}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(language, {
      style: 'unit',
      unit,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    formats.set(key, format);
  }
  return format.format(value);
}

// A distance such as "157 m" or "1.5 km", as `language` writes it: "1,5 km"
// in German, "157 מ׳" in Hebrew. That should be the language of the
// sentence around it, so it is English for the sentences that can't be
// translated yet. For a message of en.yaml, give t() a function, since the
// message may be shown in English for want of a translation:
//
//   t('some.id', { distance: (language) => formatMeters(m, language) })
export function formatMeters(m: number, language: string = DEFAULT_LANGUAGE): string {
  if (Math.round(m) < 1000) return formatUnit(m, 'meter', 0, language);
  return formatUnit(m / 1000, 'kilometer', m < 10000 ? 1 : 0, language);
}

// "Nov 28" for "2026-11-28", in the interface language.
export function formatDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString(appLanguage(), { day: 'numeric', month: 'short', timeZone: 'UTC' });
}
