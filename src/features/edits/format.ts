// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

export function formatMeters(m: number): string {
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
}

// "amavita.ch" and "/de/apotheke/zuerich-bahnhofstrasse" from a URL.
export function splitUrl(url: string): { domain: string; rest: string } {
  try {
    const u = new URL(url);
    return { domain: u.hostname.replace(/^www\./, ''), rest: `${u.hostname.replace(/^www\./, '')}${u.pathname}${u.search}` };
  } catch {
    return { domain: url, rest: url };
  }
}

