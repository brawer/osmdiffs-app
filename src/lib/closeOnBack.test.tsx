// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT
// @vitest-environment jsdom

import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCloseOnBack } from './closeOnBack.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Sheet({ open, onBack }: { open: boolean; onBack: () => void }) {
  useCloseOnBack(open, onBack, { always: true });
  return null;
}

// jsdom moves through history asynchronously, as browsers do.
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

describe('useCloseOnBack', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.history.replaceState(null, '', '/edits/1');
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(() => act(() => root.unmount()));

  it('closes on Back instead of going back', async () => {
    const onBack = vi.fn();
    const before = window.history.length;
    act(() => root.render(<Sheet open onBack={onBack} />));
    expect(window.history.length).toBe(before + 1);
    expect(window.location.pathname).toBe('/edits/1');
    window.history.back();
    await settle();
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(window.location.pathname).toBe('/edits/1');
  });

  it('takes its entry off when closed another way', async () => {
    const onBack = vi.fn();
    act(() => root.render(<Sheet open onBack={onBack} />));
    expect(window.history.state).not.toBeNull();
    act(() => root.render(<Sheet open={false} onBack={onBack} />));
    await settle();
    expect(window.history.state).toBeNull();
    expect(onBack).not.toHaveBeenCalled();
  });

  it('pushes one entry under StrictMode', async () => {
    const onBack = vi.fn();
    act(() =>
      root.render(
        <StrictMode>
          <Sheet open onBack={onBack} />
        </StrictMode>,
      ),
    );
    await settle();
    expect(window.history.state).not.toBeNull();
    expect(onBack).not.toHaveBeenCalled();
    // One Back is back on the entry from before.
    window.history.back();
    await settle();
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(window.history.state).toBeNull();
  });
});
