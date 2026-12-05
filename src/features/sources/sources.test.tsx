// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT
// @vitest-environment jsdom

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SAMPLE_BOM, SAMPLE_BOM_WITH_ATP_RUN } from '../../lib/data/bom.test.ts';
import { parseBom } from '../../lib/data/bom.ts';
import DataAge from './DataAge.tsx';
import SourcesPage from './SourcesPage.tsx';
import { dataSources } from './sources.ts';
import type { BomState } from './useBom.ts';

const bom = parseBom(SAMPLE_BOM);
const ready: BomState = { status: 'ready', bom, url: 'https://osmdiffs.brawer.ch/data/conflated-20261123-05bf760d.cdx.json' };
const readyWithRun: BomState = { ...ready, bom: parseBom(SAMPLE_BOM_WITH_ATP_RUN) };
const NOW = new Date('2026-12-02T10:00:00Z');

const text = (html: string) => html.replace(/<[^>]+>/g, '');

describe('dataSources', () => {
  it('names known inputs, puts them first, and keeps unknown ones', () => {
    const sources = dataSources(
      parseBom({ ...SAMPLE_BOM, components: [{ name: 'new-input', version: '3' }, ...SAMPLE_BOM.components] }),
    );
    expect(sources.map((s) => s.title)).toEqual([
      'OpenStreetMap',
      'AllThePlaces',
      'Name Suggestion Index',
      'QRank',
      'new-input',
    ]);
    const osm = sources[0]!;
    expect(osm.credit).toBe('© OpenStreetMap contributors');
    expect(osm.license?.name).toBe('ODbL-1.0');
    const qrank = sources[3]!;
    expect(qrank.credit).toBe('Sascha Brawer');
    expect(qrank.links.map((l) => l.label)).toEqual(['Download', 'BOM']);
  });
});

describe('DataAge', () => {
  it('shows both dates', () => {
    const html = renderToStaticMarkup(<DataAge bom={ready} buildVersion="2026-11-23" now={NOW} />);
    expect(text(html)).toBe('Data: OSM 23 Nov · AllThePlaces 21 NovSources ›');
    expect(html).toContain('href="/sources"');
    expect(html).not.toContain('data-age--stale');
  });

  it('dates AllThePlaces by when its run finished', () => {
    const html = renderToStaticMarkup(<DataAge bom={readyWithRun} buildVersion="2026-11-23" now={NOW} />);
    expect(text(html)).toBe('Data: OSM 23 Nov · AllThePlaces 22 NovSources ›');
  });

  it('warns once the data is weeks old', () => {
    const html = renderToStaticMarkup(
      <DataAge bom={ready} buildVersion="2026-11-23" now={new Date('2026-12-30T10:00:00Z')} />,
    );
    expect(html).toContain('data-age--stale');
    expect(text(html)).toContain('This data is 5 weeks old.');
  });

  it('falls back to the build date without a BOM', () => {
    const html = renderToStaticMarkup(<DataAge bom={{ status: 'unavailable' }} buildVersion="2026-11-23" now={NOW} />);
    expect(text(html)).toBe('Data: build of 23 NovSources ›');
  });

  it('shows nothing before anything has loaded', () => {
    expect(renderToStaticMarkup(<DataAge bom={{ status: 'waiting' }} buildVersion={undefined} now={NOW} />)).toBe('');
  });
});

describe('SourcesPage', () => {
  it('shows how old each dataset is and lists every input', () => {
    const t = text(renderToStaticMarkup(<SourcesPage state={ready} buildVersion="2026-11-23" now={NOW} />));
    expect(t).toContain('The map shows the weekly build from 23 Nov 2026, made by osmdiffs 0.9.3 from the data below.');
    expect(t).toContain('23 Nov 2026, 01:009 days old');
    expect(t).toContain('21 Nov 2026, 13:3210 days old');
    expect(t).toContain('QRank1 Dec 2026');
    expect(t).toContain('Name Suggestion Index9.0.20261121');
    expect(t).toContain('The output files are under the ODbL-1.0, © OpenStreetMap contributors.');
    expect(t).toContain('MapLibre GL JS');
  });

  it('shows when the AllThePlaces run started and finished', () => {
    const t = text(renderToStaticMarkup(<SourcesPage state={readyWithRun} buildVersion="2026-11-23" now={NOW} />));
    expect(t).toContain('23 Nov 2026, 01:009 days old');
    expect(t).toContain('22 Nov 2026, 20:15started 21 Nov · 9 days old');
    expect(t).toContain('AllThePlaces22 Nov 2026');
  });

  it('still credits the app while the BOM is missing', () => {
    const t = text(renderToStaticMarkup(<SourcesPage state={{ status: 'unavailable' }} buildVersion="2026-11-23" now={NOW} />));
    expect(t).toContain('This build doesn’t say which data it was made from.');
    expect(t).toContain('MapLibre GL JS');
  });
});
