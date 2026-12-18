// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { beforeAll, describe, expect, it } from 'vitest';
import { checkRules, compile, drawnLogo, initRenderer, officialLanguages, readSources, simpleIconLogo, validate } from './payments.mjs';

const sources = readSources();

// The sources with one method changed or added.
function withMethod(id, method) {
  return {
    ...sources,
    config: { ...sources.config, methods: { ...sources.config.methods, [id]: method } },
  };
}

beforeAll(() => initRenderer());

describe('payments.yaml', () => {
  it('compiles without problems', () => {
    const { errors, data } = compile(sources);
    expect(errors).toBeUndefined();
    expect(data.methods.length).toBeGreaterThan(100);
    expect(data.categories[0].id).toBe('cash');
  });

  it('has a logo for every method that names one', () => {
    const { data } = compile(sources);
    for (const m of data.methods) if (m.logo) expect(data.logos[m.logo]).toBeDefined();
    expect(data.methods.find((m) => m.id === 'visa').dark).toBe('auto');
    expect(data.methods.find((m) => m.id === 'twint').dark).toBe('invert');
    expect(data.methods.find((m) => m.id === 'cash').dark).toBe('none');
  });

  it('counts each method’s uses under all its spellings', () => {
    const { data } = compile(sources);
    const cheque = data.methods.find((m) => m.id === 'cheque');
    expect(cheque.keys).toEqual(['cheque', 'checks']);
    expect(cheque.uses).toBe(sources.counts.cheque + sources.counts.checks);
  });
});

describe('validate', () => {
  it('finds what the schema rules out', () => {
    const bad = withMethod('foo', {
      name: { default: 'Foo', 'pay later': 'x' },
      category: 'cash',
      regions: ['Europe', 'NO'],
      colour: 'red',
      label: 'no',
    });
    const errors = validate(bad.config, sources.schema);
    expect(errors).toContain('methods.foo.name.pay later: "pay later" doesn\'t match ^(default|[a-z]{2,3}(-[A-Za-z0-9]{2,8})*)$');
    expect(errors).toContain('methods.foo.regions[0]: "Europe" doesn\'t match ^(001|[A-Z]{2})$');
    expect(errors).toContain('methods.foo.colour: unknown field');
    expect(errors).toContain('methods.foo.label: must be a boolean');
    expect(errors.some((e) => e.startsWith('methods.foo.regions[1]'))).toBe(false);
  });

  it('needs a name, a category and regions', () => {
    expect(validate(withMethod('foo', {}).config, sources.schema)).toEqual([
      'methods.foo: needs name',
      'methods.foo: needs category',
      'methods.foo: needs regions',
    ]);
  });
});

describe('checkRules', () => {
  const method = { name: { default: 'Foo' }, category: 'cash', regions: ['001'] };
  // Some of these ids, such as foo, do have a few tags in OpenStreetMap.

  it('needs categories, parents and replacements to resolve', () => {
    expect(checkRules(withMethod('foo', { ...method, category: 'nope', parents: ['foo', 'bar'] }))).toEqual([
      'methods.foo.category: no category nope',
      'methods.foo.parents: names itself',
      'methods.foo.parents: no method bar',
    ]);
    expect(checkRules(withMethod('foo', { ...method, replaced_by: 'visa' }))).toEqual([
      'methods.foo.replaced_by: only for status: deprecated',
    ]);
  });

  it('gives every key to one method only', () => {
    expect(checkRules(withMethod('foo', { ...method, osm_keys: ['checks'] }))).toEqual([
      'methods.foo: payment:checks also belongs to cheque',
    ]);
  });

  it('needs logos to exist', () => {
    expect(checkRules(withMethod('foo', { ...method, logo: 'simple-icons/no-such-brand' }))).toEqual([
      'methods.foo.logo: Simple Icons has no no-such-brand',
    ]);
    expect(checkRules(withMethod('foo', { ...method, logo: 'drawn/nope' }))).toEqual(['methods.foo.logo: no logos/drawn/nope.svg']);
  });

  it('keeps abstract methods for ids nobody tags', () => {
    expect(checkRules(withMethod('zz_nobody_tags_this', { ...method, abstract: true }))).toEqual([]);
    expect(checkRules(withMethod('cards', { ...method, abstract: true }))[0]).toMatch(/^methods\.cards: abstract, but OpenStreetMap has \d+ payment:cards tags$/);
  });
});

describe('logos', () => {
  it('crops a Simple Icons logo to its path', () => {
    const visa = simpleIconLogo('visa');
    expect(visa.color).toBe('#1A1F71');
    const [x, y, w, h] = visa.viewBox.split(' ').map(Number);
    expect(x).toBe(0);
    expect(w).toBe(24);
    expect(y).toBeGreaterThan(5);
    expect(h).toBeLessThan(10);
  });

  it('keeps a drawing as a tree of allowed elements', () => {
    const logo = drawnLogo('x', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"><g><circle cx="1" cy="2" r="3"/></g><text x="1">A</text></svg>');
    expect(logo).toEqual({
      viewBox: '0 0 24 24',
      attrs: { fill: 'none' },
      children: [
        ['g', {}, [['circle', { cx: '1', cy: '2', r: '3' }, []]]],
        ['text', { x: '1' }, 'A'],
      ],
    });
    expect(() => drawnLogo('x', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><script/></svg>')).toThrow(/<script> isn't allowed/);
    expect(() => drawnLogo('x', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path onclick="x"/></svg>')).toThrow(/onclick isn't allowed/);
  });
});

describe('officialLanguages', () => {
  it('lists each country’s official languages, most-spoken first, as BCP 47 tags', () => {
    const languages = officialLanguages();
    expect(languages.TW[0]).toBe('zh-Hant');
    expect(languages.RU).toEqual(['ru']);
    expect(languages.CH.slice(0, 1)).toEqual(['de']);
    expect(languages.CH).toContain('fr');
    // Not languages official only in a region.
    expect(languages.CH).not.toContain('rm');
    expect(languages.US).toEqual(['en']);
  });

  it('keeps only the countries that matter for the config’s names', () => {
    const { data } = compile(sources);
    expect(data.languages.RU).toEqual(['ru']);
    expect(data.languages.TW).toBeDefined();
    expect(data.languages.US).toBeUndefined();
  });
});
