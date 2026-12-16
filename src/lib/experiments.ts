// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Experiments: new ways of showing things that the app tries out beside
// the current ones, before they become the default. One turns on with
// `x=` in the URL, such as `?x=card`; several are comma-separated. The
// app keeps `x=` on every URL it writes, so that the experiment stays on
// while one moves about, and a link copied from the address bar shares it.
//
// - card: the tag sheet as a contact card, in groups with icons, one
//   value per line, and a yellow outline where a person needs to decide
//   (ContactCard).

export type Experiment = 'card';

const KNOWN: ReadonlySet<string> = new Set<Experiment>(['card']);

// The experiments a URL's query turns on, in a fixed order; unknown
// names are dropped.
export function parseExperiments(search: string): Experiment[] {
  const value = new URLSearchParams(search).get('x') ?? '';
  const names = new Set(value.split(',').map((s) => s.trim()));
  return [...KNOWN].filter((name): name is Experiment => names.has(name));
}

const active: readonly Experiment[] = typeof window === 'undefined' ? [] : parseExperiments(window.location.search);

// The experiments turned on when the page loaded.
export function activeExperiments(): readonly Experiment[] {
  return active;
}

export function hasExperiment(name: Experiment): boolean {
  return active.includes(name);
}
