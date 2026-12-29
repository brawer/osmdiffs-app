// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// A place's address as lines of text, the way people write it in its
// country, from its addr:* tags. What the tags lack of the city, the
// postcode, the neighbourhood and, where OpenStreetMap's addresses usually
// have it, the state comes from the place's location, as the
// pipeline found it (osmdiffs-app#159).
//
// The order of the parts follows Google's libaddressinput
// (https://github.com/google/libaddressinput), and whether the house
// number comes before the street OpenCage's address-formatting templates
// (https://github.com/OpenCageData/address-formatting).

import type { AddressContext, AddressUnit } from '../../lib/data/editsTiles.ts';
import { countryName, nameIn } from '../../lib/language.ts';

type Tags = Readonly<Record<string, string>>;

// The parts of an address. `street` has the house number; `area` is a
// suburb or district that isn't the `neighbourhood`; `county` is shown
// only in Japan.
type Part = 'house' | 'street' | 'unit' | 'neighbourhood' | 'area' | 'postcode' | 'city' | 'county' | 'state' | 'country';

type Parts = Readonly<Partial<Record<Part, string | undefined>>>;

// Lines with parts in braces. The text between two parts is left out if
// either side of it is missing.
type Format = readonly string[];

// An address from the smallest part to the largest, as in most of the
// world.
const smallToLarge = (...rest: string[]): Format => ['{house}', '{street}', '{unit}', ...rest];

const DEFAULT_FORMAT = smallToLarge('{neighbourhood}', '{postcode} {city}', '{area}, {state}, {country}');

const AREA = '{neighbourhood}, {area}';
const UNITED_STATES = smallToLarge(AREA, '{city}, {state} {postcode}', '{country}');
const CITY_STATE_POSTCODE = smallToLarge(AREA, '{city} {state} {postcode}', '{country}');
const LINE_EACH = smallToLarge(AREA, '{city}', '{state}', '{postcode}', '{country}');

const FORMATS: Readonly<Record<string, Format>> = {
  AU: CITY_STATE_POSTCODE,
  BR: smallToLarge(AREA, '{city} - {state}', '{postcode}', '{country}'),
  CA: CITY_STATE_POSTCODE,
  CN: smallToLarge(AREA, '{city}', '{state}, {postcode}', '{country}'),
  CO: smallToLarge(AREA, '{city}, {state}, {postcode}', '{country}'),
  GB: LINE_EACH,
  IE: LINE_EACH,
  IN: smallToLarge(AREA, '{city} {postcode}', '{state}', '{country}'),
  JP: smallToLarge('{neighbourhood}, {area}, {city}, {county}', '{state} {postcode}', '{country}'),
  KR: LINE_EACH,
  MX: smallToLarge(AREA, '{postcode} {city}, {state}', '{country}'),
  MY: smallToLarge(AREA, '{postcode} {city}', '{state}', '{country}'),
  NZ: smallToLarge(AREA, '{city} {postcode}', '{state}', '{country}'),
  PH: smallToLarge('{neighbourhood}, {area}, {city}', '{postcode} {state}', '{country}'),
  PK: smallToLarge(AREA, '{city}-{postcode}', '{state}', '{country}'),
  PR: UNITED_STATES,
  RU: LINE_EACH,
  SG: smallToLarge(AREA, '{city} {postcode}', '{country}'),
  TH: smallToLarge('{neighbourhood}, {area}, {city}', '{state} {postcode}', '{country}'),
  // The mahalle comes before the street. The city is the province, and
  // the district before it goes into addr:district.
  TR: ['{neighbourhood}', ...smallToLarge('{postcode} {area}/{city}', '{state}', '{country}')],
  TW: smallToLarge(AREA, '{city}, {state} {postcode}', '{country}'),
  UA: LINE_EACH,
  US: UNITED_STATES,
  ZA: LINE_EACH,
};

// In East Asia, an address in the local script goes from the largest unit
// to the smallest, and one in Latin letters the other way (FORMATS).
const LOCAL_FORMATS: Readonly<Record<string, Format>> = {
  CN: ['{postcode}', '{state}{city}{neighbourhood}{area}', '{street}', '{house}', '{unit}', '{country}'],
  JP: ['〒{postcode}', '{state}{county}{city}{neighbourhood}{area}{street}', '{house}', '{unit}', '{country}'],
  KR: ['{state} {city} {neighbourhood} {area}', '{street}', '{house}', '{unit}', '{postcode}', '{country}'],
  TW: ['{postcode}', '{state}{city}{neighbourhood}{area}', '{street}', '{house}', '{unit}', '{country}'],
};
const LOCAL_LANGUAGES: Readonly<Record<string, string>> = { CN: 'zh-CN', JP: 'ja', KR: 'ko', TW: 'zh-TW' };
const EAST_ASIAN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const LATIN = /\p{Script=Latin}/u;

// Where the house number comes before the street: "12 Rue de Lyon".
export const NUMBER_FIRST = new Set(
  (
    'AD AE AG AM AU AZ BB BD BF BH BJ BM BN BZ CA CD CG CI CK DJ DM DZ EG FJ FM FR GA GB GH GI GM GN GY HK IE IN IQ ' +
    'JM KE KH KN KY LA LB LK LS LU MA MC MG MH MM MR MS MT MU MV MW MY NA NE NG NR NU NZ OM PG PH PK PR RW SA SC SG ' +
    'SL SN TC TG TH TM TN TO TT TV TZ UG US VG VN YE ZA ZM ZW'
  ).split(' '),
);
// Where a comma goes between the street and the number.
const NUMBER_AFTER_COMMA = new Set(['BR', 'ES', 'KZ', 'RU', 'UA']);

// A piece of a line. Japanese prefectures and cities have readings, in
// hiragana (furigana) and in Latin letters (rōmaji), where OpenStreetMap
// knows them.
export interface Segment {
  text: string;
  reading?: { hira: string; latn?: string };
}

// Fills in a line; empty if it has none of its parts. Pieces without a
// reading are joined.
function fillLine(line: string, parts: Parts, readings: Partial<Record<Part, Segment['reading']>>): Segment[] {
  const out: Segment[] = [];
  const add = (text: string) => {
    const last = out.at(-1);
    if (last && !last.reading) last.text += text;
    else if (text) out.push({ text });
  };
  for (const [, before = '', part] of line.matchAll(/([^{]*)\{(\w+)\}/g)) {
    const value = parts[part as Part];
    if (!value) continue;
    // A line's own start, such as 〒, stays; a separator needs a part
    // before it.
    if (out.length > 0 || line.startsWith(`${before}{${part}}`)) add(before);
    const reading = readings[part as Part];
    if (reading) out.push({ text: value, reading });
    else add(value);
  }
  return out;
}

// What stands for street and number in Japan, where most addresses name
// a district instead of a street, and then the block and the house in it:
// 新田1丁目6-2, or in Latin letters "6-2 Shinden 1-chome". Some mappers put
// a number into addr:neighbourhood; it gets a hyphen like the others.
function japaneseStreet(tags: Tags, local: boolean): string | undefined {
  const [street, place, quarter, neighbourhood, block, house] = [
    'street', 'place', 'quarter', 'neighbourhood', 'block_number', 'housenumber',
  ].map((k) => tags[`addr:${k}`] || undefined);
  const districts = [quarter, neighbourhood, street ?? place].filter((d) => d !== undefined);
  const numbers = [block, house].filter((n) => n !== undefined);
  const number = numbers.join('-');
  if (districts.length === 0) return tags['addr:street_address'] || number || undefined;
  if (!local) return [number, districts.reverse().join(', ')].filter(Boolean).join(' ');
  return [...districts, ...numbers].reduce((a, b) => (/\p{Nd}$/u.test(a) && /^\p{Nd}/u.test(b) ? `${a}-${b}` : a + b));
}

// The country whose way of writing addresses to follow. In a disputed area,
// that is no country's, unless all that claim it write them the same way.
export function layoutCountry({ country, context }: AddressPlace): string | undefined {
  const claims = context?.claims;
  if (!claims?.length) return country;
  const [first, ...others] = claims.map((c) => c.country) as [string, ...string[]];
  const alike = (code: string) =>
    FORMATS[code] === FORMATS[first] &&
    LOCAL_FORMATS[code] === LOCAL_FORMATS[first] &&
    NUMBER_FIRST.has(code) === NUMBER_FIRST.has(first) &&
    NUMBER_AFTER_COMMA.has(code) === NUMBER_AFTER_COMMA.has(first);
  return others.every(alike) ? first : undefined;
}

const words = (text: string) => ` ${text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()} `;

// Whether a street line that is really a longer address, such as
// "Rennweg 48, 8001 Zürich", has one of these after its first comma, so
// that "Washington Street" in Washington doesn't count.
function mentions(street: string, values: readonly (string | undefined)[]): boolean {
  const comma = street.search(/[,，、]/);
  if (comma < 0) return false;
  const rest = words(street.slice(comma + 1));
  return values.some((v) => v !== undefined && rest.includes(words(v)));
}

// The reading of `written`, a name in an address, if it is the unit's own
// name in Japanese. Not so for Tokyo, whose boundary is called 東京 but
// which addresses call 東京都.
function readingOf(written: string | undefined, unit: AddressUnit | undefined): Segment['reading'] {
  const { ja, 'ja-Hira': hira, 'ja-Latn': latn } = unit?.names ?? {};
  if (!written || !hira || written !== ja || written === hira) return undefined;
  return { hira, ...(latn && { latn }) };
}

// What to call the city: in the reader's language, else as OpenStreetMap's
// addresses write it. An address in an East Asian script takes the name in
// that language, `local`, instead, so that it doesn't mix scripts.
function cityName({ names, tag }: AddressUnit, local: string | undefined): string | undefined {
  const name = local === undefined ? nameIn(names) : (tag?.value ?? nameIn(names, local));
  return name ?? tag?.value ?? names.und ?? Object.values(names)[0];
}

// The same for the neighbourhood, but its own name goes before the tag's
// value, which may lack a part that addresses have: in Turkey, "Muratbey
// Merkez" for "Muratbey Merkez Mahallesi".
function neighbourhoodName({ names, tag }: AddressUnit, local: string | undefined): string | undefined {
  const name = local === undefined ? nameIn(names) : (tag?.value ?? nameIn(names, local));
  return name ?? names.und ?? tag?.value ?? Object.values(names)[0];
}

const NEIGHBOURHOOD_KEYS = ['neighbourhood', 'suburb', 'quarter', 'subdistrict', 'townland'].map((k) => `addr:${k}`);

// The tags that go into the lines, besides the neighbourhood's.
const SHOWN_KEYS = new Set(
  [
    'housename', 'street', 'place', 'street_address', 'housenumber', 'unit', 'floor',
    'postcode', 'city', 'suburb', 'district', 'state', 'province', 'country',
  ].map((k) => `addr:${k}`),
);

export interface AddressPlace {
  // Where the place is, by its ISO 3166-1 code; else its addr:country.
  country?: string | undefined;
  context?: AddressContext | undefined;
  // Tags that the card has a line for, though they may have no value: what
  // the mapper has left out isn't filled in again.
  known?: ReadonlySet<string> | undefined;
}

// An address as lines of text, from addr:* tags and what `place` says of
// its location. A full street address from the source stands in for street
// and number only where those are missing. Without any tag, there is no
// address, even if the location is known. In a disputed area, it has no
// country and state, not even from the tags; the editor shows the claims.
export function addressLines(tags: Tags, place: AddressPlace = {}): string[] {
  return formatAddress(tags, place).lines.map((line) => line.map((s) => s.text).join(''));
}

// The same, with the readings of Japanese names, and the language that the
// address is in, if that is the country's own rather than the reader's.
export function formatAddress(tags: Tags, place: AddressPlace = {}): { lines: Segment[][]; lang?: string } {
  const t = (key: string) => tags[`addr:${key}`] || undefined;
  const { context = {}, known } = place;
  const disputed = !!context.claims?.length;
  const country = layoutCountry(place) ?? (disputed ? '' : t('country')) ?? '';
  const lacks = (key: string) => !tags[key] && !known?.has(key);

  const given = Object.keys(tags).filter((k) => k.startsWith('addr:') && tags[k]);
  if (given.length === 0) return { lines: [] };
  // A full address is complete, so it needs nothing from the location.
  if (t('full') !== undefined && !given.some((k) => SHOWN_KEYS.has(k))) return { lines: [[{ text: t('full')! }]] };

  const written = given.flatMap((k) => (k === 'addr:country' ? [] : tags[k])).join(' ');
  const inReadersWords = (context.city && nameIn(context.city.names)) ?? '';
  const local =
    country in LOCAL_FORMATS && (EAST_ASIAN.test(written) || (!LATIN.test(written) && EAST_ASIAN.test(inReadersWords)));
  const language = local ? LOCAL_LANGUAGES[country] : undefined;

  const name = t('street') ?? t('place');
  const number = t('housenumber');
  const street =
    country === 'JP'
      ? japaneseStreet(tags, local)
      : name === undefined
        ? (t('street_address') ?? number)
        : number === undefined
          ? name
          : NUMBER_FIRST.has(country)
            ? `${number} ${name}`
            : `${name}${NUMBER_AFTER_COMMA.has(country) ? ',' : ''} ${number}`;

  // A part of the location, unless the street line has it already.
  const found = (value: string | undefined, unit?: AddressUnit) =>
    value !== undefined && !mentions(street ?? '', [value, unit?.tag?.value, unit?.names.und]) ? value : undefined;

  const { state: stateUnit, city: cityUnit, neighbourhood: unit } = context;
  const city = t('city') ?? (cityUnit && lacks('addr:city') ? found(cityName(cityUnit, language), cityUnit) : undefined);
  const postcode = t('postcode') ?? (lacks('addr:postcode') ? found(context.postcode) : undefined);
  const key = unit && (unit.tag?.key ?? NEIGHBOURHOOD_KEYS.find((k) => !lacks(k)));
  const neighbourhood =
    unit && ((key && tags[key]) || (!key || lacks(key) ? found(neighbourhoodName(unit, language), unit) : undefined));

  const areas = ['addr:suburb', 'addr:district'].filter((k) => k !== key).map((k) => tags[k]);
  // A state goes into the lines the way it goes into its tag.
  const state =
    t('state') ??
    t('province') ??
    (stateUnit?.expected && lacks('addr:state') && lacks('addr:province') ? found(stateUnit.tag?.value, stateUnit) : undefined);
  const parts: Parts = {
    house: t('housename'),
    street,
    unit: [t('unit'), t('floor') !== undefined ? `floor ${t('floor')}` : undefined].filter(Boolean).join(', '),
    neighbourhood,
    county: t('county'),
    area: areas.filter((a) => a && a !== city && a !== neighbourhood).join(local ? '' : ', '),
    postcode,
    city,
    // Berlin, Tokyo or İstanbul are both; once is enough.
    state: !disputed && state !== city ? state : undefined,
    country: !disputed && t('country') !== undefined ? countryName(t('country')!) : undefined,
  };
  const format = (local ? LOCAL_FORMATS[country] : FORMATS[country]) ?? DEFAULT_FORMAT;
  const readings = country === 'JP' && local ? { state: readingOf(parts.state, stateUnit), city: readingOf(city, cityUnit) } : {};
  const lines = format.map((line) => fillLine(line, parts, readings)).filter((line) => line.length > 0);
  return { lines, ...(language && { lang: language }) };
}
