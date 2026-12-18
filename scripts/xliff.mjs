// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Converts the interface's message catalogs (messages.mjs) to and from
// XLIFF 2.0, the format in which Weblate holds them (osmdiffs-app#124).
//
// Weblate keeps one XLIFF file per language, with each message's English
// source next to its translation, and the translators' work in progress:
// which translations need another look, and which ones a machine made.
// So rather than writing those files afresh from the JSON in git, which
// would lose that, mergeXliff() takes the file as Weblate has it and
// brings it up to date with en.yaml: it adds new messages, drops removed
// ones, and marks a translation for review when its English changed.
// readXliff() takes the finished translations out of such a file, for
// src/locales/<language>.json.
//
// Messages stay MessageFormat 2 text, such as "{$count} edits", in
// <source> and <target>; Weblate doesn't know MF2, so translators see and
// edit it as it is.
//
// Weblate reads XLIFF 2.0 with Translate Toolkit, which keeps a
// translation's state in the <segment>'s state attribute, as the standard
// says, but Weblate itself also writes and reads XLIFF 1.2's states, such
// as "needs-translation", on <target>. Both are read here, and both are
// written for a translation that needs review, so that Weblate sees it.
//
// Notes go in <unit>, where XLIFF 2.0 puts them. Translate Toolkit 3.21
// looks for them in <segment> instead, so Weblate doesn't show them to
// translators yet (https://github.com/translate/translate/issues/6856).

import { JSDOM } from 'jsdom';
import { SOURCE_LANGUAGE } from './messages.mjs';

const NS = 'urn:oasis:names:tc:xliff:document:2.0';
const XML_NS = 'http://www.w3.org/XML/1998/namespace';

// The <file> that holds the messages; Weblate keeps whatever id it finds.
const FILE_ID = 'messages';

// What Weblate counts as a translation that still needs work.
const TARGET_NEEDS_WORK = new Set(['new', 'needs-translation', 'needs-adaptation', 'needs-l10n']);

// The note on a message that comes from en.yaml, as opposed to any other
// note that a file may have.
const NOTE_CATEGORY = 'description';

const { window } = new JSDOM('');

function parse(text) {
  const doc = new window.DOMParser().parseFromString(text, 'application/xml');
  const error = doc.getElementsByTagName('parsererror')[0];
  if (error) throw new Error(`not well-formed XML: ${error.textContent.trim().split('\n')[0]}`);
  const root = doc.documentElement;
  if (root.namespaceURI !== NS || root.localName !== 'xliff') throw new Error('not an XLIFF 2.0 file');
  return root;
}

function children(element, name) {
  return [...element.children].filter((c) => c.namespaceURI === NS && c.localName === name);
}

function child(element, name) {
  return children(element, name)[0];
}

// Each unit of an XLIFF file by id: its translation, the attributes that
// carry its state, and whether it is meant to be translated. Only the
// first segment counts, since our messages each have one.
function readUnits(root) {
  const units = new Map();
  for (const file of children(root, 'file')) {
    for (const unit of file.getElementsByTagNameNS(NS, 'unit')) {
      const id = unit.getAttribute('id');
      const segment = child(unit, 'segment');
      if (!id || !segment) continue;
      const target = child(segment, 'target');
      units.set(id, {
        source: child(segment, 'source')?.textContent ?? '',
        target: target?.textContent ?? '',
        segmentState: segment.getAttribute('state'),
        subState: segment.getAttribute('subState'),
        targetState: target?.getAttribute('state') ?? null,
        stateQualifier: target?.getAttribute('state-qualifier') ?? null,
        translate: unit.getAttribute('translate'),
      });
    }
  }
  return units;
}

function needsWork(unit) {
  return unit.segmentState === 'initial' || (unit.targetState !== null && TARGET_NEEDS_WORK.has(unit.targetState));
}

/**
 * The finished translations in an XLIFF file from Weblate: { language,
 * messages }, where language is the file's trgLang and messages are by
 * id. Leaves out what is untranslated or needs work.
 */
export function readXliff(text) {
  const root = parse(text);
  const language = root.getAttribute('trgLang');
  if (!language) throw new Error('has no trgLang');
  const messages = {};
  for (const [id, unit] of readUnits(root)) {
    if (unit.target === '' || needsWork(unit) || unit.translate === 'no') continue;
    messages[id] = unit.target;
  }
  return { language, messages };
}

/**
 * An XLIFF file for `language` with the messages of en.yaml, as compiled
 * by compileSource(), in its order and with its notes. Translations come
 * from `existing`, the language's file as Weblate has it, with their
 * states; a translation whose English source has changed since is marked
 * for review. Without an existing file, translations come from `seed`,
 * such as the language's JSON in git. For the source language, makes the
 * template for new translations, without targets.
 */
export function mergeXliff(source, language, { existing, seed = {} } = {}) {
  const old = existing === undefined ? new Map() : readUnits(parse(existing));
  const doc = window.document.implementation.createDocument(NS, 'xliff', null);
  const root = doc.documentElement;
  root.setAttribute('version', '2.0');
  root.setAttribute('srcLang', SOURCE_LANGUAGE);
  const template = language === SOURCE_LANGUAGE;
  if (!template) root.setAttribute('trgLang', language);
  const file = doc.createElementNS(NS, 'file');
  file.setAttribute('id', FILE_ID);
  file.setAttributeNS(XML_NS, 'xml:space', 'preserve');
  root.append('\n  ', file, '\n');

  const add = (parent, name, indent, text) => {
    const element = doc.createElementNS(NS, name);
    if (text !== undefined) element.textContent = text;
    parent.append(`\n${indent}`, element);
    return element;
  };

  for (const [id, message] of Object.entries(source.messages)) {
    const unit = add(file, 'unit', '    ');
    unit.setAttribute('id', id);
    const before = old.get(id);
    if (before?.translate) unit.setAttribute('translate', before.translate);
    const note = source.notes[id];
    if (note !== undefined) {
      const notes = add(unit, 'notes', '      ');
      add(notes, 'note', '        ', note).setAttribute('category', NOTE_CATEGORY);
      notes.append('\n      ');
    }
    const segment = add(unit, 'segment', '      ');
    add(segment, 'source', '        ', message);

    let target;
    if (template) {
      target = undefined;
    } else if (before) {
      target = before.target === '' ? undefined : { ...before };
      if (target && before.source !== message) {
        target.segmentState = 'initial';
        target.targetState = 'needs-translation';
        target.subState = null;
      }
    } else if (existing === undefined && seed[id]) {
      target = { target: seed[id], segmentState: 'translated', targetState: null, subState: null, stateQualifier: null };
    }
    if (target) {
      if (target.segmentState) segment.setAttribute('state', target.segmentState);
      if (target.subState) segment.setAttribute('subState', target.subState);
      const element = add(segment, 'target', '        ', target.target);
      if (target.targetState) element.setAttribute('state', target.targetState);
      if (target.stateQualifier) element.setAttribute('state-qualifier', target.stateQualifier);
    }
    segment.append('\n      ');
    unit.append('\n    ');
  }
  file.append('\n  ');
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new window.XMLSerializer().serializeToString(root)}\n`;
}

/**
 * The text of src/locales/<language>.json for a language's translations,
 * in the order of en.yaml, leaving out messages that en.yaml no longer has.
 */
export function translationJson(source, messages) {
  const ordered = {};
  for (const id of Object.keys(source.messages)) {
    if (Object.hasOwn(messages, id) && messages[id] !== '') ordered[id] = messages[id];
  }
  return JSON.stringify(ordered, null, 2) + '\n';
}
