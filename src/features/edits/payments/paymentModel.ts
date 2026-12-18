// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The model of the contact card's Payment group (PaymentGroup): which of
// a place's tags it shows, as what, and in which order. A payment
// method's tag has three states: accepted (payment:visa=yes), not
// accepted (=no), and unknown, which is no tag. Values other than no,
// such as `only` or `limited`, count as accepted, and stay as they are
// unless the mapper changes them.

import { CATEGORIES, METHODS, OTHERS, byPriority, isMethodKey, keyOf, methodOfKey, offered, type Method } from './methods.ts';

export const OTHERS_KEY = 'payment:others';
export const NONE_KEY = 'payment:none';

export type State = 'yes' | 'no' | 'unknown';

// The keys that the Payment group shows: one per method, and the two
// that say something about all methods. Modifiers such as
// payment:cash:denominations stay plain lines among the place's other
// tags.
export function isPaymentKey(key: string): boolean {
  return isMethodKey(key) || key === OTHERS_KEY || key === NONE_KEY;
}

export function stateOf(value: string | null | undefined): State {
  if (value === undefined || value === null) return 'unknown';
  return value === 'no' ? 'no' : 'yes';
}

// The value that a state writes.
export function valueOfState(state: State): string | null {
  return state === 'unknown' ? null : state;
}

// The next state on a tap: accepted, not accepted, unknown.
export function nextState(state: State): State {
  return state === 'yes' ? 'no' : state === 'no' ? 'unknown' : 'yes';
}

export type Values = Readonly<Record<string, string | null>>;

// The place's country, from its address, for the methods that people
// use there; undefined if the address doesn't say.
export function countryOf(tags: readonly Readonly<Record<string, string | undefined>>[]): string | undefined {
  for (const t of tags) {
    const country = t['addr:country']?.trim().toUpperCase();
    if (country && /^[A-Z]{2}$/.test(country)) return country;
  }
  return undefined;
}

export function isFuelStation(tags: readonly Readonly<Record<string, string | undefined>>[]): boolean {
  return tags.some((t) => t.amenity === 'fuel');
}

// `payment:x=only` says that x is the only method: x=yes and
// payment:others=no, which is what the editor writes once it opens,
// unless payment:others already says something.
export function withoutOnly(values: Values): Record<string, string | null> {
  const out: Record<string, string | null> = { ...values };
  let only = false;
  for (const [key, value] of Object.entries(values)) {
    if (value === 'only' && isMethodKey(key)) {
      out[key] = 'yes';
      only = true;
    }
  }
  if (only && (values[OTHERS_KEY] ?? null) === null) out[OTHERS_KEY] = 'no';
  return out;
}

// ---------------------------------------------------------------------
// At rest: a grid of the methods that the place has a value for.

export type RestCell =
  | { kind: 'method'; key: string; method: Method; state: 'yes' | 'no' }
  // Tags that the config doesn't know, as one cell, however many.
  | { kind: 'unknown'; keys: string[] }
  // payment:others=no.
  | { kind: 'nothing-else' }
  // The deprecated payment:none.
  | { kind: 'none' }
  // No payment tags at all.
  | { kind: 'empty' };

const CATEGORY_ORDER = new Map(CATEGORIES.map((c, i) => [c.id, i]));

// Methods by kind, then by their order in the country.
function methodOrder(country: string | undefined) {
  const within = byPriority(country);
  return (a: Method, b: Method) =>
    (CATEGORY_ORDER.get(a.category) ?? 99) - (CATEGORY_ORDER.get(b.category) ?? 99) || within(a, b);
}

export function restCells(values: Values, country: string | undefined): RestCell[] {
  const known: { key: string; method: Method; state: 'yes' | 'no' }[] = [];
  const unknown: string[] = [];
  for (const [key, value] of Object.entries(values)) {
    if (value === null || !isMethodKey(key)) continue;
    const method = methodOfKey(key);
    const state = stateOf(value) as 'yes' | 'no';
    if (method) known.push({ key, method, state });
    else unknown.push(key);
  }
  const order = methodOrder(country);
  known.sort((a, b) => order(a.method, b.method) || a.key.localeCompare(b.key));
  const cells: RestCell[] = known.map((k) => ({ kind: 'method', ...k }));
  if (unknown.length) cells.push({ kind: 'unknown', keys: unknown.sort() });
  if ((values[NONE_KEY] ?? null) !== null && values[NONE_KEY] !== 'no') cells.push({ kind: 'none' });
  if (values[OTHERS_KEY] === 'no') cells.push({ kind: 'nothing-else' });
  return cells.length ? cells : [{ kind: 'empty' }];
}

// ---------------------------------------------------------------------
// The editor: a section for each kind, with the country's most-used
// methods and every method the place has a value for.

// The kinds that every place shows; fuel cards too for fuel stations.
const ALWAYS = ['cash', 'generic_cards', 'card_network', 'mobile_wallet'];
export const FUEL = 'fuel_cards';

// How many of a kind's methods to show: one row.
export const PER_SECTION = 5;

export interface Cell {
  // The tag's key: the spelling the place has, else payment:<id>.
  key: string;
  // Undefined for a key that the config doesn't know.
  method?: Method;
}

export interface Section {
  // A category's id, or OTHERS.
  id: string;
  cells: Cell[];
}

export interface SectionInput {
  country: string | undefined;
  fuel: boolean;
  // The keys that have a value, or that the mapper added; fixed while
  // the editor is open, so that cells don't move as they change.
  present: readonly string[];
  // Kinds that the mapper added from search.
  kinds: readonly string[];
}

export function sections({ country, fuel, present, kinds }: SectionInput): Section[] {
  // The present keys by method, in the spelling the place has.
  const keyOfMethod = new Map<string, string>();
  const others: string[] = [];
  for (const key of present) {
    if (!isMethodKey(key)) continue;
    const method = methodOfKey(key);
    if (!method) others.push(key);
    else if (!keyOfMethod.has(method.id)) keyOfMethod.set(method.id, key);
  }
  const shown = new Set([...ALWAYS, ...(fuel ? [FUEL] : []), ...kinds]);
  for (const id of keyOfMethod.keys()) {
    const method = METHODS.find((m) => m.id === id);
    if (method) shown.add(method.category);
  }
  const order = byPriority(country);
  const result: Section[] = [];
  for (const category of CATEGORIES) {
    if (!shown.has(category.id)) continue;
    const top = offered(category.id, country).slice(0, PER_SECTION);
    const extra = METHODS.filter((m) => m.category === category.id && keyOfMethod.has(m.id) && !top.includes(m));
    const methods = [...top, ...extra.sort(order)];
    if (methods.length === 0) continue;
    result.push({
      id: category.id,
      cells: methods.map((m) => ({ key: keyOfMethod.get(m.id) ?? keyOf(m.id), method: m })),
    });
  }
  if (others.length) result.push({ id: OTHERS, cells: [...new Set(others)].sort().map((key) => ({ key })) });
  return result;
}

// The kinds that the editor doesn't show yet, for search to offer, each
// with a few of its methods as examples.
export function hiddenKinds(
  shown: readonly Section[],
  country: string | undefined,
): { id: string; examples: Method[] }[] {
  const ids = new Set(shown.map((s) => s.id));
  return CATEGORIES.filter((c) => !ids.has(c.id))
    .map((c) => ({ id: c.id, examples: offered(c.id, country).slice(0, 3) }))
    .filter((k) => k.examples.length > 0);
}
