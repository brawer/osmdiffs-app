// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Keeps the app in the part of a phone's screen that the on-screen
// keyboard leaves free.
//
// Android's Chrome and Firefox shrink the page when the keyboard opens,
// because index.html asks for `interactive-widget=resizes-content`; there
// the app, which fills the page, shrinks with it. Safari on iOS ignores
// that and lays the keyboard over the page, so the bottom of the app,
// where the panel and its fields are, ends up under it. Safari may also
// scroll the page up to show the field that has the focus.
//
// The visual viewport is the part of the page that is on screen. This
// writes how far its top is below the page's top (--vv-top) and how far
// its bottom is above the page's bottom (--vv-bottom) as CSS variables on
// the root element; app.css insets the app, and anything fixed to the
// screen's edges, by them. On Android, and wherever no keyboard is open,
// both are 0. While the page is pinch-zoomed both stay 0, because the
// visual viewport is then smaller on purpose.
//
// When the space changes and a text field has the focus, the field is
// scrolled into view again, since it may have been hidden before.

export interface ViewportInsets {
  top: number;
  bottom: number;
}

// Any zoom beyond this counts as pinch-zoomed.
const ZOOMED = 1.01;

// The insets for a visual viewport inside a layout viewport that is
// `innerHeight` tall.
export function viewportInsets(
  viewport: Pick<VisualViewport, 'height' | 'offsetTop' | 'scale'>,
  innerHeight: number,
): ViewportInsets {
  if (viewport.scale > ZOOMED) return { top: 0, bottom: 0 };
  const top = Math.max(0, Math.round(viewport.offsetTop));
  const bottom = Math.max(0, Math.round(innerHeight - viewport.height - viewport.offsetTop));
  return { top, bottom };
}

function isTextField(element: Element | null): element is HTMLElement {
  return element instanceof HTMLTextAreaElement || (element instanceof HTMLInputElement && element.type !== 'checkbox');
}

// Starts writing the insets; returns a function that stops it.
export function trackVisualViewport(win: Window = window): () => void {
  const viewport = win.visualViewport;
  if (!viewport) return () => {};
  const root = win.document.documentElement;
  let last: ViewportInsets = { top: 0, bottom: 0 };
  let frame = 0;

  const update = () => {
    const insets = viewportInsets(viewport, win.innerHeight);
    if (insets.top === last.top && insets.bottom === last.bottom) return;
    last = insets;
    root.style.setProperty('--vv-top', `${insets.top}px`);
    root.style.setProperty('--vv-bottom', `${insets.bottom}px`);
    win.cancelAnimationFrame(frame);
    frame = win.requestAnimationFrame(() => {
      const focused = win.document.activeElement;
      if (isTextField(focused)) focused.scrollIntoView?.({ block: 'nearest' });
    });
  };

  viewport.addEventListener('resize', update);
  viewport.addEventListener('scroll', update);
  // Android resizes the page itself, which only fires on the window.
  win.addEventListener('resize', update);
  update();
  return () => {
    viewport.removeEventListener('resize', update);
    viewport.removeEventListener('scroll', update);
    win.removeEventListener('resize', update);
    win.cancelAnimationFrame(frame);
    root.style.removeProperty('--vv-top');
    root.style.removeProperty('--vv-bottom');
  };
}
