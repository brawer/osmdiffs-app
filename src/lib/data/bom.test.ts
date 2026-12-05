// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import { ATP_REF, OSM_REF, dataSpan, daysOld, findComponent, parseBom, versionDate } from './bom.ts';

// Trimmed from conflated-20261123-05bf760d.cdx.json, as written by
// provenance.rs in brawer/osmdiffs.
export const SAMPLE_BOM = {
  bomFormat: 'CycloneDX',
  specVersion: '1.7',
  metadata: {
    timestamp: '2026-11-23T01:00:04Z',
    tools: {
      components: [
        {
          'bom-ref': 'tool-osmdiffs',
          type: 'application',
          name: 'osmdiffs',
          version: '0.9.3',
          externalReferences: [
            { type: 'vcs', url: 'https://github.com/brawer/osmdiffs' },
            { type: 'release-notes', url: 'https://github.com/brawer/osmdiffs/releases/tag/0.9.3' },
          ],
        },
      ],
    },
    component: {
      'bom-ref': 'conflated.parquet',
      type: 'data',
      name: 'conflated.parquet',
      version: '2026-11-23T01:00:04Z',
      licenses: [{ license: { id: 'ODbL-1.0', url: 'https://opendatacommons.org/licenses/odbl/1-0/' } }],
      copyright: '© OpenStreetMap contributors',
    },
  },
  components: [
    {
      'bom-ref': 'alltheplaces.zip',
      type: 'data',
      name: 'alltheplaces.zip',
      version: '2026-11-21T13:32:33Z',
      supplier: { name: 'All The Places', url: ['https://github.com/alltheplaces/'] },
      licenses: [{ license: { id: 'CC0-1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/legalcode' } }],
      externalReferences: [
        { type: 'distribution', url: 'https://alltheplaces-data.openaddresses.io/runs/2026-11-21-13-32-33/output.zip' },
        { type: 'license', url: 'https://creativecommons.org/publicdomain/zero/1.0/legalcode' },
      ],
    },
    {
      'bom-ref': 'planet-latest.osm.pbf',
      type: 'data',
      name: 'planet-latest.osm.pbf',
      version: '2026-11-23T01:00:04Z',
      supplier: { name: 'OpenStreetMap Foundation' },
      licenses: [{ license: { id: 'ODbL-1.0', url: 'https://opendatacommons.org/licenses/odbl/1-0/' } }],
      copyright: '© OpenStreetMap contributors',
    },
    {
      'bom-ref': 'qrank.csv.gz',
      type: 'data',
      name: 'qrank.csv.gz',
      version: '2026-12-01',
      supplier: { name: 'Sascha Brawer' },
      licenses: [{ license: { id: 'CC0-1.0' } }],
      externalReferences: [
        { type: 'distribution', url: 'https://qrank.toolforge.org/download/qrank-20261201.csv.gz' },
        { type: 'bom', url: 'https://qrank.toolforge.org/download/qrank-20261201.cdx.json' },
      ],
    },
    {
      'bom-ref': 'nsi.json',
      type: 'data',
      name: 'name-suggestion-index',
      version: '9.0.20261121',
      licenses: [{ license: { id: 'BSD-3-Clause' } }],
    },
  ],
};

// The same build as written since brawer/osmdiffs#1128, which records
// when the AllThePlaces run started and finished.
export const SAMPLE_BOM_WITH_ATP_RUN = {
  ...SAMPLE_BOM,
  components: SAMPLE_BOM.components.map((c) =>
    c['bom-ref'] === 'alltheplaces.zip'
      ? {
          ...c,
          properties: [
            { name: 'osmdiffs:alltheplaces:run_started', value: '2026-11-21T13:32:33Z' },
            { name: 'osmdiffs:alltheplaces:run_finished', value: '2026-11-22T20:15:09Z' },
          ],
        }
      : c,
  ),
};

describe('parseBom', () => {
  it('reads the tool, the output and every input', () => {
    const bom = parseBom(SAMPLE_BOM);
    expect(bom.timestamp).toBe('2026-11-23T01:00:04Z');
    expect(bom.tool).toEqual({ name: 'osmdiffs', version: '0.9.3', url: 'https://github.com/brawer/osmdiffs' });
    expect(bom.output?.copyright).toBe('© OpenStreetMap contributors');
    expect(bom.components.map((c) => c.ref)).toEqual([
      'alltheplaces.zip',
      'planet-latest.osm.pbf',
      'qrank.csv.gz',
      'nsi.json',
    ]);
    expect(findComponent(bom, ATP_REF)).toEqual({
      ref: 'alltheplaces.zip',
      name: 'alltheplaces.zip',
      version: '2026-11-21T13:32:33Z',
      supplier: 'All The Places',
      licenses: [{ name: 'CC0-1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/legalcode' }],
      links: [
        { type: 'distribution', url: 'https://alltheplaces-data.openaddresses.io/runs/2026-11-21-13-32-33/output.zip' },
        { type: 'license', url: 'https://creativecommons.org/publicdomain/zero/1.0/legalcode' },
      ],
    });
    expect(findComponent(bom, OSM_REF)?.supplier).toBe('OpenStreetMap Foundation');
  });

  it('rejects documents that are not CycloneDX', () => {
    expect(() => parseBom({ bomFormat: 'SPDX' })).toThrow();
    expect(() => parseBom(null)).toThrow();
  });

  it('skips unreadable components and links', () => {
    const bom = parseBom({
      bomFormat: 'CycloneDX',
      components: [
        null,
        { version: '1' },
        {
          name: 'x',
          licenses: [{ expression: 'MIT OR Apache-2.0' }, {}],
          externalReferences: [{ type: 'website', url: 'javascript:alert(1)' }, { type: 'website' }],
        },
      ],
    });
    expect(bom.components).toEqual([
      { ref: 'x', name: 'x', version: '', licenses: [{ name: 'MIT OR Apache-2.0' }], links: [] },
    ]);
  });
});

describe('dataSpan', () => {
  it('spans an AllThePlaces run from start to finish', () => {
    const atp = findComponent(parseBom(SAMPLE_BOM_WITH_ATP_RUN), ATP_REF);
    expect(atp?.properties).toEqual({
      'osmdiffs:alltheplaces:run_started': '2026-11-21T13:32:33Z',
      'osmdiffs:alltheplaces:run_finished': '2026-11-22T20:15:09Z',
    });
    expect(dataSpan(atp)).toEqual({
      start: new Date('2026-11-21T13:32:33Z'),
      end: new Date('2026-11-22T20:15:09Z'),
    });
  });

  it('falls back to the version for older BOMs', () => {
    const bom = parseBom(SAMPLE_BOM);
    expect(findComponent(bom, ATP_REF)?.properties).toBeUndefined();
    expect(dataSpan(findComponent(bom, ATP_REF))).toEqual({ end: new Date('2026-11-21T13:32:33Z') });
    expect(dataSpan(findComponent(bom, OSM_REF))).toEqual({ end: new Date('2026-11-23T01:00:04Z') });
    expect(dataSpan(findComponent(bom, 'nsi.json'))).toBeUndefined();
    expect(dataSpan(undefined)).toBeUndefined();
  });

  it('ignores a run_started without a run_finished', () => {
    const atp = parseBom({
      bomFormat: 'CycloneDX',
      components: [
        {
          name: 'alltheplaces.zip',
          version: '2026-11-21T13:32:33Z',
          properties: [{ name: 'osmdiffs:alltheplaces:run_started', value: '2026-11-21T13:32:33Z' }, null, {}],
        },
      ],
    }).components[0];
    expect(dataSpan(atp)).toEqual({ end: new Date('2026-11-21T13:32:33Z') });
  });
});

describe('versionDate', () => {
  it('reads timestamps and plain dates', () => {
    expect(versionDate('2026-11-21T13:32:33Z')?.toISOString()).toBe('2026-11-21T13:32:33.000Z');
    expect(versionDate('2026-12-01')?.toISOString()).toBe('2026-12-01T00:00:00.000Z');
  });

  it('leaves software versions alone', () => {
    expect(versionDate('1.2.0')).toBeUndefined();
    expect(versionDate('9.0.20261121')).toBeUndefined();
    expect(versionDate('')).toBeUndefined();
  });
});

describe('daysOld', () => {
  it('counts whole days, never below zero', () => {
    const now = new Date('2026-12-02T10:00:00Z');
    expect(daysOld(new Date('2026-11-23T01:00:04Z'), now)).toBe(9);
    expect(daysOld(new Date('2026-12-02T09:00:00Z'), now)).toBe(0);
    expect(daysOld(new Date('2026-12-03T00:00:00Z'), now)).toBe(0);
  });
});
