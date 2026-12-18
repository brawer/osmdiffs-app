// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import { compileSource } from './messages.mjs';
import { sync, Weblate } from './weblate.mjs';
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
