// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT
// @vitest-environment jsdom

import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AddressLine } from '../../lib/data/details.ts';
import type { AddressContext, TagChange } from '../../lib/data/editsTiles.ts';
import { setAppLanguage } from '../../lib/language.ts';
import ContactCard from './ContactCard.tsx';
import { planOf } from './plan.ts';
import { sheetRows } from './sheetRows.ts';
import { tagRows } from './tagDiff.ts';
import { useSheetDraft } from './useSheetDraft.ts';

interface Place {
  osm: Record<string, string>;
  atp?: Record<string, string>;
  changes?: TagChange[];
  line?: AddressLine | undefined;
  country?: string;
  context?: AddressContext;
  readOnly?: boolean;
}

const line = { text: 'Calle Mayor 5, Galería Real, Local 3', unparsed: [15, 12, 2] };
const spain: Place = {
  osm: { 'addr:street': 'Calle Mayor', 'addr:housenumber': '5', 'addr:city': 'Madrid' },
  line,
  country: 'ES',
  context: { state: { names: { en: 'Community of Madrid' }, expected: false }, postcode: '28013' },
};

let root: Root;
let host: HTMLElement;
let plan: Record<string, string | null>;

function Card({ osm, atp, changes = [], line, country, context, readOnly }: Place) {
  const draft = useSheetDraft('place');
  const rows = sheetRows(tagRows(changes, osm), osm, atp ?? osm);
  useEffect(() => {
    plan = Object.fromEntries(planOf(rows, draft.decisions).map((c) => [c.key, c.to]));
  });
  return (
    <ContactCard
      rows={rows}
      decisions={draft.decisions}
      reviewed={draft.reviewed}
      open={draft.open}
      {...(!readOnly && { onOpen: draft.setOpen, onDecide: draft.decide, onReview: draft.review })}
      mark={{ class: 'food' }}
      osmHead={undefined}
      atpHead={{ href: 'https://alltheplaces.xyz/', name: 'Café Luna' }}
      labelOf={() => undefined}
      warnedKeys={new Set()}
      addressLine={line}
      country={country}
      addressContext={context}
    />
  );
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  setAppLanguage(undefined);
});

const show = (place: Place) => act(() => root.render(<Card {...place} />));
const text = (el: Element | null | undefined) => el?.textContent?.replace(/[\u2068\u2069]/g, '').replace(/\s+/g, ' ').trim();
const all = (selector: string) => [...host.querySelectorAll<HTMLElement>(selector)];
const button = (label: string) => all('button').find((b) => text(b)!.startsWith(label))!;
const click = (el: HTMLElement) => act(() => el.click());
const open = () => click(host.querySelector<HTMLElement>('.card__address .card__line')!);
const field = (label: string) => all('.addr__field').find((f) => text(f) === label)!.querySelector('input')!;
const values = () => Object.fromEntries(all('.addr__field').map((f) => [text(f), f.querySelector('input')!.value]));
const type = (input: HTMLInputElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

describe('AddressEditor', () => {
  it('shows the unclear parts only as yellow until it opens', () => {
    show(spain);
    expect(all('.card__address .card__line--review')).toHaveLength(1);
    expect(text(host.querySelector('.card__address'))).not.toContain('Galería Real');
    expect(text(host.querySelector('.card__count'))).toBe('2 to review');
    open();
    expect(text(host.querySelector('.addr__line'))).toBe(line.text);
    expect(text(host.querySelector('.addr__question'))).toBe('What is “Galería Real”?1 of 2');
  });

  it('sorts the unclear parts into the address', () => {
    show(spain);
    open();
    click(button('Building'));
    expect(text(host.querySelector('.addr__question'))).toBe('What is “Local 3”?2 of 2');
    click(button('Leave out'));
    expect(host.querySelector('.addr__question')).toBeNull();
    expect(plan).toEqual({});
    click(button('Done'));
    expect(plan).toEqual({ 'addr:housename': 'Galería Real' });
    expect(text(host.querySelector('.card__count'))).toBe('Nothing to review');
    expect(text(host.querySelector('.card__address .card__value'))).toContain('Galería Real');
  });

  it('takes a part back out of its field', () => {
    show(spain);
    open();
    click(button('Building'));
    expect(values().Building).toBe('Galería Real');
    click(button('Galería Real'));
    expect(values().Building).toBe('');
    click(button('Other…'));
    type(host.querySelector('.addr__list input')!, 'suburb');
    click(button('Suburb'));
    expect(values().Suburb).toBe('Galería Real');
    click(button('Done'));
    expect(plan).toEqual({ 'addr:suburb': 'Galería Real' });
    expect(text(host.querySelector('.card__count'))).toBe('1 to review');
  });

  it('changes nothing on Cancel', () => {
    show(spain);
    open();
    click(button('Building'));
    type(field('Street'), 'Gran Vía');
    expect(text(host.querySelector('.addr__text'))).toContain('Gran Vía');
    click(button('Cancel'));
    expect(plan).toEqual({});
    expect(text(host.querySelector('.card__count'))).toBe('2 to review');
  });

  it('shows what the location says, and tags it only where OpenStreetMap expects it', () => {
    show({ ...spain, line: undefined });
    open();
    expect(values()).toMatchObject({ Postcode: '28013', State: 'Community of Madrid', Country: 'Spain' });
    type(field('State'), 'Community of Madrid ');
    act(() => field('Country').focus());
    expect(text(host.querySelector('.addr__options'))).toContain('doesn’t need a tag');
    act(() => field('Postcode').focus());
    click(host.querySelector<HTMLElement>('.addr__option')!);
    click(button('Done'));
    expect(plan).toEqual({ 'addr:postcode': '28013' });
  });

  it('asks to pick where the sources disagree, and takes new values with Done', () => {
    const changes: TagChange[] = [
      { key: 'addr:housenumber', old: '3', new: null, atp: '5', reason: 'needs_review' },
      { key: 'addr:postcode', old: null, new: null, atp: '28013', reason: 'needs_review' },
    ];
    const osm = { 'addr:street': 'Calle Mayor', 'addr:housenumber': '3' };
    show({ osm, atp: { ...osm, 'addr:housenumber': '5', 'addr:postcode': '28013' }, changes, country: 'ES' });
    open();
    expect(all('.addr__field--review').map(text)).toEqual(['Number', 'Postcode']);
    click(button('Done'));
    expect(plan).toEqual({ 'addr:postcode': '28013' });
    expect(text(host.querySelector('.card__count'))).toBe('1 to review');
    open();
    act(() => field('Number').focus());
    expect(all('.addr__option').map(text)).toEqual(['5Café Luna’s website', '3OpenStreetMap']);
    click(all('.addr__option')[0]!);
    click(button('Done'));
    expect(plan).toEqual({ 'addr:postcode': '28013', 'addr:housenumber': '5' });
  });

  it('adds a part that the form has no field for', () => {
    show({ ...spain, line: undefined });
    open();
    click(button('+ Add a part'));
    type(host.querySelector('.addr__list input')!, 'entrance');
    click(button('Entrance'));
    type(field('Entrance'), 'B');
    click(button('Done'));
    expect(plan).toEqual({ 'addr:entrance': 'B' });
    open();
    expect(values().Entrance).toBe('B');
    type(field('Entrance'), '');
    click(button('Done'));
    expect(plan).toEqual({});
  });

  describe('in a disputed area', () => {
    const disputed: Place = {
      osm: { 'addr:street': 'Rua Principal', 'addr:housenumber': '1' },
      context: {
        claims: [
          { country: 'BR', state: { names: { pt: 'Rio Grande do Sul' } }, boundaries: [{ type: 'relation', id: 1 }] },
          { country: 'UY', boundaries: [{ type: 'relation', id: 2 }, { type: 'way', id: 3 }] },
        ],
      },
    };
    const claims = () => host.querySelector<HTMLButtonElement>('.addr__field--claims');

    it('shows what OpenStreetMap records, after a click on the country', () => {
      show(disputed);
      expect(host.textContent).not.toMatch(/Brazil|claim/);
      open();
      expect(claims()!.textContent).toContain('2 claims in OpenStreetMap');
      expect(all('.addr__field').map(text)).not.toContain('State');
      expect(host.querySelector('.addr__claims')).toBeNull();
      click(claims()!);
      expect(all('.addr__claims li').map((li) => [li.querySelector('b')!.textContent, li.querySelector('code')!.textContent])).toEqual([
        ['Brazil', 'claimed_by=BR'],
        ['Uruguay', 'claimed_by=UY'],
      ]);
      expect(all('.addr__claims a').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
        ['Rio Grande do Sul ↗', 'https://www.openstreetmap.org/relation/1'],
        ['relation/2 ↗', 'https://www.openstreetmap.org/relation/2'],
        ['way/3 ↗', 'https://www.openstreetmap.org/way/3'],
        ['Disputed areas on the OpenStreetMap wiki ↗', 'https://wiki.openstreetmap.org/wiki/Disputed_territories'],
      ]);
      click(claims()!);
      expect(host.querySelector('.addr__claims')).toBeNull();
      click(button('Done'));
      expect(plan).toEqual({});
    });

    it('also shows the place’s own country tag, which stays editable', () => {
      show({ ...disputed, osm: { ...disputed.osm, 'addr:country': 'BR' } });
      expect(host.textContent).not.toContain('Brazil');
      open();
      expect(claims()).toBeNull();
      expect(values().Country).toBe('Brazil');
      act(() => field('Country').focus());
      expect(host.querySelector('.addr__own-tag code')!.textContent).toBe('addr:country=BR');
      expect(all('.addr__claims li')).toHaveLength(2);
    });
  });

  it('gives the readings of Japanese names', () => {
    const japan: Place = {
      osm: { 'addr:city': '袋井市', 'addr:neighbourhood': '上山梨四丁目', 'addr:block_number': '1' },
      country: 'JP',
      context: {
        state: {
          names: { ja: '静岡県', 'ja-Hira': 'しずおかけん', 'ja-Latn': 'Shizuoka-ken' },
          tag: { key: 'addr:province', value: '静岡県' },
          expected: true,
        },
        city: { names: { ja: '袋井市', 'ja-Hira': 'ふくろいし', 'ja-Latn': 'Fukuroi-shi' } },
      },
    };
    show(japan);
    const readings = () => all('.card__address rt').map((rt) => [rt.lang, rt.textContent]);
    expect(readings()).toEqual([
      ['ja-Hira', 'しずおかけん'],
      ['ja-Latn', 'Shizuoka-ken'],
      ['ja-Hira', 'ふくろいし'],
      ['ja-Latn', 'Fukuroi-shi'],
    ]);
    expect(host.querySelector('.card__address [lang="ja"]')).not.toBeNull();
    setAppLanguage('ja');
    show({ ...japan });
    expect(readings()).toEqual([
      ['ja-Hira', 'しずおかけん'],
      ['ja-Hira', 'ふくろいし'],
    ]);
  });

  it('only shows the parts on a card that can’t be edited', () => {
    show({ ...spain, readOnly: true });
    expect(all('.card__line--review')).toHaveLength(0);
    expect(host.textContent).not.toContain('Galería Real');
    open();
    expect(all('mark').map(text)).toEqual(['Galería Real', 'Local 3']);
    expect(host.querySelector('.addr')).toBeNull();
  });
});
