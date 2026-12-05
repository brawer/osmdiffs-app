// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Reads the CycloneDX BOM that the pipeline publishes next to each build
// (the "bom" resource in datapackage.json, conflated-<date>-<hash>.cdx.json).
// It lists every input of the build with its version, supplier, licence
// and links, so the Sources page and the data line under the legend show
// what the pipeline actually used. See provenance.rs in brawer/osmdiffs
// for how it is written.

export interface BomLicense {
  // An SPDX ID such as "ODbL-1.0", or a free-form name.
  name: string;
  url?: string;
}

export interface BomLink {
  // CycloneDX's externalReference type: "distribution", "bom", "license",
  // "evidence", "vcs", "documentation", ...
  type: string;
  url: string;
}

export interface BomComponent {
  ref: string;
  name: string;
  version: string;
  description?: string;
  supplier?: string;
  licenses: BomLicense[];
  copyright?: string;
  purl?: string;
  links: BomLink[];
  // CycloneDX name/value properties, such as
  // "osmdiffs:alltheplaces:run_finished".
  properties?: Record<string, string>;
}

export interface Bom {
  // When the build's newest input was updated; every timestamp in the
  // document is anchored to it.
  timestamp: string;
  // The pipeline that made the build.
  tool?: { name: string; version: string; url?: string };
  // The output file the BOM describes.
  output?: BomComponent;
  components: BomComponent[];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const str = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined);

function parseLicenses(value: unknown): BomLicense[] {
  if (!Array.isArray(value)) return [];
  const licenses: BomLicense[] = [];
  for (const entry of value) {
    if (!isObject(entry)) continue;
    // Either {"license": {"id" | "name", "url"}} or {"expression": "..."}.
    const license = isObject(entry.license) ? entry.license : undefined;
    const name = str(license?.id) ?? str(license?.name) ?? str(entry.expression);
    if (!name) continue;
    const url = str(license?.url);
    licenses.push(url ? { name, url } : { name });
  }
  return licenses;
}

function parseLinks(value: unknown): BomLink[] {
  if (!Array.isArray(value)) return [];
  const links: BomLink[] = [];
  for (const entry of value) {
    if (!isObject(entry)) continue;
    const type = str(entry.type);
    const url = str(entry.url);
    if (type && url && /^https?:\/\//.test(url)) links.push({ type, url });
  }
  return links;
}

function parseProperties(value: unknown): Record<string, string> | undefined {
  if (!Array.isArray(value)) return undefined;
  const properties: Record<string, string> = {};
  for (const entry of value) {
    if (!isObject(entry)) continue;
    const name = str(entry.name);
    const val = str(entry.value);
    if (name && val !== undefined) properties[name] = val;
  }
  return Object.keys(properties).length > 0 ? properties : undefined;
}

function parseComponent(value: unknown): BomComponent | undefined {
  if (!isObject(value)) return undefined;
  const name = str(value.name);
  if (!name) return undefined;
  const component: BomComponent = {
    ref: str(value['bom-ref']) ?? name,
    name,
    version: str(value.version) ?? '',
    licenses: parseLicenses(value.licenses),
    links: parseLinks(value.externalReferences),
  };
  const description = str(value.description);
  if (description) component.description = description;
  const supplier = isObject(value.supplier) ? str(value.supplier.name) : undefined;
  if (supplier) component.supplier = supplier;
  const copyright = str(value.copyright);
  if (copyright) component.copyright = copyright;
  const purl = str(value.purl);
  if (purl) component.purl = purl;
  const properties = parseProperties(value.properties);
  if (properties) component.properties = properties;
  return component;
}

// Parses a CycloneDX JSON document. Throws if it isn't one; skips single
// components it can't read.
export function parseBom(json: unknown): Bom {
  if (!isObject(json) || json.bomFormat !== 'CycloneDX') {
    throw new Error('not a CycloneDX BOM');
  }
  const metadata = isObject(json.metadata) ? json.metadata : {};
  const bom: Bom = {
    timestamp: str(metadata.timestamp) ?? '',
    components: Array.isArray(json.components)
      ? json.components.flatMap((c) => {
          const component = parseComponent(c);
          return component ? [component] : [];
        })
      : [],
  };
  const tools = isObject(metadata.tools) && Array.isArray(metadata.tools.components) ? metadata.tools.components : [];
  const tool = parseComponent(tools[0]);
  if (tool) {
    const url = tool.links.find((l) => l.type === 'vcs')?.url;
    bom.tool = url ? { name: tool.name, version: tool.version, url } : { name: tool.name, version: tool.version };
  }
  const output = parseComponent(metadata.component);
  if (output) bom.output = output;
  return bom;
}

export async function fetchBom(url: string, fetchFn: typeof fetch = fetch): Promise<Bom> {
  const res = await fetchFn(url);
  if (!res.ok) throw new Error(`GET ${url}: ${res.status}`);
  return parseBom(await res.json());
}

// The two inputs whose age matters to someone looking at the map.
export const OSM_REF = 'planet-latest.osm.pbf';
export const ATP_REF = 'alltheplaces.zip';

export function findComponent(bom: Bom, ref: string): BomComponent | undefined {
  return bom.components.find((c) => c.ref === ref);
}

// A component's version as a point in time, if it is one: an RFC 3339
// timestamp (OpenStreetMap, AllThePlaces) or a plain date (QRank,
// OSMViews). Undefined for a software version such as "1.2.0".
export function versionDate(version: string): Date | undefined {
  if (!/^\d{4}-\d{2}-\d{2}(T|$)/.test(version)) return undefined;
  const date = new Date(/T/.test(version) ? version : `${version}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

// An AllThePlaces run scrapes for up to a week after it starts
// (brawer/osmdiffs#1118). Since brawer/osmdiffs#1128 the BOM records both
// ends; older BOMs only have the start, as the component's version.
export const ATP_RUN_STARTED = 'osmdiffs:alltheplaces:run_started';
export const ATP_RUN_FINISHED = 'osmdiffs:alltheplaces:run_finished';

export interface DataSpan {
  // When the data was collected, or started to be.
  start?: Date;
  // When the newest data was collected; this sets the data's age.
  end: Date;
}

// When a component's data was collected: for an AllThePlaces run with
// both ends recorded, from its start to its finish; otherwise the point
// in time its version names.
export function dataSpan(component: BomComponent | undefined): DataSpan | undefined {
  if (!component) return undefined;
  const version = versionDate(component.version);
  const finished = versionDate(component.properties?.[ATP_RUN_FINISHED] ?? '');
  if (!finished) return version ? { end: version } : undefined;
  const start = versionDate(component.properties?.[ATP_RUN_STARTED] ?? '') ?? version;
  return start && start < finished ? { start, end: finished } : { end: finished };
}

const DAY_MS = 24 * 60 * 60 * 1000;

// Whole days between `date` and `now`, never negative.
export function daysOld(date: Date, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - date.getTime()) / DAY_MS));
}

// A build older than this has missed more than two weekly runs.
export const STALE_DAYS = 21;
