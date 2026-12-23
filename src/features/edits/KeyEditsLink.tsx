// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// A link to the edits map filtered to a spider or Wikidata ID, with its
// number of edits from edits-by-key.zip (osmdiffs-app#54). Nothing
// before the index has loaded.
//
// A key without edits (osmdiffs-app#67): a spider whose places all led
// to no edit links to its places on the edits map; otherwise, it says
// "No suggested edits this week".

import type { ReactNode } from 'react';
import Link from '../../components/Link.tsx';
import { toKeyEdits } from '../../components/linkTo.ts';
import type { KeyIndex, KeyKind } from '../../lib/data/editsByKey.ts';
import { formatNumber } from '../../lib/language.ts';

interface KeyEditsLinkProps {
  kind: KeyKind;
  keyId: string;
  index: KeyIndex | undefined;
  className?: string;
  // The words before the count, such as "Migros ·"; by default, none.
  children?: ReactNode;
}

export default function KeyEditsLink({ kind, keyId, index, className, children }: KeyEditsLinkProps) {
  if (!index) return null;
  const entry = index[kind][keyId];
  const n = entry?.edits ?? 0;
  const places = entry?.context ?? 0;
  if (!entry || (n === 0 && places === 0)) {
    return <p className={`${className ?? ''} key-edits--none`.trim()}>No suggested edits this week.</p>;
  }
  if (n === 0) {
    const where = `${formatNumber(places)} ${places === 1 ? 'place' : 'places'}`;
    return (
      <p className={`${className ?? ''} key-edits--none`.trim()}>
        No suggested edits this week. <Link to={toKeyEdits(kind, keyId)}>{`See its ${where} on the map →`}</Link>
      </p>
    );
  }
  return (
    <Link to={toKeyEdits(kind, keyId)} className={className}>
      {children}
      {`${formatNumber(n)} suggested ${n === 1 ? 'edit' : 'edits'} on the map →`}
    </Link>
  );
}
