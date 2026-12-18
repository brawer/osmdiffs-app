<!--
SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
SPDX-License-Identifier: MIT
-->

# Payment methods

The contact card shows a place's `payment:*` tags as a grid of logos (the
Payment group), rather than as a list of keys. This page describes how the
group works and how to change the list of methods it knows.

## At rest

The group is a grid of five columns. It shows each method that the place has
a value for:

- an accepted method (`payment:visa=yes`) as its logo;
- a method that the place doesn't accept (`=no`) as its logo in grey, with a
  thick stroke across it, in the text colour rather than red, to keep the card
  calm;
- all tags that the config doesn't know, as one "···" cell, however many there
  are;
- `payment:others=no` as "Nothing else", at the end;
- the deprecated `payment:none` as "No payment".

Methods without a tag (unknown) aren't shown. A place without any payment tags
shows a row of dots, so that there is something to click. Shops, services,
restaurants, lodging, health and leisure places show the group even when
they have no payment tags; other places show it only if they have some.

If any payment tag waits for review, because OpenStreetMap and the source
disagree, the whole grid turns yellow, with "Differs" or "New" beside the
heading. The editor shows which methods differ.

## The editor

A click on the grid opens the editor in place, as a raised card:

- A section for each kind of method (`categories` in the config): cash,
  cards and contactless, card networks and mobile wallets for every place, fuel
  cards for fuel stations, and any kind of which the place has a method.
- Each section shows the country's most-used methods, one row: by the
  config's `priority` for the country, then by how often OpenStreetMap uses
  them. It also shows every method that the place has a value for, however
  rare. The country is the place's `addr:country`; without one, the editor
  shows the methods used worldwide.
- A tap cycles a method through accepted (✓, green), not accepted (✕, red) and
  unknown (no tag). A dot in the place's class colour marks a changed cell.
- A long press, a right click or Enter opens a menu under the cell, with the
  tag it writes and the three states. Y, N and Delete set a state directly,
  and the arrow keys move between cells.
- A yellow cell waits for review. It shows OpenStreetMap's value, and the
  source's value in the yellow tab in its top right corner. A tap opens the
  menu with both values; picking any value settles it.
- Tags that the config doesn't know are under Others, with their keys as
  words: `payment:coop_supercard` is "Coop Supercard".
- Names are in the interface's language where the config has one: English,
  or the one in the URL's `lang` parameter, such as `?lang=zh-TW`. In search,
  menus and tooltips, the name that people use in the place's country follows
  if it is different, so that it can be matched with the signs at the place:
  "Mir · Мир" in Russia, "Alipay · 支付寶" in Taiwan. The country's languages
  are its official ones in CLDR (the cldr-core package), most-spoken first.
- Search, at the bottom, finds methods by name, other names and key, in any
  language, ignoring case and accents. Before typing, it lists the kinds that
  aren't shown yet. Picking a method adds it as accepted.
- Only text that starts with `payment:` can add a key that the config doesn't
  know, so that words typed to search never become tags. The key must be
  lowercase letters, digits and underscores; modifiers such as
  `payment:cash:denominations` aren't methods.
- "That's all" writes `payment:others=no`. While it is on, unknown methods
  show a thin stroke, as they are implied not to be accepted.
  `payment:others=yes` stays as it is.
- `payment:x=only` becomes `payment:x=yes` and `payment:others=no`, unless
  `payment:others` already has a value.
- For `payment:none`, a note offers to replace it with `fee=no`, or to remove
  it.
- Nothing changes until Done. Cancel, Esc or, on a phone, Back leaves
  everything as it was.

Setting a method never sets its parents: Visa doesn't imply credit cards.
`parents` in the config is for grouping and search only.

## The config

The methods are in
[`src/features/edits/payments/payments.yaml`](../src/features/edits/payments/payments.yaml),
which is edited by hand. Its fields are described in
[`payments.schema.json`](../src/features/edits/payments/payments.schema.json),
which editors with the YAML language server use to check the file as you type.

[`scripts/build-payments.mjs`](../scripts/build-payments.mjs) checks the file
and compiles it to `payments.gen.json`, which the app imports. The JSON is
generated, so it is git-ignored. `npm run dev`, `build`, `typecheck` and `test`
write it first; `npm run payments` does just that, and
`node scripts/build-payments.mjs --check` checks without writing. The checks
are those of the schema, and:

- every `category`, `parents` entry and `replaced_by` names one that exists;
- `replaced_by` is only for `status: deprecated`;
- no key belongs to two methods, by id or by `osm_keys`;
- every logo exists;
- `abstract` methods have no tags in OpenStreetMap.

### Adding a method

1. Check how OpenStreetMap spells the key, on the
   [wiki](https://wiki.openstreetmap.org/wiki/Key:payment:*) and on
   [taginfo](https://taginfo.openstreetmap.org/search?q=payment%3A). The
   method's id is the most-used spelling, without `payment:`. Other spellings
   go into `osm_keys`. The editor edits a place's tag under the spelling it
   already has, and never rewrites one spelling into another.
2. Give it a `name` (`default` in English, and other languages by BCP 47 tag),
   a `category` and its `regions` (`"001"` for the whole world, `EU`, or
   country codes; quote `"NO"`). Add `priority` for the countries where it is
   among the first that people look for.
3. Take `status` from the wiki: the key's own page if it has one, else
   `de_facto` if it is listed on Key:payment:\* or its subpages. Mark
   deprecated methods with `status: deprecated` and their `replaced_by`; the
   editor shows them only on places that have the tag.
4. Pick a logo, if there is a good one:
   - `simple-icons/<slug>` from [Simple Icons](https://simpleicons.org/) (CC0),
     installed from npm. Such a logo is drawn in the brand's colour, and in the
     text colour on dark paper (`dark: auto`).
   - `drawn/<name>` for our own drawings in
     [`logos/drawn/`](../src/features/edits/payments/logos/drawn/): marks that
     Simple Icons doesn't have, such as Mastercard's, Maestro's and TWINT's, and
     line icons for generic methods such as cash. A drawing may only use
     `path`, `circle`, `ellipse`, `rect`, `line`, `polyline`, `polygon`,
     `text` and `g`, with presentation attributes; the build turns it into data
     rather than markup. `dark: invert` swaps its light and dark for dark
     paper, as for TWINT's black badge.
   - Without a logo, the editor shows `short`, or else the name, as a word
     mark.
5. Set `label: false` if the logo spells the method's whole name, as Visa's
   does; the name then shows only as the cell's tooltip and accessible name.
6. Run `npm run payments`.

How often OpenStreetMap uses each key is in
[`osm-taginfo-counts.json`](../src/features/edits/payments/osm-taginfo-counts.json),
for the order of methods without a priority. `node scripts/fetch-payment-counts.mjs`
refreshes it from taginfo. The app never asks taginfo itself.

## Known gaps

- The osmdiffs pipeline doesn't write `payment:*` changes yet, so on edits,
  cells only turn yellow where the card compares a place's tags with
  AllThePlaces' directly.
