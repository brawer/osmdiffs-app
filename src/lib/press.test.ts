// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT
// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FLASH_MS, flashThen, installPressFeedback, onTapOutside } from './press.ts';

// jsdom lays nothing out: give an element a box, so that it counts as
// on screen and pointers can be inside or outside it.
function place(el: Element, left: number, top: number, width: number, height: number) {
  const rect = { left, top, right: left + width, bottom: top + height, width, height, x: left, y: top };
  el.getBoundingClientRect = () => ({ ...rect, toJSON: () => rect }) as DOMRect;
  el.getClientRects = () => [rect] as unknown as DOMRectList;
}

// jsdom has no PointerEvent; a MouseEvent with a pointerId will do.
function pointer(type: string, target: Element, x: number, y: number, pointerId = 1) {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
  Object.assign(e, { pointerId, isPrimary: true });
  target.dispatchEvent(e);
}

let button: HTMLButtonElement;
let stop: () => void;

beforeEach(() => {
  document.body.innerHTML = '<div id="box"><button type="button">OK</button></div><p id="out">elsewhere</p>';
  button = document.querySelector('button')!;
  place(button, 10, 10, 100, 40);
  stop = installPressFeedback(document);
});

afterEach(() => {
  stop();
  vi.useRealTimers();
});

describe('installPressFeedback', () => {
  it('shows a button pressed while the pointer is down on it, and over it', () => {
    pointer('pointerdown', button, 20, 20);
    expect(button.hasAttribute('data-pressed')).toBe(true);
    pointer('pointermove', button, 200, 20);
    expect(button.hasAttribute('data-pressed')).toBe(false);
    pointer('pointermove', button, 50, 30);
    expect(button.hasAttribute('data-pressed')).toBe(true);
    pointer('pointerup', button, 50, 30);
    expect(button.hasAttribute('data-pressed')).toBe(false);
  });

  it('lets go when the browser takes the touch over, as for a scroll', () => {
    pointer('pointerdown', button, 20, 20);
    pointer('pointercancel', button, 20, 20);
    expect(button.hasAttribute('data-pressed')).toBe(false);
  });

  it('presses nothing that is disabled', () => {
    button.disabled = true;
    pointer('pointerdown', button, 20, 20);
    expect(button.hasAttribute('data-pressed')).toBe(false);
  });

  it('shows a focused button pressed before Enter clicks it', () => {
    vi.useFakeTimers();
    const click = vi.fn();
    button.addEventListener('click', click);
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(button.hasAttribute('data-pressed')).toBe(true);
    expect(click).not.toHaveBeenCalled();
    vi.advanceTimersByTime(FLASH_MS);
    expect(click).toHaveBeenCalledOnce();
    expect(button.hasAttribute('data-pressed')).toBe(false);
  });

  it('holds a button pressed while Space is down', () => {
    button.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(button.hasAttribute('data-pressed')).toBe(true);
    button.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true }));
    expect(button.hasAttribute('data-pressed')).toBe(false);
  });
});

describe('flashThen', () => {
  it('shows the button pressed, then acts once, however often the key repeats', () => {
    vi.useFakeTimers();
    const action = vi.fn();
    flashThen(button, action);
    flashThen(button, action);
    expect(button.hasAttribute('data-pressed')).toBe(true);
    vi.advanceTimersByTime(FLASH_MS - 1);
    expect(action).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(action).toHaveBeenCalledOnce();
    expect(button.hasAttribute('data-pressed')).toBe(false);
  });

  it('acts at once when there is no button on screen', () => {
    const action = vi.fn();
    flashThen(document.getElementById('out'), action);
    flashThen(null, action);
    expect(action).toHaveBeenCalledTimes(2);
  });

  it('can be called off', () => {
    vi.useFakeTimers();
    const action = vi.fn();
    flashThen(button, action)();
    vi.advanceTimersByTime(FLASH_MS);
    expect(action).not.toHaveBeenCalled();
    expect(button.hasAttribute('data-pressed')).toBe(false);
  });
});

describe('onTapOutside', () => {
  it('acts on release of a tap outside, not on a drag nor a tap inside', () => {
    const action = vi.fn();
    const out = document.getElementById('out')!;
    const off = onTapOutside(document, () => document.getElementById('box'), action);
    pointer('pointerdown', out, 300, 300);
    expect(action).not.toHaveBeenCalled();
    pointer('pointerup', out, 303, 302);
    expect(action).toHaveBeenCalledOnce();

    pointer('pointerdown', out, 300, 300);
    pointer('pointerup', out, 360, 300);
    pointer('pointerdown', button, 20, 20);
    pointer('pointerup', button, 20, 20);
    expect(action).toHaveBeenCalledOnce();
    off();
  });
});
