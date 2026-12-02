# Navigating the edits map (#52, #53, #54)

A proposal for how people move around the edits map: the default view, finding and
applying a filter to one spider or Wikidata ID, the URLs, and Back. It builds on the
detail panel spec in #52 (comment 7340863134). Sketch: `index.html` here, or the PNGs
`f1.png` to `f4.png` and `phone.png`. The data in them is made up.

## The idea in one paragraph

Three pieces of state are independent of each other: **which map** (suggested edits
or matches), **which scope** (everything, one spider, or one Wikidata ID) and **which
item is selected**. Each one has exactly one place in the UI and one place in the URL.
The map is a switch at the top of the panel. The scope is the search field in the app
bar, which turns into a chip when a filter is on. The selection is the panel. The panel
always shows the most specific thing: the selected item if there is one, otherwise the
scope's summary, otherwise the legend. The only new control on screen is the search
field.

## 1. Default: every edit

- `/edits` shows all of `edits.pmtiles`. A click on a dot opens #52's panel.
- At rest, the panel is the legend, as today. Its top row is the switch
  **Suggested edits | Matches**, because the legend is what changes with it. The class
  legend shows counts in view, as `LegendCard` does now.
- The context layer (#52, ATP places with no edit) is one checkbox in the legend,
  "Places from AllThePlaces with no edit", off by default.
- On a phone, the sheet peeks with "Suggested edits · 2,418 in view", and swiping up
  shows the legend and the switch.

## 2. Finding a spider or brand: one search field

- A field in the app bar: **"Search brand, spider or Q-ID"**. On a phone, it takes
  the bar's width and the wordmark shrinks to the flower.
- It searches the names in `index.json` in the browser (about 9,400 keys, tens of KB),
  so it's instant and needs no Wikidata call. Matching is case- and accent-insensitive
  on word starts. A pasted `Q680727` or `denner_ch` jumps straight to its row.
- Results come in two groups: **Brands, operators and networks** (the Wikidata names)
  first, since that's what most people look for, then **Spiders**. Each row shows its
  edit count. A key with no edits this week is still listed, greyed out, and opens its
  statistics page instead of an empty map.
- The keyboard works as usual: ↑↓, Enter, Escape. Pressing `/` focuses the field.
- Later, the same field can also find a place name (Nominatim) to jump the camera. It
  would be a third group, and no new widget.

The same field works on the matches map. There, picking a spider opens today's spider
page (`/spiders/x`), and picking a Wikidata ID opens `/wikidata/Q…`. This replaces the
need to go through the drawer and the spider list just to find one spider.

## 3. Filtered to one key

- After picking a result, the field shows a chip: **Migros · brand ✕**. The ✕ clears
  the filter and keeps the camera. Clicking the chip opens the search to pick another
  key.
- The map loads the key from `edits-by-key.zip` and fits its `bbox`, unless the URL
  already has a camera.
- The panel at rest shows the key's summary instead of the legend: name, Q-ID link,
  edit count, a bar per topic, the class counts (which also serve as the legend), and
  links to the statistics page for the spider or Wikidata item. All of it comes from the
  key's GeoJSON and `index.json`, with no extra download.
- A key that isn't in the index shows "No suggested edits for Migros this week" and a
  link to its statistics page.

## 4. Getting into a filter without the search field

These links are the main way in, more than the search field, and they add no widgets:

- **In the edit panel (#52)**: the brand (`brand:wikidata` label) and the spider in
  the Sources section are links to the filtered map, with counts such as
  "Migros · all 412 edits". That takes you from one edit to all of a brand's edits in
  one tap.
- **On the spider and Wikidata pages**: "412 suggested edits on the map →" (#54 item 4).
- **In the spider list**: an edits column, linked.

## 5. Inside a filter, an edit is selected

- The panel shows #52's detail with a pill at the top: **‹ Migros · 412 edits**. The
  pill, Escape and the panel's × all close the edit and keep the filter.
- Clicking another dot of the key swaps the panel's content in place.

## 6. URLs

The URLs follow the existing pattern in `route.ts` (path for the view, then the camera,
then `?sel=`), instead of #54's `/edits?spider=…`. That way, the map switch only swaps a
prefix, and the filtered edits map mirrors the spider page it's linked to.

| URL | shows |
| --- | --- |
| `/edits` | all edits, default camera |
| `/edits/12/47.37/8.54` | all edits, with a camera |
| `/edits/spiders/migros_ch` | edits of one spider, fitted to its bbox |
| `/edits/wikidata/Q680727` | edits of one Wikidata ID |
| `/edits/wikidata/Q680727/15/47.38/8.53` | the same, with a camera (no fit) |
| `…?sel=edit/<id>/<lat>/<lng>` | plus a selected edit |
| `/spiders/migros_ch`, `/wikidata/Q680727`, `/` | matches map, as today |

- **The selection carries a position**, as `atp/<spider>/<lat>/<lng>` does today. In
  the unfiltered map, the app needs the position to fetch the z14 tile and find the
  edit by `id`. In a filtered map, the GeoJSON has it anyway. If no feature in that tile
  has the `id` (for example, because the link is from an old week), the panel says the
  edit is gone from this week's data.
- **The switch** maps `/edits/spiders/x` ↔ `/spiders/x` and `/edits/wikidata/Q` ↔
  `/wikidata/Q`, and keeps the camera. It drops the selection, since an edit and a
  matched place are different items. The matches map can't filter by Wikidata ID, so
  `/wikidata/Q` there shows the Wikidata page over the unfiltered map, as it does today.
- **Which map `/` opens is open.** I'd keep `/` as the matches map for now, so links
  that have already been shared still work. Once #52 to #54 have shipped, `/` could
  become the edits map, and the matches map would move to `/matches/…`.

## 7. Back and history

| action | history |
| --- | --- |
| pan or zoom | replace (as now) |
| open an edit when none is open | push |
| click another dot while one is open | **replace**, so Back closes the panel instead of stepping through every dot clicked |
| pick a search result, follow a brand or spider link, ✕ on the chip | push |
| switch between edits and matches | push |
| back pill, Escape, × | push the same route without `sel` |

Since the camera is kept in every entry, Back after a filter should return to where
the person was before they searched. Today, `MapView` reads the camera only on first
load. To make this work, it should also `jumpTo` the entry's camera on `popstate`,
when it differs from the current one. This applies to the matches map as well, so I'd
make the "replace when switching selection" rule apply to both maps at once.

## What this asks of the code

- `route.ts`: a `map: 'edits' | 'matches'` field on the route, the `/edits` prefix,
  and a `{kind: 'edit', id, lat, lng}` selection.
- A `SearchField` in `AppBar`, fed by an `index.json` hook shared with #54's loader.
- The panel chooses selection, then scope summary, then legend, for both maps.
- `useRoute`: move the camera on `popstate`.
