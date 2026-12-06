// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from "vitest";
import { spiderSourceUrl } from "./spiderSource.ts";

describe("spiderSourceUrl", () => {
  it("links straight to the file", () => {
    expect(
      spiderSourceUrl("ja_bank_jp", "locations/spiders/ja_bank_jp.py"),
    ).toBe(
      "https://github.com/alltheplaces/alltheplaces/blob/master/locations/spiders/ja_bank_jp.py",
    );
    expect(
      spiderSourceUrl(
        "511_nl_ca",
        "locations/spiders/infrastructure/511_nl_ca.py",
      ),
    ).toBe(
      "https://github.com/alltheplaces/alltheplaces/blob/master/locations/spiders/infrastructure/511_nl_ca.py",
    );
  });

  it("searches without a file", () => {
    expect(spiderSourceUrl("ja_bank_jp", null)).toBe(
      "https://github.com/search?type=code&q=repo%3Aalltheplaces%2Falltheplaces%20path%3Alocations%2Fspiders%20filename%3Aja_bank_jp.py",
    );
  });

  it("searches for an odd file", () => {
    for (const file of [
      "../evil.py",
      "locations/spiders/../../x.py",
      "https://example.org/x.py",
      "locations/spiders/x.js",
    ]) {
      expect(spiderSourceUrl("x", file)).toMatch(
        /^https:\/\/github\.com\/search\?/,
      );
    }
  });
});
