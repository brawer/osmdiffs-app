<!--
SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
SPDX-License-Identifier: MIT
-->

# Localization

The interface's messages are written in English and translated on Hosted
Weblate ([#124](https://github.com/brawer/osmdiffs-app/issues/124)). The app
picks a language from the `lang` URL parameter, such as `?lang=de-CH`; without
one, it is in English.

## Files

- `src/locales/en.yaml` has the English messages, written by hand in
  [Unicode MessageFormat 2](https://messageformat.unicode.org/). Each message
  has an id, such as `class.food`, and can have a note for translators. If it
  has variables, it needs an example of what each may stand for. The comment
  at the top of the file explains the format.
- `src/locales/<language>.json`, such as `de-CH.json`, has the translations
  into one language, named by its BCP 47 tag. They come from Weblate; don't
  edit them by hand, since the next download from Weblate replaces them.
- `npm run messages` checks all of these and compiles them into
  `src/locales/messages.gen.json`, which the app imports. The `dev`, `build`,
  `typecheck` and `test` scripts run it first. A problem in `en.yaml` stops
  the build; a broken translation is left out with a warning, and the app
  shows the English message instead.

In the code, `t('class.food')` from `src/lib/messages.ts` gives a message in
the interface language, falling back from `de-CH` to `de` to English.

## The metrics dashboard

The messages of the metrics dashboard (`/metrics`) are in a catalog of their
own, `src/locales/metrics/en.yaml`, in the same format. It loads with the
dashboard, not with the rest of the app. In the code, `t()` comes from
`src/features/metrics/messages.ts`.

This catalog isn't on Weblate yet, so the dashboard is in English only. Its
numbers and dates do follow the `lang` parameter, like those of an
untranslated message. Translations would go next to `en.yaml`, such as
`src/locales/metrics/de.json`, and `npm run messages` would include them. To
have them made on Weblate, the scripts below need to sync this folder with a
second component; so far, they only know `src/locales/`.

## Weblate

Weblate holds the messages as XLIFF 2.0, one file per language, in a
component without a repository. Every Monday, the
[`weblate` workflow](../.github/workflows/weblate.yml) syncs it with
`src/locales/` by running `scripts/sync-weblate.mjs`:

1. It downloads each language's file from Weblate.
2. It brings each file up to date with `en.yaml`, keeping the translators'
   work: it adds new messages, drops removed ones, and marks a translation
   for review when its English message has changed.
3. It uploads only the files that step 2 changed. Most weeks, en.yaml didn't
   change, so nothing is uploaded and nothing translators did in the
   meantime can be overwritten.
4. It sets each message's explanation on Weblate to its note in `en.yaml`.
5. It writes the finished translations to `src/locales/<language>.json`,
   leaving out the ones that are missing, marked for review, or not valid
   MessageFormat 2. If any of them changed, it opens a pull request from the
   `weblate/translations` branch, or updates the open one.

A language that has translations in git but not on Weblate is added there.
To run the workflow by hand, use "Run workflow" on its page in the Actions
tab; "dry run" uploads nothing and opens no pull request.

Then, in a second job, it puts screenshots on Weblate, which shows them to
translators next to the messages they contain; see below.

`scripts/l10n.mjs` does steps 2 and 5 on local files, without Weblate:

```sh
node scripts/l10n.mjs export DIR   # src/locales/ → DIR/*.xliff
node scripts/l10n.mjs import DIR   # DIR/*.xliff → src/locales/*.json
```

### Screenshots

`scripts/screenshots.mjs` opens the screens that its `SCREENS` list names,
in a production build of the app with this week's data. It opens them with
`?l10n=ids`, which makes `t()` append each message's id in invisible
characters, so that the script can find each message on the page. For each
message that a screen shows, it scrolls the message into view if it is
below the fold, puts a dark mask over everything else (an overlay with a
hole of half an em around the text, which doesn't change the layout), and
takes a picture, named `<screen>: <message id>`. It then lists the messages
of `en.yaml` that no screen shows, in the log and the run's summary.
`scripts/upload-screenshots.mjs` puts the pictures on Weblate, each linked
to its message, replacing the ones of the same name and deleting the ones
of a screen that no longer shows their message. To take them locally:

```sh
npm run build
OSMDIFFS_DATA_ORIGIN=https://osmdiffs.brawer.ch npx vite preview &
node scripts/screenshots.mjs /tmp/screenshots
```

`OSMDIFFS_DATA_ORIGIN` makes the dev and preview servers fetch `/data/*`
from production instead of the local `data/` folder. The job takes the
screenshots again only when the app's code or English messages changed, so
a new week's data alone doesn't change them. Each run keeps them as an
artifact for two weeks, to look at.

When a message is on no screenshot, because it only shows after a click or
on another page, add a screen to `SCREENS` that shows it. Keep the names of
the existing screens, since Weblate keeps a screenshot by its name.

Warnings about a place can't rely on this week's data, since no place may
have that problem anymore. Their screens show the made-up places of
`scripts/sample-places.mjs` instead, which the script serves to the page in
place of `edits.pmtiles` and the OpenStreetMap API. The labels in an address
that depend on the country (`address.*`) have such places too; for those, the
script first opens the address with a click, and for `addresseditor.claims.*`
also the country, in a disputed area. When you add a `warning.*` or
`address.*` message to `en.yaml`, add a place that has it; a test fails until
there is one.

### Quirks

- Weblate doesn't know MessageFormat 2, so translators edit messages such
  as `{$count} edits` as text. Each message's id is shown as its context.
- XLIFF 2.0 can give a placeholder a sample value for translators to see,
  such as “165 m” for `{$distance}`, but Weblate doesn't show it
  ([weblate#23828](https://github.com/WeblateOrg/weblate/issues/23828)).
  So for now, the sync adds the `examples` of `en.yaml` to the message's note,
  as text. Once Weblate shows them, `scripts/xliff.mjs` can write them as `disp`
  instead, without changing `en.yaml`.
- Weblate doesn't read the notes from the files yet, because Translate
  Toolkit 3.21, which reads them for Weblate, looks in the wrong place
  ([translate#6856](https://github.com/translate/translate/issues/6856)).
  So the sync also writes each note into the message's explanation, which
  Weblate shows next to it.
- The template for new languages, `en.xliff`, stays as it was when the
  component was created, since Weblate takes new source files only for
  formats it can merge itself
  ([weblate#16691](https://github.com/WeblateOrg/weblate/issues/16691),
  [translate#6857](https://github.com/translate/translate/issues/6857)). A
  language added on Weblate starts with the messages of that template, and
  the next sync adds the rest.

### Setting it up

1. On [Hosted Weblate](https://hosted.weblate.org/), create a project and,
   in it, a component from uploaded files: run
   `node scripts/l10n.mjs export /tmp/l10n` and upload `/tmp/l10n/en.xliff`.
   Choose these settings:
   - file format: XLIFF 2.0 translation file;
   - file mask: `*.xliff`, and template for new translations: `en.xliff`,
     with no monolingual base language file;
   - source language: English;
   - language code style: BCP 47, so that files are named like `de-CH.xliff`;
   - license: MIT.
2. In the project's settings, under API access, create a project token, and
   add it as the repository secret `WEBLATE_TOKEN`.
3. Add the repository variable `WEBLATE_COMPONENT`, set to
   `<project>/<component>` as in the component's URL.

The pull requests come from the brawer-release-bot GitHub App, as
release-please's do (see [RELEASING.md](../RELEASING.md)), because GitHub
runs no CI for a pull request that the workflow's built-in token opens.
Without the App, the workflow still syncs, but opens no pull request.
