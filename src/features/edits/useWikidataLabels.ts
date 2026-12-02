// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { useEffect, useState } from 'react';
import { fetchLabels, knownLabel } from '../../lib/data/wikidata.ts';

// The labels of some Wikidata IDs, as far as they are known: each one
// appears once the Wikidata API has answered.
export function useWikidataLabels(qids: readonly string[]): (qid: string) => string | undefined {
  const key = [...new Set(qids)].sort().join('|');
  const [, setAnswered] = useState(0);
  useEffect(() => {
    if (!key) return;
    let stale = false;
    fetchLabels(key.split('|')).then(
      () => {
        if (!stale) setAnswered((n) => n + 1);
      },
      (err: unknown) => console.warn('Failed to fetch Wikidata labels:', err),
    );
    return () => {
      stale = true;
    };
  }, [key]);
  return knownLabel;
}
