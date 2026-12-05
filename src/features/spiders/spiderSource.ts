// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

const REPO = "alltheplaces/alltheplaces";

// A link to the spider's source in the AllThePlaces repository. With the
// file that AllThePlaces' run statistics name, this is the file itself;
// without, as in older spider statistics, a code search for it, since
// some spiders live in subfolders such as spiders/infrastructure/.
export function spiderSourceUrl(spider: string, file: string | null): string {
  if (
    file &&
    /^locations\/spiders\/([\w.-]+\/)*[\w.-]+\.py$/.test(file) &&
    !file.includes("..")
  ) {
    return `https://github.com/${REPO}/blob/master/${file}`;
  }
  const q = `repo:${REPO} path:locations/spiders filename:${spider}.py`;
  return `https://github.com/search?type=code&q=${encodeURIComponent(q)}`;
}
