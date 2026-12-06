// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import { toSpiderStats, type BrandCount, type Creates, type SpiderStats, type ValueCount } from './data/spiderStats.ts';
import { describeOffset, flagsFor, isAlwaysOpen, listCountries, type FlagContext } from './flags.ts';

const BINS = [1, 10, 25, 50, 100, 250, 1000];

// A healthy spider of 100 features, all matched close by.
function spider(overrides: Partial<SpiderStats> = {}): SpiderStats {
  return {
    ...toSpiderStats({ spider: 'test' }),
    atpFeatures: 100,
    atpErrors: 0,
    atpSourceFile: null,
    dumpFeatures: 100,
    notForOsm: 0,
    rows: 100,
    same: 100,
    offsetEastM: 1,
    offsetNorthM: -2,
    distanceM: [10, 80, 10, 0, 0, 0, 0, 0],
    chanceSampled: 100,
    chanceMatched: 1,
    openingHoursTopShare: 0.2,
    ...overrides,
  };
}

function brand(overrides: Partial<BrandCount>): BrandCount {
  return {
    country: 'NL',
    wikidataId: 'Q1',
    name: 'Brand',
    atpFeatures: 50,
    same: 50,
    locatedIn: 0,
    missingInOsm: 0,
    osmFeatures: 50,
    deletionCandidates: 0,
    deletionCandidatesByName: 0,
    offsetEastM: 0,
    offsetNorthM: 0,
    bbox: null,
    ...overrides,
  };
}

function value(key: string, overrides: Partial<ValueCount> = {}): ValueCount {
  return { key, atp: 100, unparsed: 0, topValueAtp: 1, ...overrides };
}

const ids = (s: SpiderStats) => flagsFor(s, BINS).map((f) => f.flag.id);

describe('flagsFor', () => {
  it('raises nothing for a healthy spider', () => {
    expect(ids(spider())).toEqual([]);
  });

  it('flags a broken spider', () => {
    expect(ids(spider({ atpErrors: 3, dumpFeatures: 0, rows: 0, same: 0 }))).toContain('broken');
    const [flag] = flagsFor(spider({ atpFeatures: 120 }), BINS);
    expect(flag?.flag.id).toBe('broken');
    expect(flag?.reason).toBe('AllThePlaces reports 120 features, the dump has 100');
  });

  it('flags features without geometry, unlike features without a kind', () => {
    // 60 of 200 in the dump, as in a spider that lost its coordinates.
    const s = spider({ dumpFeatures: 200, atpFeatures: 200, noGeometry: 50, badGeometry: 10, noKind: 0, noMatcher: 40 });
    const [flag] = flagsFor(s, BINS);
    expect(flag?.flag.id).toBe('no-geometry');
    expect(flag?.reason).toBe('25% of features have no geometry; 5% have a geometry that can’t be used');
    expect(flagsFor(spider({ dumpFeatures: 200, atpFeatures: 200, noGeometry: 0, badGeometry: 60 }), BINS)[0]?.reason).toBe(
      '30% of features have a geometry that can’t be used',
    );
    expect(flagsFor(spider({ dumpFeatures: 1000, atpFeatures: 1000, noGeometry: 400, badGeometry: 3 }), BINS)[0]?.reason).toBe(
      '40% of features have no geometry; under 1% have a geometry that can’t be used',
    );
    // Neither a share of 25% or less, nor few features, nor no kind.
    expect(ids(spider({ dumpFeatures: 200, atpFeatures: 200, noGeometry: 50 }))).not.toContain('no-geometry');
    expect(ids(spider({ dumpFeatures: 40, atpFeatures: 40, rows: 21, same: 21, noGeometry: 19 }))).not.toContain('no-geometry');
    expect(ids(spider({ dumpFeatures: 200, atpFeatures: 200, noKind: 100 }))).not.toContain('no-geometry');
  });

  it('flags a shift, like c_and_a 150 m west', () => {
    const [flag] = flagsFor(spider({ offsetEastM: -155, offsetNorthM: 3 }), BINS);
    expect(flag?.flag.id).toBe('shifted');
    expect(flag?.reason).toBe('Matches lie a median 155 m west, 3 m north of OpenStreetMap');
  });

  it('flags a shift in one country only, like hema in the Netherlands', () => {
    const s = spider({ brands: [brand({ country: 'NL', offsetNorthM: 99 }), brand({ country: 'BE' })] });
    const [flag] = flagsFor(s, BINS);
    expect(flag?.flag.id).toBe('shifted');
    expect(flag?.reason).toBe('Shifted in NL');
  });

  it('ignores a shift with too few matches', () => {
    expect(ids(spider({ same: 5, rows: 5, offsetEastM: -155 }))).not.toContain('shifted');
  });

  it('flags far matches from 100 m on', () => {
    const s = spider({ distanceM: [10, 30, 10, 0, 5, 30, 15, 0] });
    expect(flagsFor(s, BINS).find((f) => f.flag.id === 'far')?.reason).toBe('45% of matches are 100 m or more apart');
    expect(ids(spider({ distanceM: [10, 50, 10, 0, 5, 20, 5, 0] }))).not.toContain('far');
    expect(ids(spider({ same: 10, rows: 10, distanceM: [0, 0, 0, 0, 0, 10, 0, 0] }))).not.toContain('far');
  });

  it('flags stacked positions', () => {
    expect(ids(spider({ sharedPositions: 26 }))).toContain('stacked');
    expect(ids(spider({ sharedPositions: 25 }))).not.toContain('stacked');
  });

  it('counts stacking only within a kind where the file has it, so car dealers pass', () => {
    // A dealer listing sales, service and parts at one spot.
    expect(ids(spider({ sharedPositions: 90, sharedPositionsSameKind: 0 }))).not.toContain('stacked');
    const s = spider({ sharedPositions: 90, sharedPositionsSameKind: 40 });
    expect(flagsFor(s, BINS).find((f) => f.flag.id === 'stacked')?.reason).toBe(
      '40% of features share their position with another of the same kind',
    );
  });

  it('flags the same hours everywhere, like shell', () => {
    expect(ids(spider({ openingHoursTopShare: 0.995 }))).toContain('same-hours');
    expect(ids(spider({ openingHoursTopShare: 0.95 }))).not.toContain('same-hours');
    expect(ids(spider({ openingHoursTopShare: 0.995, rows: 40, same: 40, dumpFeatures: 40, atpFeatures: 40 }))).not.toContain(
      'same-hours',
    );
  });

  it('names the hours everyone shares', () => {
    const s = spider({ openingHoursTopShare: 0.995, openingHoursTopValue: 'Mo-Fr 08:00-17:00' });
    expect(flagsFor(s, BINS).find((f) => f.flag.id === 'same-hours')?.reason).toBe(
      '100% of features have “Mo-Fr 08:00-17:00”',
    );
    const long = spider({ openingHoursTopShare: 0.995, openingHoursTopValue: `Mo-Fr 08:00-17:00; ${'Sa 09:00-12:00; '.repeat(5)}` });
    expect(flagsFor(long, BINS).find((f) => f.flag.id === 'same-hours')?.reason).toMatch(/^100% of features have “.{59}…”$/);
  });

  it('skips chains open around the clock', () => {
    for (const value of ['24/7', 'Mo-Su 00:00-24:00', '00:00-24:00']) {
      expect(ids(spider({ openingHoursTopShare: 1, openingHoursTopValue: value }))).not.toContain('same-hours');
    }
  });

  it('flags values that can’t be read, naming the worst key first', () => {
    const s = spider({
      values: [value('phone', { unparsed: 60 }), value('start_date', { atp: 40, unparsed: 40 }), value('email')],
    });
    expect(flagsFor(s, BINS).find((f) => f.flag.id === 'bad-values')?.reason).toBe(
      '100% of start_date values can’t be read; also phone (60%)',
    );
    expect(ids(spider({ values: [value('phone', { unparsed: 50 })] }))).not.toContain('bad-values');
    expect(ids(spider({ values: [value('phone', { atp: 10, unparsed: 10 })] }))).not.toContain('bad-values');
    expect(ids(spider({ values: [value('name', { unparsed: null })] }))).not.toContain('bad-values');
  });

  it('flags a phone number or email given to most features, like shell', () => {
    const s = spider({ values: [value('phone', { topValueAtp: 95 }), value('email', { atp: 50, topValueAtp: 30 })] });
    expect(flagsFor(s, BINS).find((f) => f.flag.id === 'shared-contact')?.reason).toBe(
      '95% of features with phone have the same one; 60% of features with email have the same one',
    );
    expect(ids(spider({ values: [value('phone', { topValueAtp: 50 })] }))).not.toContain('shared-contact');
    expect(ids(spider({ values: [value('phone', { atp: 10, topValueAtp: 10 })] }))).not.toContain('shared-contact');
    // Normal for names and brands, and opening hours have their own flag.
    for (const key of ['name', 'brand', 'opening_hours']) {
      expect(ids(spider({ values: [value(key, { topValueAtp: 100 })] }))).not.toContain('shared-contact');
    }
  });

  it('flags chance matches', () => {
    expect(ids(spider({ chanceMatched: 11 }))).toContain('chance');
    expect(ids(spider({ chanceMatched: 10 }))).not.toContain('chance');
    expect(ids(spider({ chanceSampled: 10, chanceMatched: 5 }))).not.toContain('chance');
  });

  it('flags rejected candidates within 10 m', () => {
    const s = spider({ same: 50, missingInOsm: 50, missingRejected: 50, rejectedDistanceM: [10, 15, 25, 0, 0, 0, 0, 0] });
    expect(flagsFor(s, BINS).find((f) => f.flag.id === 'rejected-next-door')?.reason).toBe(
      '50% of missing features have a rejected candidate within 10 m',
    );
    const few = spider({ same: 70, missingInOsm: 30, missingRejected: 30, rejectedDistanceM: [30, 0, 0, 0, 0, 0, 0, 0] });
    expect(ids(few)).not.toContain('rejected-next-door');
  });

  it('flags shared OpenStreetMap features', () => {
    expect(ids(spider({ sharedOsmFeatures: 21 }))).toContain('shared-osm');
    expect(ids(spider({ sharedOsmFeatures: 20 }))).not.toContain('shared-osm');
  });

  it('counts shared OpenStreetMap features only within a kind where the file has it', () => {
    // A bank's branch and ATM matching one OpenStreetMap feature.
    expect(ids(spider({ sharedOsmFeatures: 60, sharedOsmFeaturesSameKind: 4 }))).not.toContain('shared-osm');
    const s = spider({ sharedOsmFeatures: 60, sharedOsmFeaturesSameKind: 30 });
    expect(flagsFor(s, BINS).find((f) => f.flag.id === 'shared-osm')?.reason).toBe(
      '30% of matches share their OpenStreetMap feature with one of the same kind',
    );
  });

  it('flags low coverage, naming the largest gap', () => {
    const s = spider({
      brands: [brand({ country: 'DE', atpFeatures: 10, osmFeatures: 30 }), brand({ country: 'FR', atpFeatures: 60, osmFeatures: 300 })],
    });
    expect(flagsFor(s, BINS).find((f) => f.flag.id === 'low-coverage')?.reason).toBe(
      'Brand in FR: 300 in OpenStreetMap, 60 in AllThePlaces',
    );
    expect(ids(spider({ brands: [brand({ atpFeatures: 5, osmFeatures: 15 })] }))).not.toContain('low-coverage');
    // A brand the spider lists only in passing.
    expect(ids(spider({ brands: [brand({ atpFeatures: 25, osmFeatures: 800 })] }))).not.toContain('low-coverage');
  });

  it('flags positions copied from Google Maps, like c_and_a in Switzerland', () => {
    const s = spider({
      bbox: { xmin: 5.9, ymin: 45.8, xmax: 10.5, ymax: 47.8 },
      exactCoordsHits: 0,
      googleCameraCoordsHits: 46,
      googleCameraCoordsControl: 0,
      googleCameraCoordsOffsetDeg: -0.0022116,
      sameGoogleCameraCoords: 60,
    });
    const [flag, ...rest] = flagsFor(s, BINS);
    expect(rest).toEqual([]);
    expect(flag?.flag.id).toBe('google-camera-coords');
    expect(flag?.flag.likelyCause).toBe('source');
    expect(flag?.reason).toBe(
      '100% of the features checked sit 0.0022° (169 m) west of an OpenStreetMap feature of the brand, ' +
        'as Google Maps camera centers do; 60 matches used the corrected position',
    );
  });

  it('leaves out the meters without a bounding box', () => {
    const s = spider({
      exactCoordsHits: 30,
      googleCameraCoordsHits: 20,
      googleCameraCoordsControl: 1,
      googleCameraCoordsOffsetDeg: -0.0022,
      sameGoogleCameraCoords: 1,
    });
    expect(flagsFor(s, BINS)[0]?.reason).toBe(
      '40% of the features checked sit 0.0022° west of an OpenStreetMap feature of the brand, ' +
        'as Google Maps camera centers do; 1 match used the corrected position',
    );
  });

  it('applies the pipeline’s rule for Google Maps camera centers', () => {
    const camera = (hits: number, control: number, exact: number) =>
      ids(spider({ googleCameraCoordsHits: hits, googleCameraCoordsControl: control, exactCoordsHits: exact }));
    expect(camera(8, 1, 72)).toContain('google-camera-coords');
    // Too few hits.
    expect(camera(7, 0, 0)).not.toContain('google-camera-coords');
    // Dense data, such as stadt_zuerich_ch's trees: as many controls.
    expect(camera(516, 505, 0)).not.toContain('google-camera-coords');
    expect(camera(12, 2, 0)).toContain('google-camera-coords');
    expect(camera(11, 2, 0)).not.toContain('google-camera-coords');
    // A large spider with a few stores entered by hand, like valora.
    expect(camera(9, 0, 373)).not.toContain('google-camera-coords');
    expect(camera(8, 1, 73)).not.toContain('google-camera-coords');
    // Files from before brawer/osmdiffs#973.
    expect(ids(spider())).not.toContain('google-camera-coords');
  });

  it('flags a license that excludes OpenStreetMap', () => {
    expect(ids(spider({ notForOsm: 100, rows: 0, same: 0 }))).toEqual(['no-license']);
  });
});

function creates(overrides: Partial<Creates> = {}): Creates {
  return { candidates: 100, creates: 50, merged: 0, similarName30m: 0, ownNames: false, skipped: [], ...overrides };
}

describe('new places flags', () => {
  // Brand rows of one Wikidata ID: [country, ATP features, OSM features].
  const rows = (qid: string, name: string | null, counts: [string | null, number, number][]) =>
    counts.map(([country, atpFeatures, osmFeatures]) => brand({ country, wikidataId: qid, name, atpFeatures, osmFeatures }));

  it('flags a brand ID that OpenStreetMap uses only elsewhere', () => {
    // As standard_chartered_bank on the 2026-11-23 planet, shortened:
    // 328 features in 18 countries without the ID, 53 with it elsewhere.
    const without: [string, number, number][] = [
      ['IN', 81, 0],
      ['HK', 70, 0],
      ['PK', 40, 0],
      ['MY', 30, 0],
      ['KE', 25, 0],
      ...['AE', 'SG', 'BD', 'NG', 'GH', 'ZM', 'BW', 'UG', 'TZ', 'LK', 'BH', 'JO', 'NP'].map(
        (c): [string, number, number] => [c, 6, 0],
      ),
    ];
    const s = spider({ brands: rows('Q62267023', '渣打國際商業銀行', [...without, ['TW', 109, 53]]) });
    const [flag] = flagsFor(s, BINS);
    expect(flag?.flag.id).toBe('foreign-brand');
    expect(flag?.reason).toBe(
      'Brand Q62267023 (渣打國際商業銀行): 324 features in IN, HK, PK, MY, KE and 13 more countries, where OpenStreetMap ' +
        'has none with this ID, though it has 53 elsewhere. The spider may give these features another company’s ID',
    );
    expect(flag?.links).toEqual([{ text: 'Q62267023', target: { kind: 'wikidata', qid: 'Q62267023' } }]);
  });

  it('leaves out brands that OpenStreetMap lacks in many countries', () => {
    // As allsaints: 157 features over 22 countries, a few in each.
    const spread: [string, number, number][] = Array.from({ length: 22 }, (_, i) => [`C${i}`, i < 3 ? 15 : 6, 0]);
    expect(ids(spider({ brands: rows('Q4728473', 'AllSaints', [...spread, ['GB', 100, 65]]) }))).not.toContain(
      'foreign-brand',
    );
    // But one country with many, as bmo_ca in Canada.
    const bmo = spider({ brands: rows('Q4835981', 'BMO', [['CA', 2157, 0], ['US', 1, 530]]) });
    expect(flagsFor(bmo, BINS)[0]?.reason).toMatch(/^Brand Q4835981 \(BMO\): 2,157 features in CA, where/);
  });

  it('needs enough features on both sides, and most of the brand', () => {
    const foreign = (counts: [string | null, number, number][]) => ids(spider({ brands: rows('Q1', 'B', counts) }));
    expect(foreign([['KE', 20, 0], ['TW', 1, 20]])).toContain('foreign-brand');
    expect(foreign([['KE', 19, 0], ['TW', 1, 20]])).not.toContain('foreign-brand');
    expect(foreign([['KE', 20, 0], ['TW', 1, 19]])).not.toContain('foreign-brand');
    // Not more than half of the spider's features with the ID.
    expect(foreign([['KE', 20, 0], ['TW', 20, 20]])).not.toContain('foreign-brand');
    // Features without a country don't count as without the ID.
    expect(foreign([[null, 40, 0], ['TW', 1, 20]])).not.toContain('foreign-brand');
  });

  it('lists countries', () => {
    expect(listCountries([])).toBe('');
    expect(listCountries(['CA'])).toBe('CA');
    expect(listCountries(['CA', 'US', 'MX'])).toBe('CA, US and MX');
    expect(listCountries(['A', 'B', 'C', 'D', 'E', 'F'])).toBe('A, B, C, D, E and F');
    expect(listCountries(['A', 'B', 'C', 'D', 'E', 'F', 'G'])).toBe('A, B, C, D, E and 2 more countries');
  });

  it('flags a spider that lists places twice', () => {
    const twins = (rows: number, candidates: number) =>
      spider({ creates: creates({ candidates, skipped: [{ reason: 'twin', rows }] }) });
    const [flag] = flagsFor(twins(36, 119), BINS);
    expect(flag?.flag.id).toBe('twins');
    expect(flag?.reason).toBe(
      '36 of 119 features that OpenStreetMap lacks have a twin of the same kind within 10 m: the spider likely lists some places twice',
    );
    expect(ids(twins(19, 100))).not.toContain('twins');
    expect(ids(twins(20, 400))).toContain('twins');
    expect(ids(twins(20, 401))).not.toContain('twins');
  });

  it('notes a spider with its own names, as info', () => {
    const [flag] = flagsFor(spider({ creates: creates({ ownNames: true }) }), BINS);
    expect(flag?.flag.id).toBe('own-names');
    expect(flag?.flag.info).toBe(true);
    expect(ids(spider({ creates: creates({ ownNames: false }) }))).toEqual([]);
  });

  it('flags likely missed matches, with a link to the map', () => {
    const similar = (similarName30m: number, candidates: number) => spider({ creates: creates({ similarName30m, candidates }) });
    const [flag] = flagsFor(similar(120, 600), BINS);
    expect(flag?.flag.id).toBe('similar-name-nearby');
    expect(flag?.reason).toBe(
      '120 of 600 features that OpenStreetMap lacks have a similarly named OpenStreetMap feature within 30 m: the kinds may differ, so they don’t match',
    );
    expect(flag?.links).toEqual([{ text: 'Show them on the map', target: { kind: 'spider-edits', spider: 'test' } }]);
    expect(ids(similar(49, 100))).not.toContain('similar-name-nearby');
    expect(ids(similar(50, 501))).not.toContain('similar-name-nearby');
  });

  describe('since the previous file', () => {
    const context = (previous: SpiderStats | null, previousHasCreates = true): FlagContext => ({
      previous,
      since: '2026-11-23',
      previousHasCreates,
    });
    const now = (n: number) => spider({ creates: creates({ candidates: 1000, creates: n }) });
    const idsSince = (s: SpiderStats, c: FlagContext) => flagsFor(s, BINS, c).map((f) => f.flag.id);

    it('flags new places that jumped', () => {
      const [flag] = flagsFor(now(378), BINS, context(spider()));
      expect(flag?.flag.id).toBe('creates-jumped');
      expect(flag?.reason).toBe(
        '378 new places, up from 0 on 2026-11-23: the spider may have gained features or changed its kinds or positions',
      );
      expect(idsSince(now(200), context(now(100)))).toContain('creates-jumped');
      expect(idsSince(now(199), context(now(100)))).not.toContain('creates-jumped');
      expect(idsSince(now(99), context(spider()))).not.toContain('creates-jumped');
      // A spider new since then counts from 0.
      expect(idsSince(now(100), context(null))).toContain('creates-jumped');
    });

    it('doesn’t compare with a file without the counts', () => {
      expect(idsSince(now(378), context(spider(), false))).not.toContain('creates-jumped');
      expect(idsSince(now(378), { previous: undefined, since: null, previousHasCreates: true })).not.toContain(
        'creates-jumped',
      );
      expect(idsSince(now(378), { previous: spider(), since: null })).not.toContain('creates-jumped');
    });

    it('flags names that changed', () => {
      const names = (ownNames: boolean | null) => spider({ creates: creates({ ownNames }) });
      const [flag] = flagsFor(names(false), BINS, context(names(true)));
      expect(flag?.flag.id).toBe('names-changed');
      expect(flag?.reason).toBe('Its names changed since 2026-11-23: they now agree with OpenStreetMap’s');
      expect(flagsFor(names(true), BINS, context(names(false))).find((f) => f.flag.id === 'names-changed')?.reason).toBe(
        'Its names changed since 2026-11-23: they no longer agree with OpenStreetMap’s',
      );
      expect(idsSince(names(false), context(names(false)))).not.toContain('names-changed');
      expect(idsSince(names(false), context(spider()))).not.toContain('names-changed');
      expect(idsSince(names(false), context(names(null)))).not.toContain('names-changed');
    });
  });
});

describe('isAlwaysOpen', () => {
  it('knows the ways spiders write around the clock', () => {
    for (const value of [
      '24/7',
      ' 24/7 ',
      'Mo-Su 00:00-24:00',
      '00:00-24:00',
      'Mo-Fr 00:00-24:00; Sa-Su 00:00-24:00',
      'Mo-Fr 00:00-24:00, Sa,Su 00:00-24:00',
      'Mo,Tu,We,Th,Fr,Sa,Su 00:00-24:00',
      'Sa-Th 00:00-24:00; Fr 00:00-12:00,12:00-24:00',
      'Mo-Su 00:00-24:00; PH 00:00-24:00',
      '24/7; Mo-Su 00:00-24:00',
    ]) {
      expect(isAlwaysOpen(value), value).toBe(true);
    }
  });

  it('rejects anything less, or anything it doesn’t understand', () => {
    for (const value of [
      '',
      'Mo-Fr 08:00-17:00',
      'Mo-Sa 00:00-24:00',
      'Mo-Su 06:00-24:00',
      'Mo-Su 00:00-12:00,13:00-24:00',
      'Mo-Su 00:00-24:00; PH off',
      'Jan-Mar Mo-Su 00:00-24:00',
      'PH 00:00-24:00',
      // Left to AllThePlaces to fix.
      'Mo-Su 00:00-23:59',
    ]) {
      expect(isAlwaysOpen(value), value).toBe(false);
    }
  });
});

describe('describeOffset', () => {
  it('names the larger part first', () => {
    expect(describeOffset(-150, 20)).toBe('150 m west, 20 m north');
    expect(describeOffset(3, -99)).toBe('99 m south, 3 m east');
  });
});
