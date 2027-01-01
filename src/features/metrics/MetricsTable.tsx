// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The dashboard's table: places, classes, spiders or brands, with how
// many of each are in OpenStreetMap, and how that changed lately.

import { Fragment, useState, type CSSProperties } from 'react';
import Link from '../../components/Link.tsx';
import { classToken } from '../edits/classes.ts';
import { formatCount, formatPoints, formatShare } from './format.ts';
import { t } from './messages.ts';
import { change, type Row } from './model.ts';
import { sparkline, WIDTH } from './scale.ts';

// Rows drawn at first, and with each click on "Show more": a release has
// thousands of spiders and brands.
const PAGE = 100;

interface MetricsTableProps {
  rows: Row[];
  // Shows only so many rows until asked for all.
  first?: number;
  // How many releases the trends span.
  releases: number;
}

function TableRow({ row, trends, depth, open, onToggle }: { row: Row; trends: boolean; depth: number; open?: boolean; onToggle?: () => void }) {
  const delta = row.trend && change(row.trend);
  const style = { '--bar': row.class ? classToken(row.class) : 'var(--rel-same)' } as CSSProperties;
  return (
    <tr style={style}>
      <th scope="row">
        <span className={`metrics-table__name${depth ? ' metrics-table__name--nested' : ''}${onToggle ? ' metrics-table__name--group' : ''}`}>
          {onToggle && (
            <button
              type="button"
              className="metrics-table__toggle"
              aria-expanded={open}
              aria-label={t(open ? 'table.hide' : 'table.open', { name: row.name })}
              onClick={onToggle}
            >
              <span aria-hidden="true">›</span>
            </button>
          )}
          {row.class && <span className="metrics-dot" style={{ '--class-color': classToken(row.class) } as CSSProperties} />}
          {row.to ? <Link to={row.to}>{row.name}</Link> : row.name}
        </span>
      </th>
      <td className="num metrics-wide">{formatCount(row.rows)}</td>
      <td>
        <span className="metrics-table__share">
          <span>{formatShare(row.share)}</span>
          <span className="metrics-table__bar">
            <span style={{ width: `${100 * (row.share ?? 0)}%` }} />
          </span>
        </span>
      </td>
      {trends && (
        <>
          <td className="metrics-wide">
            <svg className="metrics-table__trend" viewBox={`0 0 ${WIDTH} 100`} preserveAspectRatio="none" aria-hidden="true">
              <path d={row.trend && sparkline(row.trend)} />
            </svg>
          </td>
          <td className="num">{formatPoints(delta?.delta ?? null)}</td>
        </>
      )}
    </tr>
  );
}

export default function MetricsTable({ rows, first, releases }: MetricsTableProps) {
  const [limit, setLimit] = useState(first ?? PAGE);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  if (rows.length === 0) return <p className="metrics__note">{t('table.empty')}</p>;
  const trends = releases > 1 && rows.some((r) => r.trend);
  const toggle = (id: string) => {
    const next = new Set(open);
    if (!next.delete(id)) next.add(id);
    setOpen(next);
  };
  const changeLabel = t('table.change.label', { count: releases });
  return (
    <>
      <table className="metrics-table">
        <thead>
          <tr>
            <th scope="col">{t('table.name')}</th>
            <th scope="col" className="num metrics-wide">
              {t('table.rows')}
            </th>
            <th scope="col">{t('table.share')}</th>
            {trends && (
              <>
                <th scope="col" className="metrics-wide">
                  {t('table.trend')}
                </th>
                <th scope="col" className="num" title={changeLabel} aria-label={changeLabel}>
                  {t('table.change')}
                </th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, limit).map((row) =>
            row.children ? (
              <Fragment key={row.id}>
                <TableRow row={row} trends={trends} depth={0} open={open.has(row.id)} onToggle={() => toggle(row.id)} />
                {open.has(row.id) &&
                  row.children.map((child) => <TableRow key={child.id} row={child} trends={trends} depth={1} />)}
                {open.has(row.id) && row.more !== undefined && row.more > 0 && row.to && (
                  <tr>
                    <th scope="row" colSpan={5}>
                      <span className="metrics-table__name metrics-table__name--nested">
                        <Link to={row.to}>{t('table.morecountries', { count: row.more })}</Link>
                      </span>
                    </th>
                  </tr>
                )}
              </Fragment>
            ) : (
              <TableRow key={row.id} row={row} trends={trends} depth={0} />
            ),
          )}
        </tbody>
      </table>
      {rows.length > limit && (
        <button
          type="button"
          className="metrics__more"
          onClick={() => setLimit(first !== undefined && limit === first ? Math.max(PAGE, first) : limit + PAGE)}
        >
          {first !== undefined && limit === first && rows.length <= PAGE
            ? t('table.all', { count: rows.length })
            : t('table.more')}
        </button>
      )}
    </>
  );
}
