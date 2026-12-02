// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// A link to the edits map filtered to a spider or Wikidata ID, with its
// number of edits from edits-by-key.zip (osmdiffs-app#54). Nothing for a
// key without edits, or before the index has loaded.

import type { ReactNode } from 'react';
import Link from '../../components/Link.tsx';
import { toKeyEdits } from '../../components/linkTo.ts';
import type { KeyIndex, KeyKind } from '../../lib/data/editsByKey.ts';

const numberFormat = new Intl.NumberFormat();

interface KeyEditsLinkProps {
  kind: KeyKind;
  keyId: string;
  index: KeyIndex | undefined;
  className?: string;
  // The words before the count, such as "Migros ·"; by default, none.
  children?: ReactNode;
  // "all 412 edits" rather than "412 suggested edits on the map →".
  short?: boolean;
}

export default function KeyEditsLink({ kind, keyId, index, className, children, short = false }: KeyEditsLinkProps) {
  const entry = index?.[kind][keyId];
  if (!entry) return null;
  const n = entry.edits;
  const count = numberFormat.format(n);
  return (
    <Link to={toKeyEdits(kind, keyId)} className={className}>
      {children}
      {short
        ? n === 1
          ? 'its 1 edit'
          : `all ${count} edits`
        : `${count} suggested ${n === 1 ? 'edit' : 'edits'} on the map →`}
    </Link>
  );
}
