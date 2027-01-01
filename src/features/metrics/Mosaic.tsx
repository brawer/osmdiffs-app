// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The classes at a glance: a column for each in its color on the map, as
// wide as it has places, and filled as far as they are in OpenStreetMap.
// A class too narrow for its name has it below.

import type { CSSProperties } from 'react';
import Link from '../../components/Link.tsx';
import { classToken } from '../edits/classes.ts';
import { formatCount, formatShare } from './format.ts';
import { t } from './messages.ts';
import type { Row } from './model.ts';

// Whether a name fits above its column on a wide screen, where the
// picture is about 1000 px wide.
const fits = (name: string, share: number) => share * 1000 >= name.length * 7.2 + 4;

export default function Mosaic({ rows }: { rows: Row[] }) {
  const total = rows.reduce((n, r) => n + r.rows, 0);
  const items = rows.map((r) => ({
    ...r,
    percent: formatShare(r.share, 0),
    tip: t('mosaic.item', { class: r.name, count: formatCount(r.rows), share: formatShare(r.share) }),
    wide: fits(r.name, r.rows / total),
    style: {
      '--class-color': classToken(r.class ?? 'other'),
      '--found': `${100 * (r.share ?? 0)}%`,
    } as CSSProperties,
  }));
  return (
    <div className="mosaic">
      <p className="metrics__lede">{t('mosaic.lede')}</p>
      <div className="mosaic__columns">
        <div className="mosaic__axis" aria-hidden="true">
          {[0, 0.5, 1].map((v) => (
            <span key={v} style={{ bottom: `${100 * v}%` }}>
              {formatShare(v, 0)}
            </span>
          ))}
        </div>
        {items.map((r) => (
          <div key={r.id} className="mosaic__column" style={{ ...r.style, flexGrow: r.rows / total }}>
            <div className="mosaic__label metrics-wide" aria-hidden="true">
              {r.wide && (
                <>
                  <b>{r.name}</b>
                  <span>{r.percent}</span>
                </>
              )}
            </div>
            {r.to ? (
              <div className="mosaic__bar" title={r.tip}>
                <Link to={r.to} className="mosaic__link">
                  <span className="visually-hidden">{r.tip}</span>
                </Link>
              </div>
            ) : (
              <div className="mosaic__bar" role="img" aria-label={r.tip} title={r.tip} />
            )}
          </div>
        ))}
      </div>
      <ul className="mosaic__names">
        {items.map((r) => {
          const label = (
            <>
              <span className="metrics-dot" />
              {r.name} <span className="mosaic__percent">{r.percent}</span>
            </>
          );
          return (
            <li key={r.id} style={r.style} className={r.wide ? 'metrics-narrow' : undefined}>
              {r.to ? <Link to={r.to}>{label}</Link> : label}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
