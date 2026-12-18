// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Back closes what is open on a phone, such as the contact card's open
// line or the payment editor, rather than leaving the place: on Android,
// the back gesture is how people dismiss a sheet. While it is open, a
// history entry of its own, with the same address, sits on top; Back
// pops it, and closing it any other way takes it off again, so that the
// next Back goes where it would have gone.
//
// The entry carries a marker in history.state, which useRoute.ts keeps
// when it replaces the address, such as when the map moves.

import { useEffect, useRef } from 'react';

const KEY = 'osmdiffsCloseOnBack';
let serial = 0;
// A back() waiting to take an entry off, which a component that opens
// again right away (as under React's StrictMode) takes over instead.
let pendingBack: ReturnType<typeof setTimeout> | undefined;

function markerNow(): unknown {
  const state: unknown = window.history.state;
  return state && typeof state === 'object' ? (state as Record<string, unknown>)[KEY] : undefined;
}

// Whether Back should close things here: the phone layout, as in app.css.
function onPhone(): boolean {
  return window.matchMedia?.('(max-width: 899px)').matches ?? false;
}

/**
 * While `open`, the browser's Back calls `onBack` instead of going back.
 * Only on phones, unless `always`.
 */
export function useCloseOnBack(open: boolean, onBack: () => void, { always = false }: { always?: boolean } = {}): void {
  const onBackRef = useRef(onBack);
  useEffect(() => {
    onBackRef.current = onBack;
  });

  useEffect(() => {
    if (!open || (!always && !onPhone())) return;
    let marker: unknown;
    if (pendingBack !== undefined && markerNow() !== undefined) {
      clearTimeout(pendingBack);
      pendingBack = undefined;
      marker = markerNow();
    } else {
      marker = ++serial;
      const state: unknown = window.history.state;
      window.history.pushState({ ...(state && typeof state === 'object' ? state : {}), [KEY]: marker }, '', window.location.href);
    }
    let popped = false;
    const onPop = () => {
      if (markerNow() === marker) return;
      popped = true;
      onBackRef.current();
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (popped || markerNow() !== marker) return;
      pendingBack = setTimeout(() => {
        pendingBack = undefined;
        if (markerNow() === marker) window.history.back();
      }, 0);
    };
  }, [open, always]);
}
