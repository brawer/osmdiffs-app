// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import { compile, compileSource, readSources } from './messages.mjs';

const SOURCE = `
class.food:
  message: Food & drink
  note: A kind of place.
edits.count: "{$count} edits"
`;

describe('compileSource', () => {
  it('reads plain messages and messages with notes', () => {
    const { messages, notes, variables, errors } = compileSource(SOURCE);
    expect(errors).toBeUndefined();
    expect(messages).toEqual({ 'class.food': 'Food & drink', 'edits.count': '{$count} edits' });
    expect(notes).toEqual({ 'class.food': 'A kind of place.' });
    expect([...variables['edits.count']]).toEqual(['count']);
  });

  it('reads examples of the variables, and adds them to the note', () => {
    const text = (examples) => `a: { message: "{$distance} east", note: A shift., examples: ${examples} }`;
    const { examples, notes, errors } = compileSource(text('{ distance: 165 m }'));
    expect(errors).toBeUndefined();
    expect(examples).toEqual({ a: { distance: '165 m' } });
    expect(notes).toEqual({ a: 'A shift. {$distance} is, for example, “165 m”.' });
    expect(compileSource(text('{ length: 165 m }')).errors[0]).toContain('has examples for {$length}, which');
    expect(compileSource(text('165 m')).errors[0]).toContain('examples must be a mapping');
    expect(compileSource(text('{ distance: 165 }')).errors[0]).toContain('examples must be a mapping');
  });

  it('does not count .local variables as the code’s', () => {
    const { variables } = compileSource('a: ".local $n = {$count :number} {{{$n} items}}"');
    expect([...variables.a]).toEqual(['count']);
  });

  it('reports bad ids, shapes and MessageFormat syntax', () => {
    const { errors } = compileSource(`
Class.Food: Food
a.b:
  message: Fine
  hint: nope
c: { note: no message }
d: "{$unclosed"
e: ""
`);
    expect(errors).toHaveLength(5);
    expect(errors[0]).toMatch(/^Class\.Food: ids are lowercase/);
    expect(errors[1]).toMatch(/^a\.b: unknown hint/);
    expect(errors[2]).toMatch(/^c: must be a message/);
    expect(errors[3]).toMatch(/^d: /);
    expect(errors[4]).toMatch(/^e: message is empty/);
  });

  it('reports YAML that is not a mapping', () => {
    expect(compileSource('- a\n- b\n').errors).toEqual(['must be a mapping from message ids to messages']);
    expect(compileSource('a: [').errors).toHaveLength(1);
  });
});

describe('compile', () => {
  it('keeps good translations and drops bad ones with a warning', () => {
    const { data, warnings } = compile({
      source: SOURCE,
      translations: {
        de: JSON.stringify({
          'class.food': 'Essen & Trinken',
          'edits.count': '{$anzahl} Änderungen',
        }),
        'de-CH': JSON.stringify({ 'class.food': '', 'gone.away': 'Weg' }),
        fr: JSON.stringify({ 'edits.count': '{$count modifications' }),
        it: JSON.stringify({ 'edits.count': '{$count} modifiche' }),
      },
    });
    expect(data).toEqual({
      en: { 'class.food': 'Food & drink', 'edits.count': '{$count} edits' },
      de: { 'class.food': 'Essen & Trinken' },
      it: { 'edits.count': '{$count} modifiche' },
    });
    expect(warnings).toHaveLength(3);
    expect(warnings[0]).toBe("de.json: edits.count: uses {$anzahl}, which the English message doesn't have");
    expect(warnings[1]).toBe('de-CH.json: gone.away: not in en.yaml');
    expect(warnings[2]).toMatch(/^fr\.json: edits\.count: /);
  });

  it('wants translation files named by canonical BCP 47 tags', () => {
    const translations = { de_CH: '{}', 'de-ch': '{}', en: '{}', xx: '[]' };
    const { warnings } = compile({ source: SOURCE, translations });
    expect(warnings).toEqual([
      'de_CH.json: the file name is not a BCP 47 language tag',
      'de-ch.json: the file name should be de-CH.json',
      'en.json: English is in en.yaml',
      'xx.json: must be an object from message ids to messages',
    ]);
  });

  it('stops on problems in en.yaml', () => {
    expect(compile({ source: 'a: "{"', translations: {} }).errors).toHaveLength(1);
  });

  it('has an example for every variable in the real en.yaml', () => {
    const { variables, examples } = compileSource(readSources().source);
    const missing = Object.keys(variables).flatMap((id) => [...variables[id]].filter((v) => !(v in examples[id])).map((v) => `${id}: ${v}`));
    expect(missing).toEqual([]);
  });

  it('compiles the real catalogs without problems', () => {
    const { errors, warnings, data } = compile(readSources());
    expect(errors).toBeUndefined();
    expect(warnings).toEqual([]);
    expect(Object.keys(data)[0]).toBe('en');
  });
});
