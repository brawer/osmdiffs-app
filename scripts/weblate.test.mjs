// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import { compileSource } from './messages.mjs';
import { sync, syncExplanations, uploadScreenshots, Weblate } from './weblate.mjs';
import { mergeXliff } from './xliff.mjs';

const API = 'https://weblate.example/api/';
const SOURCE = compileSource('class.food: Food & drink\nclass.tree: Trees\n');

// A fake Weblate with a component whose files are `files`, by language.
// Uploads replace a file, in the background like Weblate 2027.1 will.
function fakeWeblate(files) {
  const requests = [];
  const fileUrl = (language) => `${API}translations/proj/comp/${language}/file/`;
  const translation = (language) => ({ language_code: language, file_url: fileUrl(language) });
  const json = (status, body) => new Response(JSON.stringify(body), { status });
  const fetch = async (url, { method, body, headers }) => {
    requests.push(`${method} ${url.slice(API.length)}`);
    expect(headers.Authorization).toBe('Token secret');
    if (url === `${API}components/proj/comp/translations/` && method === 'GET') {
      const languages = Object.keys(files);
      return json(200, { next: null, results: languages.map(translation) });
    }
    if (url === `${API}components/proj/comp/translations/` && method === 'POST') {
      const language = body.get('language_code');
      files[language] = mergeXliff(compileSource('class.food: Food & drink'), language);
      return json(201, { data: translation(language) });
    }
    const match = url.match(/translations\/proj\/comp\/([^/]+)\/file\/$/);
    if (match && method === 'GET') return new Response(files[match[1]], { status: 200 });
    if (match && method === 'POST') {
      expect(body.get('method')).toBe('replace');
      files[match[1]] = await body.get('file').text();
      return json(202, { task_url: `${API}tasks/t1/` });
    }
    if (url === `${API}tasks/t1/`) return json(200, { completed: true, result: { accepted: 1 } });
    return json(404, {});
  };
  const weblate = new Weblate({ url: 'https://weblate.example/', token: 'secret', component: 'proj/comp', fetch, sleep: async () => {} });
  return { weblate, requests, files };
}

describe('sync', () => {
  it('uploads nothing when Weblate is up to date, and takes the finished translations', async () => {
    const de = mergeXliff(SOURCE, 'de', { seed: { 'class.food': 'Essen' } });
    const { weblate, requests } = fakeWeblate({ en: mergeXliff(SOURCE, 'en'), de });
    const result = await sync(weblate, SOURCE, {});
    expect(result.uploaded).toEqual([]);
    expect(result.translations).toEqual({ de: '{\n  "class.food": "Essen"\n}\n' });
    expect(requests).toEqual(['GET components/proj/comp/translations/', 'GET translations/proj/comp/de/file/']);
  });

  it('uploads the languages whose files en.yaml changed', async () => {
    const old = compileSource('class.food: Food\n');
    const de = mergeXliff(old, 'de', { seed: { 'class.food': 'Essen' } });
    const { weblate, requests, files } = fakeWeblate({ en: mergeXliff(old, 'en'), de });
    const result = await sync(weblate, SOURCE, {});
    expect(result.uploaded).toEqual(['de']);
    expect(files.de).toContain('<source>Trees</source>');
    expect(files.de).toContain('<target state="needs-translation">Essen</target>');
    // The translation needs review now, so it isn't taken.
    expect(result.translations).toEqual({ de: '{}\n' });
    expect(requests).toContain('POST translations/proj/comp/de/file/');
    expect(requests).toContain('GET tasks/t1/');
  });

  it('adds a language that has translations in git only', async () => {
    const { weblate, files } = fakeWeblate({ en: mergeXliff(SOURCE, 'en') });
    const result = await sync(weblate, SOURCE, { fr: '{"class.tree": "Arbres"}' });
    expect(result.uploaded).toEqual(['fr']);
    expect(files.fr).toContain('<target>Arbres</target>');
    expect(result.translations).toEqual({ fr: '{\n  "class.tree": "Arbres"\n}\n' });
  });

  it('changes nothing on a dry run', async () => {
    const old = compileSource('class.food: Food\n');
    const de = mergeXliff(old, 'de');
    const { weblate, files, requests } = fakeWeblate({ de });
    const result = await sync(weblate, SOURCE, { fr: '{}' }, { dryRun: true });
    expect(result.uploaded).toEqual([]);
    expect(files.de).toBe(de);
    expect(requests.filter((r) => r.startsWith('POST'))).toEqual([]);
  });
});

describe('Weblate', () => {
  it('wants a token and a component', () => {
    expect(() => new Weblate({ component: 'p/c' })).toThrow(/token/);
    expect(() => new Weblate({ token: 't', component: 'just-one' })).toThrow(/project/);
  });

  it('sends the token only to its own API', async () => {
    const weblate = new Weblate({ token: 't', component: 'p/c', fetch: async () => new Response('{}') });
    await expect(weblate.request('https://elsewhere.example/api/')).rejects.toThrow(/refusing/);
  });

  it('reports HTTP errors', async () => {
    const weblate = new Weblate({ token: 't', component: 'p/c', fetch: async () => new Response('nope', { status: 403 }) });
    await expect(weblate.translations()).rejects.toThrow(/HTTP 403 nope/);
  });
});

// A fake Weblate whose source language has units for class.food and
// class.tree, and one screenshot, "Map", linked to class.tree.
function fakeSourceWeblate() {
  const calls = [];
  const state = {
    explanations: { 1: '', 2: 'Old note.' },
    screenshots: [{ id: 7, name: 'Map', url: `${API}screenshots/7/`, file_url: `${API}screenshots/7/file/`, units: [`${API}units/2/`] }],
  };
  const json = (status, body) => new Response(JSON.stringify(body), { status });
  const fetch = async (url, { method, body }) => {
    const path = url.slice(API.length);
    calls.push(`${method} ${path}`);
    if (path === 'components/proj/comp/translations/') {
      return json(200, { next: null, results: [{ is_source: true, language: { code: 'en' }, units_list_url: `${API}translations/proj/comp/en/units/` }] });
    }
    if (path === 'translations/proj/comp/en/units/') {
      return json(200, {
        next: null,
        results: [
          { id: 1, context: 'class.food', url: `${API}units/1/`, explanation: state.explanations[1] },
          { id: 2, context: 'class.tree', url: `${API}units/2/`, explanation: state.explanations[2] },
        ],
      });
    }
    if (method === 'PATCH' && path.startsWith('units/')) {
      state.explanations[path.split('/')[1]] = JSON.parse(body).explanation;
      return json(200, {});
    }
    if (path === 'components/proj/comp/screenshots/') return json(200, { next: null, results: state.screenshots });
    if (method === 'POST' && path === 'screenshots/') {
      expect(body.get('language_code')).toBe('en');
      const shot = { id: 8, name: body.get('name'), url: `${API}screenshots/8/`, file_url: `${API}screenshots/8/file/`, units: [] };
      state.screenshots.push(shot);
      return json(201, shot);
    }
    if (method === 'POST' && /^screenshots\/\d+\/(file|units)\/$/.test(path)) return json(200, {});
    if (method === 'DELETE' && /^screenshots\/\d+\/units\/\d+\/$/.test(path)) return new Response(null, { status: 204 });
    if (method === 'DELETE' && /^screenshots\/\d+\/$/.test(path)) {
      state.screenshots = state.screenshots.filter((s) => s.url !== url);
      return new Response(null, { status: 204 });
    }
    return json(404, {});
  };
  const weblate = new Weblate({ url: 'https://weblate.example', token: 'secret', component: 'proj/comp', fetch });
  return { weblate, calls, state };
}

describe('syncExplanations', () => {
  const source = compileSource('class.food:\n  message: Food\n  note: A kind of place.\nclass.tree: Trees\n');

  it('sets explanations to the notes in en.yaml, and clears the others', async () => {
    const { weblate, state } = fakeSourceWeblate();
    expect(await syncExplanations(weblate, source)).toEqual(['class.food', 'class.tree']);
    expect(state.explanations).toEqual({ 1: 'A kind of place.', 2: '' });
    expect(await syncExplanations(weblate, source)).toEqual([]);
  });

  it('changes nothing on a dry run', async () => {
    const { weblate, calls } = fakeSourceWeblate();
    expect(await syncExplanations(weblate, source, { dryRun: true })).toEqual(['class.food', 'class.tree']);
    expect(calls.filter((c) => c.startsWith('PATCH'))).toEqual([]);
  });
});

describe('uploadScreenshots', () => {
  it('replaces screenshots by name, adds new ones, and links exactly their messages', async () => {
    const { weblate, calls } = fakeSourceWeblate();
    const png = new Uint8Array([137, 80, 78, 71]);
    const warnings = await uploadScreenshots(weblate, [
      { name: 'Map', png, ids: ['class.food'] },
      { name: 'Map on a phone', png, ids: ['class.tree', 'class.gone'] },
    ]);
    expect(warnings).toEqual(['Map on a phone: Weblate has no message class.gone yet']);
    expect(calls.filter((c) => !c.startsWith('GET'))).toEqual([
      'POST screenshots/7/file/',
      'POST screenshots/7/units/',
      'DELETE screenshots/7/units/2/',
      'POST screenshots/',
      'POST screenshots/8/units/',
    ]);
  });

  it("deletes its screens' screenshots that no message needs any more, and leaves others alone", async () => {
    const { weblate, calls, state } = fakeSourceWeblate();
    const shot = (id, name, extra = {}) => ({ id, name, url: `${API}screenshots/${id}/`, file_url: `${API}screenshots/${id}/file/`, units: [], ...extra });
    state.screenshots = [shot(7, 'Map'), shot(9, 'Map: class.gone'), shot(10, 'Map: class.food', { units: [`${API}units/1/`] }), shot(11, 'Hand-made')];
    const png = new Uint8Array([137, 80, 78, 71]);
    await uploadScreenshots(weblate, [{ name: 'Map: class.food', screen: 'Map', png, ids: ['class.food'] }]);
    expect(calls.filter((c) => !c.startsWith('GET'))).toEqual(['POST screenshots/10/file/', 'DELETE screenshots/7/', 'DELETE screenshots/9/']);
    expect(state.screenshots.map((s) => s.name)).toEqual(['Map: class.food', 'Hand-made']);
  });
});
