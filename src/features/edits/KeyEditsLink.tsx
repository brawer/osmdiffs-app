// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// A link to the edits map filtered to a spider or Wikidata ID, with its
// number of edits from edits-by-key.zip (osmdiffs-app#54). Nothing
// before the index has loaded.
//
// A key without edits (osmdiffs-app#67): a spider whose places all led
// to no edit links to its places on the edits map; otherwise, the long
// form says "No suggested edits this week", and the short one nothing.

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
  if (!index) return null;
  const entry = index[kind][keyId];
  const n = entry?.edits ?? 0;
  const places = entry?.context ?? 0;
  if (!entry || (n === 0 && places === 0)) {
    if (short) return null;
    return <p className={`${className ?? ''} key-edits--none`.trim()}>No suggested edits this week.</p>;
  }
  const count = numberFormat.format(n);
  if (n === 0) {
    const where = `${numberFormat.format(places)} ${places === 1 ? 'place' : 'places'}`;
    const link = (
      <Link to={toKeyEdits(kind, keyId)} className={short ? className : undefined}>
        {short ? `its ${where}` : `See its ${where} on the map →`}
      </Link>
    );
    if (short) return link;
    return <p className={`${className ?? ''} key-edits--none`.trim()}>No suggested edits this week. {link}</p>;
  }
  let text: string;
  if (short) {
    text = n === 1 ? 'its 1 edit' : `all ${count} edits`;
  } else {
    text = `${count} suggested ${n === 1 ? 'edit' : 'edits'} on the map →`;
  }
  return (
    <Link to={toKeyEdits(kind, keyId)} className={className}>
      {children}
      {text}
    </Link>
  );
}
