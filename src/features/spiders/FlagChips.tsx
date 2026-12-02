// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import type { ReactNode } from 'react';
import Link from '../../components/Link.tsx';
import { toKeyEdits, toWikidata } from '../../components/linkTo.ts';
import { CAUSE_LABELS, type FlagLink, type FlagLinkTarget, type RaisedFlag } from '../../lib/flags.ts';

function routeOf(target: FlagLinkTarget) {
  switch (target.kind) {
    case 'wikidata':
      return toWikidata(target.qid);
    case 'spider-edits':
      return toKeyEdits('spider', target.spider);
  }
}

// The reason with its links: each where its text first occurs, and
// those whose text doesn't occur after it, as a sentence of their own.
function linkedReason(reason: string, links: FlagLink[]): ReactNode[] {
  let parts: ReactNode[] = [reason];
  const after: ReactNode[] = [];
  links.forEach((link, i) => {
    const node = (
      <Link key={`link-${i}`} to={routeOf(link.target)}>
        {link.text}
      </Link>
    );
    const at = parts.findIndex((p) => typeof p === 'string' && p.includes(link.text));
    if (at < 0) {
      after.push(after.length === 0 ? '. ' : ' ', node);
      return;
    }
    const text = parts[at] as string;
    const start = text.indexOf(link.text);
    parts = [
      ...parts.slice(0, at),
      text.slice(0, start),
      node,
      text.slice(start + link.text.length),
      ...parts.slice(at + 1),
    ];
  });
  return [...parts.filter((p) => p !== ''), ...after];
}

// Small chips for the spider list; the reason shows on hover.
export function FlagChips({ flags }: { flags: RaisedFlag[] }) {
  return (
    <span className="flag-chips">
      {flags.map(({ flag, reason }) => (
        <span key={flag.id} className={`flag-chip flag-chip--${flag.info ? 'info' : flag.likelyCause}`} title={reason}>
          {flag.label}
        </span>
      ))}
    </span>
  );
}

// The full list for a spider page: each flag, its likely cause, and why.
export function FlagList({ flags }: { flags: RaisedFlag[] }) {
  if (flags.length === 0) return <p className="stats__note">No flags: nothing here looks off.</p>;
  return (
    <ul className="flag-list">
      {flags.map(({ flag, reason, links }) => (
        <li key={flag.id} className="flag-list__item">
          <span className={`flag-chip flag-chip--${flag.info ? 'info' : flag.likelyCause}`}>{flag.label}</span>
          <span className="flag-list__cause">{flag.causeLabel ?? CAUSE_LABELS[flag.likelyCause]}</span>
          <span className="flag-list__reason">{linkedReason(reason, links)}</span>
        </li>
      ))}
    </ul>
  );
}
