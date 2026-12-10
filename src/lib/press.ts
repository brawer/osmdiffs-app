// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Buttons that act on release, as on the classic Mac: pressing one shows
// it pressed, sliding off it while still pressing lets it go, sliding
// back on presses it again, and only letting go on it acts. A click
// already only fires when the press both starts and ends on the
// element, so all this adds is the pressed look that follows the
// pointer, which the CSS :active pseudo-class can't do (it stays on
// while the pointer is outside, and touch screens hardly show it).
//
// A keyboard shortcut for a button, such as Esc for Cancel, shows the
// button pressed for a moment before it acts, so one sees what the key
// did.

import { useCallback, useEffect, useRef } from 'react';

// What can be pressed: the element gets `data-pressed` while it is.
const PRESSABLE = 'button, a[href], [role="button"], [role="option"], summary, [data-pressable]';

// How long a keyboard shortcut shows its button pressed before acting.
export const FLASH_MS = 250;

// How far a press outside an element may move and still count as a tap
// on what is outside, rather than as a drag, as of the map.
const TAP_SLOP_PX = 10;

function pressable(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const el = target.closest<HTMLElement>(PRESSABLE);
  if (!el || el.matches(':disabled') || el.closest('[inert]')) return null;
  return el;
}

function inside(el: Element, x: number, y: number): boolean {
  const r = el.getBoundingClientRect();
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

// Whether an element is on screen, so it can be shown pressed.
function shown(el: HTMLElement | null | undefined): el is HTMLElement {
  return !!el && el.isConnected && el.getClientRects().length > 0;
}

// Shows presses on the whole document. Returns a function that stops.
export function installPressFeedback(doc: Document = document): () => void {
  let pressed: { el: HTMLElement; pointerId: number } | null = null;
  let keyed: HTMLElement | null = null;

  const release = () => {
    pressed?.el.removeAttribute('data-pressed');
    pressed = null;
  };
  const onDown = (e: PointerEvent) => {
    if (!e.isPrimary || e.button !== 0) return;
    release();
    const el = pressable(e.target);
    if (!el) return;
    pressed = { el, pointerId: e.pointerId };
    el.setAttribute('data-pressed', '');
  };
  const onMove = (e: PointerEvent) => {
    if (!pressed || e.pointerId !== pressed.pointerId) return;
    pressed.el.toggleAttribute('data-pressed', inside(pressed.el, e.clientX, e.clientY));
  };
  const onUp = (e: PointerEvent) => {
    if (pressed && e.pointerId === pressed.pointerId) release();
  };

  // Space presses a focused button while it is held, and the browser
  // clicks it when let go. Enter would click it at once, so it shows it
  // pressed first, as a shortcut does.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const el = e.target instanceof HTMLElement ? e.target : null;
    if (!el || !(el.matches('button') || el.matches('[role="button"]')) || el.matches(':disabled')) return;
    if (e.key === ' ') {
      keyed = el;
      el.setAttribute('data-pressed', '');
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (!e.repeat) flashThen(el, () => el.click());
    }
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === ' ' && keyed) {
      keyed.removeAttribute('data-pressed');
      keyed = null;
    }
  };
  const onBlur = () => {
    keyed?.removeAttribute('data-pressed');
    keyed = null;
  };

  doc.addEventListener('pointerdown', onDown, true);
  doc.addEventListener('pointermove', onMove, true);
  doc.addEventListener('pointerup', onUp, true);
  doc.addEventListener('pointercancel', release, true);
  doc.addEventListener('keydown', onKeyDown);
  doc.addEventListener('keyup', onKeyUp, true);
  doc.addEventListener('focusout', onBlur, true);
  return () => {
    release();
    doc.removeEventListener('pointerdown', onDown, true);
    doc.removeEventListener('pointermove', onMove, true);
    doc.removeEventListener('pointerup', onUp, true);
    doc.removeEventListener('pointercancel', release, true);
    doc.removeEventListener('keydown', onKeyDown);
    doc.removeEventListener('keyup', onKeyUp, true);
    doc.removeEventListener('focusout', onBlur, true);
  };
}

const flashing = new WeakSet<HTMLElement>();

// Shows `el` pressed for FLASH_MS, then calls `action`; at once if `el`
// isn't on screen. A second flash of the same element while the first
// is still showing is dropped, so a held key acts once. Returns a
// function that calls the whole thing off.
export function flashThen(el: HTMLElement | null | undefined, action: () => void): () => void {
  if (!shown(el)) {
    action();
    return () => {};
  }
  if (flashing.has(el)) return () => {};
  flashing.add(el);
  el.setAttribute('data-pressed', '');
  const done = () => {
    flashing.delete(el);
    el.removeAttribute('data-pressed');
  };
  const timer = window.setTimeout(() => {
    done();
    action();
  }, FLASH_MS);
  return () => {
    window.clearTimeout(timer);
    done();
  };
}

// flashThen for a component: what is still pending when the component
// goes away is called off, so it can't act on something that is gone.
export function useFlash(): (el: HTMLElement | null | undefined, action: () => void) => void {
  const pending = useRef(new Set<() => void>());
  useEffect(() => {
    const all = pending.current;
    return () => {
      for (const cancel of all) cancel();
      all.clear();
    };
  }, []);
  return useCallback((el, action) => {
    // flashThen acts at once when `el` isn't on screen, before it has
    // returned `cancel`.
    const ref: { cancel?: () => void } = {};
    let acted = false;
    ref.cancel = flashThen(el, () => {
      acted = true;
      if (ref.cancel) pending.current.delete(ref.cancel);
      action();
    });
    if (!acted) pending.current.add(ref.cancel);
  }, []);
}

// Calls `action` when a tap, not a drag, starts and ends outside the
// element: like a click, on release. Returns a function that stops.
export function onTapOutside(
  doc: Document,
  container: () => Element | null | undefined,
  action: (e: PointerEvent) => void,
): () => void {
  let down: { pointerId: number; x: number; y: number } | null = null;
  const outside = (target: EventTarget | null) => !container()?.contains(target as Node);
  const onDown = (e: PointerEvent) => {
    down = e.isPrimary && outside(e.target) ? { pointerId: e.pointerId, x: e.clientX, y: e.clientY } : null;
  };
  const onUp = (e: PointerEvent) => {
    const start = down;
    down = null;
    if (!start || e.pointerId !== start.pointerId || !outside(e.target)) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > TAP_SLOP_PX) return;
    action(e);
  };
  const onCancel = () => {
    down = null;
  };
  doc.addEventListener('pointerdown', onDown, true);
  doc.addEventListener('pointerup', onUp, true);
  doc.addEventListener('pointercancel', onCancel, true);
  return () => {
    doc.removeEventListener('pointerdown', onDown, true);
    doc.removeEventListener('pointerup', onUp, true);
    doc.removeEventListener('pointercancel', onCancel, true);
  };
}
