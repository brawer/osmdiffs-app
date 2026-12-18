// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Brings the interface's messages on Hosted Weblate up to date with
// src/locales/en.yaml, and the translations in src/locales/ up to date
// with Weblate (osmdiffs-app#124; see docs/localization.md). Weblate holds
// them as XLIFF 2.0, one file per language, in a component without a
// repository, which this talks to through Weblate's REST API.
//
// sync() downloads every language's file, merges it with en.yaml
// (xliff.mjs), and uploads only the files that the merge changed, which
// happens only when en.yaml changed. Most weeks, it uploads nothing, so
// that it can't overwrite what translators did in the meantime. (Locking
// the component while uploading would close that gap, but Weblate refuses
// uploads to a locked component.) Then it takes the finished translations
// out of the merged files.
//
// The template for new languages, en.xliff, stays as it was when the
// component was created: Weblate takes a new source file only for formats
// that it can merge into the translations itself, and XLIFF 2.0 isn't one
// of them (https://github.com/WeblateOrg/weblate/issues/16691,
// https://github.com/translate/translate/issues/6857). A language added
// on Weblate later starts with the messages of that template, and the
// next sync adds the others.

import { compileTranslation, SOURCE_LANGUAGE } from './messages.mjs';
import { mergeXliff, readXliff, translationJson } from './xliff.mjs';

// How long to wait for Weblate to process an upload in the background.
const TASK_TIMEOUT_MS = 5 * 60 * 1000;

/**
 * A small client for Weblate's REST API, for one component. `component`
 * is "<project>/<component>", as in the component's Weblate URL.
 */
export class Weblate {
  constructor({ url = 'https://hosted.weblate.org', token, component, fetch = globalThis.fetch, sleep } = {}) {
    if (!token) throw new Error('Weblate API token missing');
    if (!/^[\w-]+\/[\w-]+$/.test(component ?? '')) throw new Error(`Weblate component should be "<project>/<component>", not ${component}`);
    this.api = `${url.replace(/\/$/, '')}/api/`;
    this.component = component;
    this.token = token;
    this.fetch = fetch;
    this.sleep = sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  async request(pathOrUrl, { method = 'GET', body, ok = [200] } = {}) {
    const url = pathOrUrl.startsWith('http') ? pathOrUrl : this.api + pathOrUrl;
    // Only ever send the token to Weblate itself, whatever URL it hands back.
    if (!url.startsWith(this.api)) throw new Error(`refusing to send the Weblate token to ${url}`);
    const response = await this.fetch(url, {
      method,
      body,
      headers: { Authorization: `Token ${this.token}`, Accept: 'application/json' },
    });
    if (!ok.includes(response.status)) {
      const text = await response.text().catch(() => '');
      throw new Error(`${method} ${url}: HTTP ${response.status} ${text.slice(0, 500)}`);
    }
    return response;
  }

  async json(pathOrUrl, options) {
    return (await this.request(pathOrUrl, options)).json();
  }

  // The component's translations, the source language's included.
  async translations() {
    const all = [];
    for (let next = `components/${this.component}/translations/`; next; ) {
      const page = await this.json(next);
      all.push(...page.results);
      next = page.next;
    }
    return all;
  }

  async download(translation) {
    return (await this.request(translation.file_url)).text();
  }

  // Replaces a translation's file with `text`, and waits until Weblate has
  // processed it.
  async upload(translation, text) {
    const form = new FormData();
    form.set('file', new Blob([text], { type: 'application/xml' }), `${translation.language_code}.xliff`);
    form.set('method', 'replace');
    form.set('background', 'true');
    const response = await this.request(translation.file_url, { method: 'POST', body: form, ok: [200, 202] });
    const result = await response.json();
    if (response.status === 202) await this.wait(result.task_url);
  }

  async wait(taskUrl) {
    const deadline = Date.now() + TASK_TIMEOUT_MS;
    for (let delay = 1000; ; delay = Math.min(delay * 2, 15000)) {
      const task = await this.json(taskUrl);
      if (task.completed) {
        if (task.result?.error || task.result?.result === false) {
          throw new Error(`Weblate task ${taskUrl} failed: ${JSON.stringify(task.result)}`);
        }
        return task.result;
      }
      if (Date.now() > deadline) throw new Error(`Weblate task ${taskUrl} didn't finish in time`);
      await this.sleep(delay);
    }
  }

  async addLanguage(language) {
    const form = new FormData();
    form.set('language_code', language);
    const result = await this.json(`components/${this.component}/translations/`, { method: 'POST', body: form, ok: [200, 201] });
    return result.data ?? result;
  }
}

/**
 * Syncs `source` (en.yaml, as compileSource() compiles it) and
 * `translations` (the JSON in src/locales/ by language, as text) with
 * Weblate. Returns { uploaded, translations, warnings }: the languages
 * whose files it uploaded, and the text of src/locales/<language>.json for
 * every language that Weblate has. With `dryRun`, uploads nothing.
 */
export async function sync(weblate, source, translations, { dryRun = false, log = () => {} } = {}) {
  const warnings = [];
  const remote = await weblate.translations();
  const byLanguage = new Map(remote.map((t) => [t.language_code, t]));

  // A language that has translations in git but not on Weblate yet, such
  // as one translated before Weblate, gets added there.
  const missing = Object.keys(translations).filter((language) => !byLanguage.has(language) && language !== SOURCE_LANGUAGE);
  const pending = [];
  for (const language of [...byLanguage.keys(), ...missing].sort()) {
    if (language === SOURCE_LANGUAGE) continue;
    const translation = byLanguage.get(language);
    const existing = translation ? await weblate.download(translation) : undefined;
    const seed = translation ? {} : JSON.parse(translations[language]);
    pending.push({ language, translation, existing, merged: mergeXliff(source, language, { existing, seed }) });
  }

  const changed = pending.filter((p) => p.merged !== p.existing);
  if (!dryRun) {
    for (const p of changed) {
      p.translation ??= await weblate.addLanguage(p.language);
      log(`uploading ${p.language}`);
      await weblate.upload(p.translation, p.merged);
    }
  }

  const out = {};
  for (const p of pending) {
    const read = readXliff(p.merged);
    const checked = compileTranslation(p.language, JSON.stringify(read.messages), source);
    warnings.push(...checked.warnings);
    out[p.language] = translationJson(source, checked.messages);
  }
  return { uploaded: dryRun ? [] : changed.map((p) => p.language), translations: out, warnings };
}
