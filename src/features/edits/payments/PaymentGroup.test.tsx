// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT
// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ContactCard, { PAYMENT_OPEN } from '../ContactCard.tsx';
import type { Decisions, LineDecision } from '../plan.ts';
import { sheetRows } from '../sheetRows.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const osm = {
  name: 'Coop Pronto',
  shop: 'convenience',
  'addr:country': 'CH',
  'payment:cash': 'yes',
  'payment:visa': 'yes',
  'payment:american_express': 'no',
  'payment:coop_supercard': 'yes',
  'payment:cash:denominations': '10 20 50',
};
const atp = { name: 'Coop Pronto', 'payment:american_express': 'yes', 'payment:twint': 'yes' };

// The text of an element, its parts' texts joined by spaces.
function text(el: Element | null | undefined): string | undefined {
  if (!el) return undefined;
  const parts: string[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) parts.push(node.textContent ?? '');
  return parts.map((p) => p.trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ');
}

describe('PaymentGroup', () => {
  let container: HTMLDivElement;
  let root: Root;
  let decided: Record<string, LineDecision | undefined>;
  let reviewed: string[];
  let open: string | undefined;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    decided = {};
    reviewed = [];
    open = undefined;
    // jsdom has no layout.
    window.requestAnimationFrame = (cb) => {
      cb(0);
      return 0;
    };
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  function draw(decisions: Decisions = {}, withAtp = true) {
    act(() =>
      root.render(
        <ContactCard
          rows={sheetRows([], osm, withAtp ? atp : undefined)}
          decisions={decisions}
          reviewed={new Set(reviewed)}
          open={open}
          onOpen={(key) => {
            open = key;
            draw(decisions, withAtp);
          }}
          onDecide={(key, decision) => {
            decided[key] = decision;
          }}
          onReview={(key) => reviewed.push(key)}
          mark={{ class: 'shopping' }}
          osmHead={{ href: 'https://www.openstreetmap.org/node/1' }}
          atpHead={withAtp ? { href: 'https://alltheplaces.xyz/', name: 'Coop' } : undefined}
          labelOf={() => undefined}
          warnedKeys={new Set()}
        />,
      ),
    );
  }

  const cell = (key: string) => container.querySelector<HTMLButtonElement>(`.pay-cell[data-key="${key}"]`)!;
  const click = (el: Element) => act(() => (el as HTMLElement).click());
  const key = (el: Element, k: string) =>
    act(() => {
      el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    });

  it('shows the place’s methods as a grid at rest, yellow while any waits for review', () => {
    draw();
    const group = container.querySelector('.pay')!;
    expect(text(group.querySelector('.card__group-title'))).toBe('Payment Differs');
    expect(group.querySelector('.pay-rest--review')).not.toBeNull();
    const cells = [...group.querySelectorAll('.pay-rest__cell:not(.pay-rest__cell--filler)')];
    expect(cells.map((c) => c.getAttribute('title') ?? text(c))).toEqual([
      'Cash: accepted',
      'Visa: accepted',
      'American Express: not accepted',
      'Coop Supercard',
    ]);
    expect(cells[2]!.classList).toContain('pay-rest__cell--no');
    // The modifier stays a plain tag among the others.
    expect(container.querySelector('.pay')!.textContent).not.toContain('denominations');
  });

  it('is calm without a source to compare with', () => {
    draw({}, false);
    expect(text(container.querySelector('.pay .card__group-title'))).toBe('Payment');
    expect(container.querySelector('.pay-rest--review')).toBeNull();
  });

  it('opens the editor, cycles a method on a tap, and writes it on Done', () => {
    draw();
    click(container.querySelector('.pay-rest')!);
    expect(open).toBe(PAYMENT_OPEN);
    expect(container.querySelector('.pay-editor')).not.toBeNull();
    expect(text(container.querySelector('.pay-editor__review'))).toBe('2 to review');

    // Visa: accepted → not accepted → unknown.
    expect(cell('payment:visa').classList).toContain('pay-cell--yes');
    click(cell('payment:visa'));
    expect(cell('payment:visa').classList).toContain('pay-cell--no');
    expect(cell('payment:visa').classList).toContain('pay-cell--changed');
    click(cell('payment:visa'));
    expect(cell('payment:visa').classList).toContain('pay-cell--unknown');
    // Mastercard, which the place has no tag for: accepted.
    click(cell('payment:mastercard'));
    expect(decided).toEqual({});
    click(container.querySelector('.pay-editor__done')!);
    expect(decided).toEqual({
      'payment:visa': { kind: 'remove' },
      'payment:mastercard': { kind: 'set', value: 'yes' },
    });
    expect(open).toBeUndefined();
  });

  it('forgets everything on Cancel', () => {
    open = PAYMENT_OPEN;
    draw();
    click(cell('payment:visa'));
    click(container.querySelector('.pay-editor__cancel')!);
    expect(decided).toEqual({});
    expect(open).toBeUndefined();
  });

  it('sets methods with Y, N and Delete', () => {
    open = PAYMENT_OPEN;
    draw();
    key(cell('payment:cash'), 'n');
    key(cell('payment:visa'), 'Delete');
    key(cell('payment:mastercard'), 'y');
    click(container.querySelector('.pay-editor__done')!);
    expect(decided).toEqual({
      'payment:cash': { kind: 'set', value: 'no' },
      'payment:visa': { kind: 'remove' },
      'payment:mastercard': { kind: 'set', value: 'yes' },
    });
  });

  it('shows the source’s value on a yellow cell, and settles it from the menu', () => {
    open = PAYMENT_OPEN;
    draw();
    const amex = cell('payment:american_express');
    expect(amex.classList).toContain('pay-cell--review');
    // OpenStreetMap says no; the source says yes, in the yellow tab.
    expect(amex.classList).toContain('pay-cell--no');
    expect(text(amex.querySelector('.pay-cell__source'))).toBe('✓');
    // A new method, only in the source, waits for review too.
    expect(cell('payment:twint').classList).toContain('pay-cell--review');

    click(amex);
    const menu = container.querySelector('.pay-menu')!;
    expect(text(menu.querySelector('.pay-menu__head'))).toBe('American Express payment:american_express=no');
    const options = [...menu.querySelectorAll('.pay-menu__option')];
    expect(options.map(text)).toEqual([
      'OpenStreetMap ✕ Not accepted',
      'Coop ✓ Accepted',
      '✓ Accepted Y',
      '✕ Not accepted N',
      '– Unknown, no tag Del',
    ]);
    click(options[1]!);
    expect(container.querySelector('.pay-menu')).toBeNull();
    expect(cell('payment:american_express').classList).not.toContain('pay-cell--review');
    expect(text(container.querySelector('.pay-editor__review'))).toBe('1 to review');
    click(container.querySelector('.pay-editor__done')!);
    expect(decided).toEqual({ 'payment:american_express': { kind: 'set', value: 'yes' } });
    expect(reviewed).toEqual(['payment:american_express']);
  });

  it('opens the menu with Enter', () => {
    open = PAYMENT_OPEN;
    draw();
    key(cell('payment:visa'), 'Enter');
    expect(text(container.querySelector('.pay-menu__head'))).toBe('Visa payment:visa=yes');
  });

  it('shows tags that the config doesn’t know under Others', () => {
    open = PAYMENT_OPEN;
    draw();
    const others = [...container.querySelectorAll('.pay-editor__section')].find((s) => text(s.querySelector('h4')) === 'Others');
    expect(others?.querySelector('[data-key="payment:coop_supercard"]')).not.toBeNull();
  });

  it('writes payment:others=no for That’s all', () => {
    open = PAYMENT_OPEN;
    draw();
    const box = container.querySelector<HTMLInputElement>('.pay-editor__all input')!;
    click(box);
    expect(cell('payment:mastercard').classList).toContain('pay-cell--implied');
    click(container.querySelector('.pay-editor__done')!);
    expect(decided).toEqual({ 'payment:others': { kind: 'set', value: 'no' } });
  });

  describe('search', () => {
    async function type(value: string) {
      const input = container.querySelector<HTMLInputElement>('.pay-search input')!;
      await act(async () => {
        input.focus();
        const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        setValue.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      return [...container.querySelectorAll('.pay-search__item')];
    }

    it('offers the kinds not shown yet before typing', async () => {
      open = PAYMENT_OPEN;
      draw();
      const items = await type('');
      const kinds = items.map((i) => text(i.querySelector('.pay-search__text > span')));
      expect(kinds).toContain('Crypto');
      expect(kinds).not.toContain('Cash');
      await act(async () => (items.find((i) => i.textContent?.includes('Crypto')) as HTMLElement).click());
      expect([...container.querySelectorAll('.pay-editor__kind')].map(text)).toContain('Crypto');
    });

    it('finds a method by name and adds it as accepted', async () => {
      open = PAYMENT_OPEN;
      draw();
      const items = await type('bitcoin');
      expect(text(items[0])).toBe('Bitcoin Crypto · payment:onchain');
      await act(async () => (items[0] as HTMLElement).click());
      expect(cell('payment:onchain').classList).toContain('pay-cell--yes');
      click(container.querySelector('.pay-editor__done')!);
      expect(decided).toEqual({ 'payment:onchain': { kind: 'set', value: 'yes' } });
    });

    it('adds a well-formed key only after payment:', async () => {
      open = PAYMENT_OPEN;
      draw();
      expect((await type('Foo Bar')).map(text)).toEqual([]);
      const items = await type('payment:foo_bar');
      expect(items.map(text)).toEqual(['Add payment:foo_bar Others']);
      expect((await type('payment:cash:denominations')).map(text)).toEqual([]);
      await type('payment:foo_bar');
      const input = container.querySelector<HTMLInputElement>('.pay-search input')!;
      key(input, 'Enter');
      expect(cell('payment:foo_bar').classList).toContain('pay-cell--yes');
    });
  });

  it('keeps new keys on the card after Done', () => {
    const decisions: Decisions = { 'payment:twint': { kind: 'set', value: 'yes' }, 'payment:mastercard': { kind: 'set', value: 'yes' } };
    draw(decisions, false);
    const titles = [...container.querySelectorAll('.pay-rest__cell')].map((c) => c.getAttribute('title'));
    expect(titles).toContain('Mastercard: accepted');
    expect(titles).toContain('TWINT: accepted');
    expect(text(container.querySelector('.pay .card__group-title'))).toBe('Payment Edited');
  });

  it('adds the local name to the menu and search, for the place’s country', async () => {
    act(() =>
      root.render(
        <ContactCard
          rows={sheetRows([], { shop: 'kiosk', 'addr:country': 'RU', 'payment:mir': 'yes' }, undefined)}
          decisions={{}}
          open={PAYMENT_OPEN}
          onOpen={() => {}}
          onDecide={() => {}}
          mark={{ class: 'shopping' }}
          osmHead={{ href: 'https://www.openstreetmap.org/node/1' }}
          atpHead={undefined}
          labelOf={() => undefined}
          warnedKeys={new Set()}
        />,
      ),
    );
    expect(cell('payment:mir').getAttribute('title')).toBe('Mir · Мир: accepted · payment:mir');
    key(cell('payment:mir'), 'Enter');
    expect(text(container.querySelector('.pay-menu__head b'))).toBe('Mir · Мир');
    const input = container.querySelector<HTMLInputElement>('.pay-search input')!;
    await act(async () => {
      input.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'troika');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(text(container.querySelector('.pay-search__item .pay-search__text > span'))).toBe('Troika · Тройка');
  });

  it('replaces the deprecated payment:none', () => {
    act(() =>
      root.render(
        <ContactCard
          rows={sheetRows([], { amenity: 'toilets', 'payment:none': 'yes' }, undefined)}
          decisions={{}}
          open={PAYMENT_OPEN}
          onOpen={() => {}}
          onDecide={(k, d) => {
            decided[k] = d;
          }}
          mark={{ class: 'infrastructure' }}
          osmHead={{ href: 'https://www.openstreetmap.org/node/1' }}
          atpHead={undefined}
          labelOf={() => undefined}
          warnedKeys={new Set()}
        />,
      ),
    );
    click([...container.querySelectorAll('.pay-editor__warn button')].find((b) => b.textContent === 'Replace with fee=no')!);
    click(container.querySelector('.pay-editor__done')!);
    expect(decided).toEqual({ 'payment:none': { kind: 'remove' }, fee: { kind: 'set', value: 'no' } });
  });

  it('spells out payment:x=only', () => {
    act(() =>
      root.render(
        <ContactCard
          rows={sheetRows([], { shop: 'kiosk', 'payment:cash': 'only' }, undefined)}
          decisions={{}}
          open={PAYMENT_OPEN}
          onOpen={() => {}}
          onDecide={(k, d) => {
            decided[k] = d;
          }}
          mark={{ class: 'shopping' }}
          osmHead={{ href: 'https://www.openstreetmap.org/node/1' }}
          atpHead={undefined}
          labelOf={() => undefined}
          warnedKeys={new Set()}
        />,
      ),
    );
    expect(container.querySelector<HTMLInputElement>('.pay-editor__all input')!.checked).toBe(true);
    click(container.querySelector('.pay-editor__done')!);
    expect(decided).toEqual({ 'payment:cash': { kind: 'set', value: 'yes' }, 'payment:others': { kind: 'set', value: 'no' } });
  });

  it('cancels with Esc', () => {
    const onOpen = vi.fn();
    act(() =>
      root.render(
        <ContactCard
          rows={sheetRows([], osm, undefined)}
          decisions={{}}
          open={PAYMENT_OPEN}
          onOpen={onOpen}
          onDecide={() => {}}
          mark={{ class: 'shopping' }}
          osmHead={{ href: 'https://www.openstreetmap.org/node/1' }}
          atpHead={undefined}
          labelOf={() => undefined}
          warnedKeys={new Set()}
        />,
      ),
    );
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onOpen).toHaveBeenCalledWith(undefined);
  });
});
