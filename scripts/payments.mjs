// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Checks and compiles the payment methods (src/features/edits/payments/
// payments.yaml) into the JSON that the contact card's Payment group
// reads (payments.gen.json). See docs/payments.md.
//
// The checks are those of payments.schema.json, which a small validator
// here reads, so that the schema stays the one description of the
// format, and the rules a schema can't state: that categories, parents
// and replacements resolve, that no key belongs to two methods, that
// every logo exists, and that abstract methods have no tags in
// OpenStreetMap.
//
// Logos come from Simple Icons (CC0-1.0, the simple-icons package,
// pinned in package.json's devDependencies) and from our own drawings in
// logos/drawn/. A Simple Icons logo is one path in a 24×24 box; we crop
// the box to the path, so that wide word marks such as Visa's fill their
// cell. A drawing is kept as a small tree of SVG elements, which the app
// turns back into React elements, so that no markup is ever injected.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
import { load as loadYaml } from 'js-yaml';
import * as simpleIcons from 'simple-icons';
import { Resvg } from '@resvg/resvg-wasm';
import { initRenderer } from './sprite.mjs';

const require = createRequire(import.meta.url);

export const DIR = fileURLToPath(new URL('../src/features/edits/payments/', import.meta.url));
export const OUT = join(DIR, 'payments.gen.json');

/** Reads the config, the schema and the usage counts from DIR. */
export function readSources(dir = DIR) {
  return {
    config: loadYaml(readFileSync(join(dir, 'payments.yaml'), 'utf8')),
    schema: JSON.parse(readFileSync(join(dir, 'payments.schema.json'), 'utf8')),
    counts: JSON.parse(readFileSync(join(dir, 'osm-taginfo-counts.json'), 'utf8')).counts,
    drawn: Object.fromEntries(
      readdirSync(join(dir, 'logos/drawn'))
        .filter((f) => f.endsWith('.svg'))
        .map((f) => [f.slice(0, -4), readFileSync(join(dir, 'logos/drawn', f), 'utf8')]),
    ),
  };
}

// ---------------------------------------------------------------------
// A validator for the parts of JSON Schema that payments.schema.json uses.

function typeOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (Number.isInteger(value)) return 'integer';
  return typeof value;
}

/** The problems of `value` against `schema`, as "path: message" lines. */
export function validate(value, schema, root = schema, path = '') {
  const errors = [];
  const at = path || '(top)';
  if (schema.$ref) {
    const def = schema.$ref.replace(/^#\/\$defs\//, '');
    errors.push(...validate(value, root.$defs[def], root, path));
  }
  if ('const' in schema && value !== schema.const) errors.push(`${at}: must be ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${at}: must be one of ${schema.enum.join(', ')}`);
  if (schema.type) {
    const t = typeOf(value);
    const ok = t === schema.type || (schema.type === 'number' && t === 'integer');
    if (!ok) return [...errors, `${at}: must be ${schema.type === 'object' ? 'a mapping' : `a ${schema.type}`}`];
  }
  if (typeof value === 'string') {
    if (schema.pattern && !new RegExp(schema.pattern, 'u').test(value)) errors.push(`${at}: "${value}" doesn't match ${schema.pattern}`);
    if (schema.minLength !== undefined && value.length < schema.minLength) errors.push(`${at}: too short`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push(`${at}: longer than ${schema.maxLength}`);
  }
  if (typeof value === 'number' && schema.minimum !== undefined && value < schema.minimum) {
    errors.push(`${at}: must be ${schema.minimum} or more`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${at}: needs ${schema.minItems} or more`);
    if (schema.uniqueItems && new Set(value.map((v) => JSON.stringify(v))).size !== value.length) {
      errors.push(`${at}: has duplicates`);
    }
    if (schema.items) value.forEach((v, i) => errors.push(...validate(v, schema.items, root, `${path}[${i}]`)));
  }
  if (typeOf(value) === 'object') {
    for (const key of schema.required ?? []) if (!(key in value)) errors.push(`${at}: needs ${key}`);
    for (const [key, v] of Object.entries(value)) {
      const sub = path ? `${path}.${key}` : key;
      if (schema.propertyNames) {
        for (const e of validate(key, schema.propertyNames, root, sub)) errors.push(e);
      }
      if (schema.properties?.[key]) errors.push(...validate(v, schema.properties[key], root, sub));
      else if (schema.additionalProperties === false) errors.push(`${sub}: unknown field`);
      else if (typeof schema.additionalProperties === 'object') {
        errors.push(...validate(v, schema.additionalProperties, root, sub));
      }
    }
  }
  return errors;
}

// ---------------------------------------------------------------------
// Rules beyond the schema.

const SIMPLE_ICONS = new Map(
  Object.values(simpleIcons)
    .filter((icon) => icon && typeof icon === 'object' && 'slug' in icon)
    .map((icon) => [icon.slug, icon]),
);

/** The problems that the schema can't find; assumes a valid schema. */
export function checkRules({ config, counts, drawn }) {
  const errors = [];
  const methods = config.methods;
  const owner = new Map();
  for (const [id, m] of Object.entries(methods)) {
    const where = `methods.${id}`;
    if (!config.categories[m.category]) errors.push(`${where}.category: no category ${m.category}`);
    for (const p of m.parents ?? []) {
      if (p === id) errors.push(`${where}.parents: names itself`);
      else if (!methods[p]) errors.push(`${where}.parents: no method ${p}`);
    }
    if (m.replaced_by !== undefined) {
      if (m.status !== 'deprecated') errors.push(`${where}.replaced_by: only for status: deprecated`);
      if (!methods[m.replaced_by]) errors.push(`${where}.replaced_by: no method ${m.replaced_by}`);
    }
    for (const key of [id, ...(m.osm_keys ?? [])]) {
      if (owner.has(key)) errors.push(`${where}: payment:${key} also belongs to ${owner.get(key)}`);
      else owner.set(key, id);
    }
    if (m.logo) {
      const [set, name] = m.logo.split('/');
      if (set === 'simple-icons' && !SIMPLE_ICONS.has(name)) errors.push(`${where}.logo: Simple Icons has no ${name}`);
      if (set === 'drawn' && !(name in drawn)) errors.push(`${where}.logo: no logos/drawn/${name}.svg`);
    }
    if (m.abstract) {
      for (const key of [id, ...(m.osm_keys ?? [])]) {
        if (counts[key]) errors.push(`${where}: abstract, but OpenStreetMap has ${counts[key]} payment:${key} tags`);
      }
    }
  }
  return errors;
}

// ---------------------------------------------------------------------
// Logos.

const round = (x) => Math.round(x * 1000) / 1000;

/** A Simple Icons logo, its box cropped to the path. */
export function simpleIconLogo(slug) {
  const icon = SIMPLE_ICONS.get(slug);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${icon.path}"/></svg>`;
  const resvg = new Resvg(svg);
  const box = resvg.getBBox();
  resvg.free();
  const viewBox = box ? [box.x, box.y, box.width, box.height].map(round).join(' ') : '0 0 24 24';
  return { viewBox, d: icon.path, color: `#${icon.hex}`, title: icon.title };
}

// The elements and attributes a drawing may use.
const ELEMENTS = new Set(['g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'text']);
const ATTRIBUTES = new Set([
  'd', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'width', 'height', 'points',
  'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'opacity', 'transform',
  'font-family', 'font-weight', 'font-size', 'text-anchor', 'letter-spacing',
]);

/** A drawing as { viewBox, attrs, children }, each child [tag, attrs, children or text]. */
export function drawnLogo(name, source) {
  const doc = new JSDOM(source, { contentType: 'image/svg+xml' }).window.document;
  const svg = doc.documentElement;
  if (svg.localName !== 'svg' || !svg.getAttribute('viewBox')) throw new Error(`logos/drawn/${name}.svg: no <svg viewBox>`);
  const attrs = (el) => {
    const out = {};
    for (const a of el.attributes) {
      if (a.name === 'xmlns' || a.name === 'viewBox') continue;
      if (!ATTRIBUTES.has(a.name)) throw new Error(`logos/drawn/${name}.svg: attribute ${a.name} isn't allowed`);
      out[a.name] = a.value;
    }
    return out;
  };
  const tree = (el) =>
    [...el.children].map((child) => {
      if (!ELEMENTS.has(child.localName)) throw new Error(`logos/drawn/${name}.svg: <${child.localName}> isn't allowed`);
      return [child.localName, attrs(child), child.localName === 'text' ? child.textContent : tree(child)];
    });
  return { viewBox: svg.getAttribute('viewBox'), attrs: attrs(svg), children: tree(svg) };
}

// ---------------------------------------------------------------------
// Languages by country, for the name that people use there.

const OFFICIAL = new Set(['official', 'de_facto_official']);

/**
 * Each country's official languages, as BCP 47 tags, most-spoken first,
 * from CLDR's territory data (the cldr-core package): zh-Hant for
 * Taiwan, de, fr and it for Switzerland. Languages official only in a
 * region of the country, such as Tatar in Russia, are left out.
 */
export function officialLanguages() {
  const info = require('cldr-core/supplemental/territoryInfo.json').supplemental.territoryInfo;
  const out = {};
  for (const [country, t] of Object.entries(info)) {
    if (!/^[A-Z]{2}$/.test(country)) continue;
    const langs = Object.entries(t.languagePopulation ?? {})
      .filter(([, v]) => OFFICIAL.has(v._officialStatus))
      .sort(([, a], [, b]) => Number(b._populationPercent) - Number(a._populationPercent))
      .map(([lang]) => lang.replace(/_/g, '-'));
    if (langs.length) out[country] = langs;
  }
  return out;
}

// ---------------------------------------------------------------------

/**
 * Checks the sources and compiles them. Returns { errors } if they have
 * problems, else { data }, the contents of payments.gen.json. Call
 * initRenderer() from sprite.mjs first.
 */
export function compile(sources) {
  const errors = validate(sources.config, sources.schema);
  if (errors.length) return { errors };
  const rules = checkRules(sources);
  if (rules.length) return { errors: rules };
  const { config, counts, drawn } = sources;

  const logos = {};
  for (const m of Object.values(config.methods)) {
    if (!m.logo || logos[m.logo]) continue;
    const [set, name] = m.logo.split('/');
    logos[m.logo] = set === 'simple-icons' ? simpleIconLogo(name) : drawnLogo(name, drawn[name]);
  }

  const categories = Object.entries(config.categories)
    .sort(([, a], [, b]) => a.order - b.order)
    .map(([id, c]) => ({ id, name: c.name }));

  const methods = Object.entries(config.methods).map(([id, m]) => {
    const keys = [id, ...(m.osm_keys ?? [])];
    const out = {
      id,
      name: m.name,
      keys,
      category: m.category,
      regions: m.regions,
      uses: keys.reduce((n, k) => n + (counts[k] ?? 0), 0),
    };
    if (m.aliases) out.aliases = m.aliases;
    if (m.logo) {
      out.logo = m.logo;
      out.dark = m.dark ?? (m.logo.startsWith('simple-icons/') ? 'auto' : 'none');
    }
    if (m.short) out.short = m.short;
    if (m.label === false) out.label = false;
    if (m.parents) out.parents = m.parents;
    if (m.priority) out.priority = m.priority;
    if (m.status) out.status = m.status;
    if (m.replaced_by) out.replacedBy = m.replaced_by;
    if (m.abstract) out.abstract = true;
    return out;
  });

  // The languages only of countries where some method has a name of its
  // own, which is all that the app looks them up for.
  const named = new Set(
    Object.values(config.methods).flatMap((m) => Object.keys(m.name).filter((k) => k !== 'default').map((k) => k.split('-')[0])),
  );
  const languages = Object.fromEntries(
    Object.entries(officialLanguages()).filter(([, langs]) => langs.some((l) => named.has(l.split('-')[0]))),
  );

  return { data: { version: config.version, categories, methods, logos, languages } };
}

export { initRenderer };
