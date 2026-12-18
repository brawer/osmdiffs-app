// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import { compileSource } from './messages.mjs';
import { mergeXliff, readXliff, translationJson } from './xliff.mjs';

const SOURCE = compileSource(`
class.food:
  message: Food & drink
  note: A kind of place.
class.tree: Trees
edits.count: "{$count} edits <new>"
`);

// A German file as Weblate might have it, with the states it writes.
const WEBLATE_DE = `<?xml version="1.0" encoding="UTF-8"?>
<xliff xmlns="urn:oasis:names:tc:xliff:document:2.0" version="2.0" srcLang="en" trgLang="de">
  <file id="messages">
    <unit id="class.food">
      <segment state="reviewed">
        <source>Food &amp; drink</source>
        <target state="final">Essen &amp; Trinken</target>
      </segment>
    </unit>
    <unit id="class.tree">
      <segment state="translated">
        <source>Tree</source>
        <target state="translated" state-qualifier="leveraged-mt">Baum</target>
      </segment>
    </unit>
    <unit id="edits.count">
      <segment state="translated">
        <source>{$count} edits &lt;new&gt;</source>
        <target state="needs-translation">{$count} Änderungen</target>
      </segment>
    </unit>
    <unit id="gone.away">
      <segment><source>Gone</source><target>Weg</target></segment>
    </unit>
  </file>
</xliff>
`;

describe('mergeXliff', () => {
  it('makes the template, with notes and without targets', () => {
    const xliff = mergeXliff(SOURCE, 'en');
    expect(xliff).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<xliff xmlns="urn:oasis:names:tc:xliff:document:2.0" version="2.0" srcLang="en">
  <file id="messages" xml:space="preserve">
    <unit id="class.food">
      <notes>
        <note category="description">A kind of place.</note>
      </notes>
      <segment>
        <source>Food &amp; drink</source>
      </segment>
    </unit>
    <unit id="class.tree">
      <segment>
        <source>Trees</source>
      </segment>
    </unit>
    <unit id="edits.count">
      <segment>
        <source>{$count} edits &lt;new&gt;</source>
      </segment>
    </unit>
  </file>
</xliff>
`);
  });

  it('starts a new language from its translations in git', () => {
    const xliff = mergeXliff(SOURCE, 'de-CH', { seed: { 'class.food': 'Ässe & Trinke', 'gone.away': 'Weg' } });
    expect(xliff).toContain('trgLang="de-CH"');
    expect(xliff).toContain(`<segment state="translated">
        <source>Food &amp; drink</source>
        <target>Ässe &amp; Trinke</target>`);
    expect(xliff).not.toContain('Weg');
    expect(readXliff(xliff)).toEqual({ language: 'de-CH', messages: { 'class.food': 'Ässe & Trinke' } });
  });

  it('keeps Weblate’s translations and states, and asks for review when the English changed', () => {
    const xliff = mergeXliff(SOURCE, 'de', { existing: WEBLATE_DE, seed: { 'class.food': 'ignored' } });
    expect(xliff).toContain(`<segment state="reviewed">
        <source>Food &amp; drink</source>
        <target state="final">Essen &amp; Trinken</target>`);
    expect(xliff).toContain(`<segment state="initial">
        <source>Trees</source>
        <target state="needs-translation" state-qualifier="leveraged-mt">Baum</target>`);
    expect(xliff).toContain('<note category="description">A kind of place.</note>');
    expect(xliff).not.toContain('gone.away');
  });

  it('gives the same file when nothing changed', () => {
    const once = mergeXliff(SOURCE, 'de', { existing: WEBLATE_DE });
    expect(mergeXliff(SOURCE, 'de', { existing: once })).toBe(once);
  });

  it('keeps units that are not to be translated', () => {
    const existing = WEBLATE_DE.replace('<unit id="class.food">', '<unit id="class.food" translate="no">');
    const xliff = mergeXliff(SOURCE, 'de', { existing });
    expect(xliff).toContain('<unit id="class.food" translate="no">');
    expect(readXliff(xliff).messages).not.toHaveProperty(['class.food']);
  });
});

describe('readXliff', () => {
  it('takes the finished translations', () => {
    expect(readXliff(WEBLATE_DE)).toEqual({
      language: 'de',
      messages: { 'class.food': 'Essen & Trinken', 'class.tree': 'Baum', 'gone.away': 'Weg' },
    });
  });

  it('leaves out translations that need work', () => {
    const initial = WEBLATE_DE.replace('<segment state="reviewed">', '<segment state="initial">');
    expect(readXliff(initial).messages).not.toHaveProperty(['class.food']);
  });

  it('rejects what is not XLIFF 2.0 for a language', () => {
    expect(() => readXliff('<xliff')).toThrow(/not well-formed/);
    expect(() => readXliff('<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2"/>')).toThrow(/not an XLIFF 2.0/);
    expect(() => readXliff(mergeXliff(SOURCE, 'en'))).toThrow(/trgLang/);
  });
});

describe('translationJson', () => {
  it('orders by en.yaml and drops what it no longer has', () => {
    const json = translationJson(SOURCE, { 'gone.away': 'Weg', 'edits.count': '{$count} Änderungen', 'class.food': 'Essen' });
    expect(json).toBe('{\n  "class.food": "Essen",\n  "edits.count": "{$count} Änderungen"\n}\n');
  });
});
