// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Names of the state, city and neighbourhood of an address in the
// interface language, from Wikidata, where the pipeline's data has none in
// that language. Until Wikidata has answered, or if it doesn't, the names
// stay as the data has them.

import type { AddressContext, AddressUnit } from '../../lib/data/editsTiles.ts';
import { knownName } from '../../lib/data/wikidata.ts';
import { appLanguage, nameIn } from '../../lib/language.ts';

const UNITS = ['state', 'city', 'neighbourhood'] as const;

// Whether most people in a country write the interface language.
function isLocalLanguage(country: string | undefined): boolean {
  if (!country) return false;
  try {
    return new Intl.Locale(`und-${country}`).maximize().language === new Intl.Locale(appLanguage()).language;
  } catch {
    return false;
  }
}

// Whether to look for a unit's name. Not if its local name is most likely
// in the interface language already: Wikidata's may differ from what
// addresses say, such as "New York City" for "New York".
function lacksName({ names, tag, wikidata }: AddressUnit, isState: boolean, country: string | undefined): boolean {
  if (!wikidata || nameIn(names) !== undefined) return false;
  // A state's tag may be a code, such as ZH.
  const hasLocalName = Object.keys(names).length > 0 || (!isState && tag?.value !== undefined);
  return !(hasLocalName && isLocalLanguage(country));
}

// The Wikidata IDs of the units to look up.
export function idsToName(context: AddressContext | undefined, country: string | undefined): string[] {
  return UNITS.flatMap((part) => {
    const unit = context?.[part];
    return unit?.wikidata && lacksName(unit, part === 'state', country) ? [unit.wikidata] : [];
  });
}

// The context with the names that Wikidata has given so far.
export function withWikidataNames(
  context: AddressContext | undefined,
  country: string | undefined,
  nameOf: (qid: string) => string | undefined = knownName,
): AddressContext | undefined {
  if (!context) return undefined;
  const named = <T extends AddressUnit>(unit: T | undefined, isState = false): T | undefined => {
    const name = unit?.wikidata && lacksName(unit, isState, country) ? nameOf(unit.wikidata) : undefined;
    return unit && name !== undefined ? { ...unit, names: { ...unit.names, [appLanguage()]: name } } : unit;
  };
  const [state, city, neighbourhood] = [named(context.state, true), named(context.city), named(context.neighbourhood)];
  return { ...context, ...(state && { state }), ...(city && { city }), ...(neighbourhood && { neighbourhood }) };
}
