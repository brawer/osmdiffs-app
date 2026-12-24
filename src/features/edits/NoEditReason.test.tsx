// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT
// @vitest-environment jsdom

import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import type { ContextRecord, NoEdit } from '../../lib/data/editsTiles.ts';
import { setAppLanguage } from '../../lib/language.ts';
import catalogs from '../../locales/messages.gen.json';
import NoEditReason from './NoEditReason.tsx';

afterEach(() => setAppLanguage(undefined, undefined));

function render(noEdit: NoEdit | undefined, record: Partial<ContextRecord> = {}, stale = false) {
  const host = document.createElement('div');
  const place: ContextRecord = {
    kind: 'unmatched',
    class: 'shopping',
    position: [8.5, 47.4],
    ...record,
    detail: { linkKnown: true, ...(noEdit && { noEdit }) },
  };
  host.innerHTML = renderToStaticMarkup(<NoEditReason record={place} stale={stale} />);
  return {
    // Values in a message are wrapped in invisible bidi isolates.
    text: host.textContent!.replace(/[\u2066-\u2069]/g, ''),
    links: [...host.querySelectorAll('a')].map((a) => a.href),
  };
}

const why = (code: string) => ({ code, similar: [] });

describe('NoEditReason', () => {
  it('names the spider in the interface language, else the brand, else nobody', () => {
    const spiderName = { de: 'Stadt Zürich', en: 'City of Zurich' };
    expect(render(why('twin'), { spiderName, brand: 'ZH' }).text).toMatch(/^City of Zurich lists this place twice/);
    setAppLanguage('de-CH', undefined);
    expect(render(why('twin'), { spiderName, brand: 'ZH' }).text).toMatch(/^Stadt Zürich /);
    setAppLanguage(undefined, undefined);
    expect(render(why('twin'), { brand: 'Lidl', spider: 'lidl_ch' }).text).toMatch(/^Lidl lists/);
    expect(render(why('twin'), { spider: 'lidl_ch' }).text).toBe('This place is listed twice, and we used the other listing.');
  });

  it('links the similar places, by name if it is known', () => {
    const similar: NoEdit['similar'] = [
      { type: 'way', id: 456, name: 'Coop' },
      { type: 'node', id: 789 },
    ];
    expect(render({ code: 'similar_nearby', similar })).toEqual({
      text: 'OpenStreetMap already has a similar place nearby, which may be this one: Coop or this place.',
      links: ['https://www.openstreetmap.org/way/456', 'https://www.openstreetmap.org/node/789'],
    });
    const unnamed = similar.map(({ type, id }) => ({ type, id }));
    expect(render({ code: 'similar_nearby', similar: unnamed }).text).toMatch(/: this place or that place\.$/);
    expect(render(why('similar_nearby')).text).toMatch(/which may be this one\.$/);
  });

  it('says nothing without a reason, or for a code it doesn’t know', () => {
    expect(render(undefined).text).toBe('');
    expect(render(why('brand_new_code')).text).toBe('');
    expect(render(why('constructor')).text).toBe('');
  });

  it('doesn’t claim that OpenStreetMap agrees once it has changed', () => {
    expect(render(why('no_change')).text).toContain('nothing to update');
    expect(render(why('no_change'), {}, true).text).toBe('');
    expect(render(why('charging_station'), {}, true).text).not.toBe('');
  });

  it('shows every message of en.yaml', () => {
    const plain = (s: string) => s.replace('{$brand}', 'Lidl');
    const codes = new Set(Object.keys(catalogs.en).flatMap((id) => /^no_edit\.([a-z_]+)$/.exec(id)?.[1] ?? []));
    expect(codes.size).toBe(17);
    const en: Record<string, string> = catalogs.en;
    for (const code of codes) {
      expect(render(why(code)).text, code).toBe(en[`no_edit.${code}`]);
      expect(render(why(code), { brand: 'Lidl' }).text, code).toBe(plain(en[`no_edit.${code}.brand`] ?? en[`no_edit.${code}`]!));
    }
  });
});
