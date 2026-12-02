# Edit details panel: mock and rationale

Mock for the panel shown when someone clicks a suggested edit (brawer/osmdiffs-app#52).
Screenshots of a static HTML mock.
Sample data is made up; the map is an old screenshot, greyed out, with placeholder dots.

| File | What it shows |
| --- | --- |
| `wide-light.png`, `wide-dark.png` | A modify, wide screen |
| `phone-light.png`, `phone-dark.png` | The same, phone bottom sheet at half height |
| `changed-*.png` | Element edited on OSM since the run: needs_review, already applied, changed since, a warning |
| `create-*.png` | A new place inside a host, with a warning |
| `states-*.png` | Every state a tag can be in, side by side |
| `editor-*.png` | Later, not #52: the same panel as an editor |

## Order, top to bottom

1. **Icon, name, action chip, topic chips.** The icon from #53 is a 40 px disc left of the title: the same white glyph on the same action colour as the selected marker on the map, so the two read as one thing (as iD shows the preset icon at the top of its inspector). An edit with an empty `icon` gets a plain disc in the action colour. If the app ever derives the preset name ("Pharmacy"), it fits as a subtitle under the name.
2. **Evidence card.** The `source_url` (store page) as a large tap target right under the title, with its domain and path, so checking the claim is one tap. If there are several sources, one card each (or the first plus "N more").
3. **OSM element** with its version, linked to openstreetmap.org. When the live check finds the same version (the usual case), only a small "✓ current" follows it, with no box.
4. **Warnings**, always expanded, in plain words, above the changes they affect. A tag that a warning concerns also gets a ⚠ hint under it.
5. **Live check box**, only when something happened: edited since (amber, and then each tag is sorted into open, already in OSM, or OSM changed since), or deleted.
6. **Suggested changes**, one card per tag.
7. **Unchanged tags**, a quiet key/value list (collapsed on phones), so a person can recognise the place without leaving the panel.
8. **Sources**: spider, fetch date, match distance.
9. **Footer**: Open in iD, Open in JOSM, Copy tags. Nothing here edits OSM yet.

## The tag card

Each changed tag is a card with a coloured rule on the left, the key, and a status in words and a glyph (colour is never the only cue):

- **+ Add** (`old: null`), **~ Change**, **− Remove** (`new: null`)
- **? Needs a person** (`needs_review`): shows OSM's value and AllThePlaces' value and suggests nothing
- **✓ Already in OSM** (live tag equals `new`), faded
- **! OSM changed since** (live tag no longer equals `old`): shows OSM then, OSM now, and the suggestion

Values are stacked ("OSM now" above "Suggested") rather than side by side, so long values such as `opening_hours` and URLs use the panel's full width at 400 px and on phones. The differing characters are marked (struck through in OSM, highlighted in the suggestion), which matters most for opening hours. The `reason` becomes one short sentence under the values.

## Toward an editor

The card is already the unit an editor needs: a key, OSM's value, a proposed value, and a decision. For the editor, each card gains Apply / Skip and an editable value; unchanged tags become editable rows with a List / Text toggle as in iD; "+ Add a tag" appears; a sticky footer collects a changeset comment and uploads. Nothing has to move, only controls appear. Building #52's panel on a `{key, osm, proposed, reason, state}` row model now keeps that path open.

## Colours

New tokens beside the existing Paper & Plum ones, with light and dark values: `--add` (green), `--change` (amber), `--remove` (brick), `--review` (violet), `--done` (faint ink). The map's dot colours for the edits layer are a separate decision.

## Wikidata IDs

Any value that is a Wikidata ID (`brand:wikidata`, `operator:wikidata`, …) is a link to wikidata.org, shown right away. Its label follows as "Q680727 · Migros" once the Wikidata API answers. One `wbgetentities` call per panel covers every ID in it, old and new values alike (`ids=Q1|Q2&props=labels&languages=<browser language>|en&origin=*`). Results are cached per ID, and if the call fails the ID simply stays without a label. For a changed `*:wikidata` tag this shows the reviewer which brand is replaced by which, without leaving the panel. (The IDs in the mock are sample data.)
