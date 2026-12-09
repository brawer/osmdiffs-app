// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// What the mapper has decided on the open place's tag sheet, and which
// line is open (osmdiffs-app#110). It lives above the panel, so that the
// footer reads the same decisions as the sheet, and starts afresh for
// each place.

import { useCallback, useState } from 'react';
import type { Decisions, LineDecision } from './plan.ts';

export interface SheetDraft {
  decisions: Decisions;
  // The key of the line being edited, if any.
  open: string | undefined;
  setOpen: (key: string | undefined) => void;
  // Sets one line's decision; undefined takes it back to the default.
  decide: (key: string, decision: LineDecision | undefined) => void;
}

interface State {
  place: string;
  decisions: Decisions;
  open: string | undefined;
}

const NONE: Decisions = {};

export function useSheetDraft(place: string): SheetDraft {
  const [state, setState] = useState<State>({ place, decisions: NONE, open: undefined });
  // Another place drops the last one's draft.
  const current = state.place === place ? state : { place, decisions: NONE, open: undefined };
  const setOpen = useCallback(
    (key: string | undefined) =>
      setState((s) => (s.place === place ? { ...s, open: key } : { place, decisions: NONE, open: key })),
    [place],
  );
  const decide = useCallback(
    (key: string, decision: LineDecision | undefined) =>
      setState((s) => {
        const decisions: Record<string, LineDecision> = s.place === place ? { ...s.decisions } : {};
        if (decision) decisions[key] = decision;
        else delete decisions[key];
        return { place, decisions, open: s.place === place ? s.open : undefined };
      }),
    [place],
  );
  return { decisions: current.decisions, open: current.open, setOpen, decide };
}
