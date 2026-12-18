// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Keeps the current Route in sync with the browser's address bar, through
// the History API. Components read it with useRoute() and change it with
// navigate(); the back and forward buttons work as usual.

import { useSyncExternalStore } from 'react';
import { setAppLanguage } from './language.ts';
import { parseRoute, routeToUrl, withStickyParams, type Route } from './route.ts';

const listeners = new Set<() => void>();
let current: Route = parseRoute(window.location.pathname, window.location.search);
setAppLanguage(current.lang);

function notify() {
  for (const listener of listeners) listener();
}

window.addEventListener('popstate', () => {
  // An entry with the same address, such as the one that closeOnBack.ts
  // pushes while a sheet is open, is the same route.
  if (window.location.pathname + window.location.search === routeToUrl(current)) return;
  current = parseRoute(window.location.pathname, window.location.search);
  setAppLanguage(current.lang);
  notify();
});

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getRoute(): Route {
  return current;
}

// Goes to a new route. `replace` swaps the current history entry instead of
// adding one, for changes that shouldn't each take a press of the back
// button, such as the map camera following a pan. Keeps the language
// (withStickyParams).
export function navigate(next: Route, { replace = false }: { replace?: boolean } = {}): void {
  const route = withStickyParams(next, current);
  const url = routeToUrl(route);
  current = route;
  if (url !== window.location.pathname + window.location.search) {
    if (replace) {
      // Keeps the entry's state, such as closeOnBack.ts's marker.
      window.history.replaceState(window.history.state, '', url);
    } else {
      window.history.pushState(null, '', url);
    }
  }
  notify();
}

export function useRoute(): Route {
  return useSyncExternalStore(subscribe, getRoute);
}
