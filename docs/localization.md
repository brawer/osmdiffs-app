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
  has an id, such as `class.food`, and can have a note for translators. The
  comment at the top of the file explains the format.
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

## Weblate

Weblate holds the messages as XLIFF 2.0, one file per language, in a component
without a repository. `scripts/l10n.mjs` converts between those files and
`src/locales/`:

```sh
node scripts/l10n.mjs export DIR   # src/locales/ → DIR/*.xliff
node scripts/l10n.mjs import DIR   # DIR/*.xliff → src/locales/*.json
```

`export` writes `DIR/en.xliff`, the template for new languages, and a file for
each language. Put Weblate's current files in `DIR` first: `export` brings them
up to date with `en.yaml` and keeps the translators' work, marking a
translation for review when its English message has changed. A language
without a file in `DIR` starts from its JSON in `src/locales/`.

`import` takes the finished translations from each file, leaving out the ones
that are missing, marked for review, or not valid MessageFormat 2.

Weblate doesn't know MessageFormat 2, so translators edit messages such as
`{$count} edits` as text. Each message's id is shown as its context. Weblate
doesn't show the notes yet, because Translate Toolkit 3.21, which reads the
files for Weblate, looks for them in the wrong place
([translate#6856](https://github.com/translate/translate/issues/6856)).
