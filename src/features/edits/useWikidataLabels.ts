// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { useEffect, useState } from 'react';
import type { KeyIndex } from '../../lib/data/editsByKey.ts';
import { fetchLabels, knownLabel } from '../../lib/data/wikidata.ts';
import { appLanguage } from '../../lib/language.ts';

// The labels of some Wikidata IDs, as far as they are known: each one
// appears once the Wikidata API has answered, in the browser's language.
// Until then, or if Wikidata doesn't answer, a brand, operator or network
// with edits has its name from the index of edits-by-key.zip, if that is
// loaded for something else. The items' names in the interface language,
// knownName(), come with the same answer.
export function useWikidataLabels(
  qids: readonly string[],
  keyIndex?: KeyIndex | undefined,
): (qid: string) => string | undefined {
  const key = [...new Set(qids)].sort().join('|');
  const language = appLanguage();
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
  }, [key, language]);
  return keyIndex ? (qid) => knownLabel(qid) ?? keyIndex.wikidata[qid]?.name : knownLabel;
}
