// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The Sources page (/sources, brawer/osmdiffs-app#50): how old the data
// is, every input of the build with its licence and links, read from the
// build's CycloneDX BOM, and what the app itself is made of.

import type { ReactNode } from 'react';
import { ATP_REF, OSM_REF, dataSpan, daysOld, findComponent, versionDate, type Bom } from '../../lib/data/bom.ts';
import { formatAge, formatDate, formatDateTime, formatShortDate, formatVersion } from './format.ts';
import { APP_LIBRARIES, APP_SELF, APP_SOURCES, dataSources, type Source } from './sources.ts';
import type { BomState } from './useBom.ts';

const OUTPUT_DOCS = 'https://github.com/brawer/osmdiffs/tree/main/docs/outputs';

interface SourcesPageProps {
  state: BomState;
  // The build's date from datapackage.json.
  buildVersion: string | undefined;
  now?: Date;
}

function External({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

function SourceRow({ source }: { source: Source }) {
  const { title, version, use, license, credit, links } = source;
  return (
    <li className="source">
      <div className="source__top">
        <span className="source__title">{title}</span>
        {version && <span className="source__version">{formatVersion(version)}</span>}
      </div>
      {use && <p className="source__use">{use}</p>}
      <div className="source__meta">
        {license &&
          (license.url ? (
            <a className="source__license" href={license.url} target="_blank" rel="noreferrer">
              {license.name}
            </a>
          ) : (
            <span className="source__license">{license.name}</span>
          ))}
        {credit && <span>{credit}</span>}
        {links.map((link) => (
          <External key={link.url} href={link.url}>
            {link.label}
          </External>
        ))}
      </div>
    </li>
  );
}

function Freshness({ bom, now }: { bom: Bom; now: Date }) {
  const rows = [
    { ref: OSM_REF, title: 'OpenStreetMap', what: 'Planet file' },
    { ref: ATP_REF, title: 'AllThePlaces', what: 'Weekly run' },
  ].flatMap((row) => {
    const span = dataSpan(findComponent(bom, row.ref));
    return span ? [{ ...row, ...span }] : [];
  });
  if (rows.length === 0) return null;
  return (
    <>
      <dl className="freshness">
        {rows.map(({ ref, title, what, start, end }) => (
          <div key={ref} className="freshness__row">
            <dt>
              <span className="freshness__title">{title}</span>
              <span className="freshness__what">{what}</span>
            </dt>
            <dd>
              <time dateTime={end.toISOString()} className="freshness__date">
                {formatDateTime(end)}
              </time>
              <span className="freshness__age">
                {start && (
                  <>
                    started <time dateTime={start.toISOString()}>{formatShortDate(start)}</time> ·{' '}
                  </>
                )}
                {formatAge(daysOld(end, now))}
              </span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="stats__note">
        Times in UTC. A new build comes out every week. OpenStreetMap publishes its weekly planet file a few days
        after its date, so its data is usually one to two weeks old by the time a build is out.
      </p>
    </>
  );
}

export default function SourcesPage({ state, buildVersion, now = new Date() }: SourcesPageProps) {
  const build = versionDate(buildVersion ?? '');
  const bom = state.status === 'ready' ? state.bom : undefined;
  const output = bom?.output;
  const outputLicense = output?.licenses[0];

  return (
    <div className="sources">
      <h2 className="detail__title">Sources</h2>
      {build && (
        <p className="sources__lead">
          The map shows the weekly build from {formatDate(build)}
          {bom?.tool && (
            <>
              , made by{' '}
              {bom.tool.url ? <External href={bom.tool.url}>{bom.tool.name}</External> : bom.tool.name}{' '}
              {bom.tool.version}
            </>
          )}
          {bom ? ' from the data below.' : '.'}
        </p>
      )}

      {bom && <Freshness bom={bom} now={now} />}

      <h3 className="sources__heading">Data</h3>
      {state.status === 'waiting' || state.status === 'loading' ? (
        <p className="stats__note">Loading…</p>
      ) : state.status === 'unavailable' ? (
        <p className="stats__note">This build doesn’t say which data it was made from.</p>
      ) : state.status === 'error' ? (
        <p className="stats__note">Couldn’t load the list of sources: {state.message}</p>
      ) : (
        <>
          <ul className="sources__list">
            {dataSources(state.bom).map((source) => (
              <SourceRow key={source.key} source={source} />
            ))}
          </ul>
          <p className="sources__output">
            {outputLicense && (
              <>
                The output files are under the{' '}
                {outputLicense.url ? <External href={outputLicense.url}>{outputLicense.name}</External> : outputLicense.name}
                {output?.copyright && <>, {output.copyright}</>}.{' '}
              </>
            )}
            <External href={OUTPUT_DOCS}>Download the files</External> ·{' '}
            <External href={state.url}>Machine-readable BOM</External>
          </p>
        </>
      )}

      <h3 className="sources__heading">This app</h3>
      <ul className="sources__list">
        {APP_SOURCES.map((source) => (
          <SourceRow key={source.key} source={source} />
        ))}
        <li className="source">
          <div className="source__top">
            <span className="source__title">Libraries</span>
          </div>
          <p className="source__use">
            {APP_LIBRARIES.map((lib, i) => (
              <span key={lib.key}>
                {i > 0 && ', '}
                {lib.links[0] ? <External href={lib.links[0].url}>{lib.title}</External> : lib.title} {lib.version} (
                {lib.license?.name})
              </span>
            ))}
            .
          </p>
        </li>
        <SourceRow source={APP_SELF} />
      </ul>
    </div>
  );
}
