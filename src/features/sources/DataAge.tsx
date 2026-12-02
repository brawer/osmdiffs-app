// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The line under the legend that says how old the data on the map is
// (brawer/osmdiffs-app#50), with a link to the Sources page. Once a
// build has missed several weekly runs, it says so in words.

import Link from '../../components/Link.tsx';
import { toView } from '../../components/linkTo.ts';
import { ATP_REF, OSM_REF, STALE_DAYS, daysOld, findComponent, versionDate } from '../../lib/data/bom.ts';
import { formatShortDate, formatWeeks } from './format.ts';
import type { BomState } from './useBom.ts';

interface DataAgeProps {
  bom: BomState;
  // The build's date from datapackage.json, for when there is no BOM.
  buildVersion: string | undefined;
  now?: Date;
}

export default function DataAge({ bom, buildVersion, now = new Date() }: DataAgeProps) {
  let osm: Date | undefined;
  let atp: Date | undefined;
  if (bom.status === 'ready') {
    osm = versionDate(findComponent(bom.bom, OSM_REF)?.version ?? '');
    atp = versionDate(findComponent(bom.bom, ATP_REF)?.version ?? '');
  }
  const build = versionDate(buildVersion ?? '');
  const parts = [osm && ['OSM', osm] as const, atp && ['AllThePlaces', atp] as const].filter((p) => p !== undefined);
  if (parts.length === 0 && !build) return null;

  // The newest input sets the build's date; if even that is old, the
  // weekly run has stalled.
  const newest = [osm, atp, build].filter((d) => d !== undefined).reduce((a, b) => (a > b ? a : b));
  const age = daysOld(newest, now);
  const stale = age > STALE_DAYS;

  const dates =
    parts.length > 0 ? (
      parts.map(([label, date], i) => (
        <span key={label}>
          {i > 0 && ' · '}
          {label} <b>{formatShortDate(date)}</b>
        </span>
      ))
    ) : (
      <span>
        build of <b>{formatShortDate(build!)}</b>
      </span>
    );

  return (
    <p className={`data-age ${stale ? 'data-age--stale' : ''}`}>
      <span className="data-age__text">
        {stale ? (
          <>
            <span className="data-age__icon" aria-hidden="true">
              !
            </span>
            <strong>This data is {formatWeeks(age)} old.</strong> {dates}
          </>
        ) : (
          <>Data: {dates}</>
        )}
      </span>
      <Link to={toView({ kind: 'sources' })} className="data-age__link">
        Sources ›
      </Link>
    </p>
  );
}
