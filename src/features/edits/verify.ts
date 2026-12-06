// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// What the edit panel's footer remembers: which edits someone verified
// in this session (so going back to one doesn't ask again), and which
// editor they picked last, across visits.

import type { EditRecord } from "../../lib/data/editsTiles.ts";

export type Editor = "id" | "josm";

const EDITOR_KEY = "osmdiffs.editor";
const VERIFIED_KEY = "osmdiffs.verified";
const MAX_VERIFIED = 500;

function storage(kind: "local" | "session"): Storage | undefined {
  try {
    return kind === "local"
      ? globalThis.localStorage
      : globalThis.sessionStorage;
  } catch {
    // Storage can be blocked, as in some private windows.
    return undefined;
  }
}

export function preferredEditor(): Editor {
  return storage("local")?.getItem(EDITOR_KEY) === "josm" ? "josm" : "id";
}

export function setPreferredEditor(editor: Editor): void {
  try {
    storage("local")?.setItem(EDITOR_KEY, editor);
  } catch {
    // Full or blocked; the choice then lasts for this panel only.
  }
}

function verifiedIds(): string[] {
  try {
    const parsed: unknown = JSON.parse(
      storage("session")?.getItem(VERIFIED_KEY) ?? "[]",
    );
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

export function isVerified(editId: string): boolean {
  return verifiedIds().includes(editId);
}

export function markVerified(editId: string): void {
  const ids = verifiedIds().filter((id) => id !== editId);
  ids.push(editId);
  try {
    storage("session")?.setItem(
      VERIFIED_KEY,
      JSON.stringify(ids.slice(-MAX_VERIFIED)),
    );
  } catch {
    // As above.
  }
}

export interface StorePage {
  url: string;
  site: string;
  spider: string;
}

// The distinct store pages of an edit's sources, in source order.
export function storePages(record: EditRecord): StorePage[] {
  const seen = new Set<string>();
  const pages: StorePage[] = [];
  for (const s of record.sources) {
    if (!s.sourceUrl || seen.has(s.sourceUrl)) continue;
    seen.add(s.sourceUrl);
    let site = s.sourceUrl;
    try {
      site = new URL(s.sourceUrl).hostname.replace(/^www\./, "");
    } catch {
      // keep the raw URL
    }
    pages.push({ url: s.sourceUrl, site, spider: s.spider });
  }
  return pages;
}
