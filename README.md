# bivio

A web app (installable PWA) for playing multiple digital gamebooks.

The game engine, the story format, the book checker and a web reader that can be installed and used
offline are in place, with a short demo book and the draft of a longer one. To write a book, read the
[author guide](docs/authoring.md).

## Requirements

- Node.js 24
- npm 11

## Getting started

```sh
npm ci
npm run dev --workspace @bivio/web   # then open the address it prints
```

To try the production build instead:

```sh
npm run build
npm run preview --workspace @bivio/web
```

## Scripts

Run from the repository root.

| Script                            | What it does                        |
| --------------------------------- | ----------------------------------- |
| `npm run lint`                    | ESLint and Prettier check           |
| `npm run format`                  | Rewrite files with Prettier         |
| `npm run typecheck`               | TypeScript check of every workspace |
| `npm test`                        | Vitest in every workspace           |
| `npm run coverage`                | Engine tests with line coverage     |
| `npm run e2e`                     | End-to-end tests in a real browser  |
| `npm run build`                   | Production build of the web app     |
| `npm run story-check -- <folder>` | Check the books in a folder         |
| `npm run notices`                 | Rewrite the third-party notices     |
| `npm run deploy`                  | Build and publish the web app       |

`npm test` also runs the tests under `scripts/` and `drafts/`. It leaves out working copies under a
`worktrees` folder: their tests are not those of this one.

## Layout

| Path                   | Content                                                  |
| ---------------------- | -------------------------------------------------------- |
| `packages/engine`      | Game engine: pure TypeScript, no DOM and no UI framework |
| `apps/web`             | React and Vite web client                                |
| `packages/story-check` | Command line wrapper of the book checker                 |
| `stories`              | One folder per book: `story.json`, `locales/`, `images/` |
| `docs`                 | The author guide                                         |

`@bivio/engine` is consumed as TypeScript source by the other workspaces, so it has no build step
of its own. It imports only its own modules and Zod, which `npm run lint` enforces.

## Engine

A book is data: `story.json` describes the structure and `locales/<language>.json` holds the
texts, referred to by key. The format is defined by the schema in
[`packages/engine/src/schema.ts`](packages/engine/src/schema.ts), and the public API is
[`packages/engine/src/index.ts`](packages/engine/src/index.ts). A game is a pure reducer over
plain data: the same story, seed, cross-run memory and actions always give the same state.

## The web reader

The books offered are the folders under `stories/` when the app is built: adding a folder adds a
book. The library is at `#/`, the page of a book (cover, description, languages, start or
continue) at `#/book/<id>` and its reading at `#/book/<id>/read`, so the build works from any
folder of a server. The visual rules are in [`apps/web/DESIGN.md`](apps/web/DESIGN.md).

Each book in the library says its genres, the age it is for and how long a reading takes, where it
declares them, and the library can be narrowed by genre and by age. Only filters that could change
what is shown are there. What is filtered is part of the address (`#/?genre=mystery&age=12`), so
back and forward work, and is kept for the next visit. A book may ask to be shown to a beginning
reader, with large pictures and type and with its words in capitals: see the
[author guide](docs/authoring.md#who-the-book-is-for).

The texts of the interface are in `apps/web/src/locales`, one file per language; the lint refuses a
text written in a component. A book can be written in other languages: they are offered too, and
where a book lacks the chosen one it shows its base language. A locale file is named with its
language tag, such as `fr.json` or `pt-BR.json`; one named otherwise is left out, and
`story-check` reports it.

Games are saved in the browser (IndexedDB) after every action, one for each book, and the page says
when the last save was made, or why it could not be. The reader can also keep saves under a name,
and load, rename or delete them; loading over a game in progress asks first. What earlier games found
is kept apart from the games, and joined with what is stored at each save, so that it is not lost
when a book is open in two windows. The page of a book shows it (endings, secrets, how much has been
explored) and can forget it. A game is another matter: a window whose page is no longer the latest
says so and offers to load the saved game, without replacing it.

A map, opened from the page being read (`Alt`+`M`), shows the places of this game and of earlier
ones, the ways taken and, as a dot, each way not taken. It says nothing of where those lead, nor of
how much is left. The same is given as a list.

A book may instead draw a map of its own (see the
[guide](docs/authoring.md#a-geographic-map)): its picture, the places reached, where the reader is,
the ways taken and those seen to be closed, with zoom, "centre on me" and a list of places. Nothing
of a place not reached is given to the page.

A story may give each of its moods a set of colours, which the page takes while the mood lasts.

The language is chosen from a list that names each one in itself, with a small flag drawn for those in
`apps/web/src/i18n/flags.ts`; a language without one shows its code, so adding a language still needs
no code. The page at `#/about`, linked at the foot of the library, gives the version, the licence, the
sources and what the app carries of others. It is kept for offline reading like the rest.

## Installing the app

The app is installed from the browser, once it has been published on an `https` address (or
opened on `localhost`). Nothing is downloaded from a store.

| Device                  | How                                                                                 |
| ----------------------- | ----------------------------------------------------------------------------------- |
| Windows, Edge or Chrome | **Install** in the library, the icon in the address bar, or in Edge menu → **Apps** |
| Android, Chrome         | **Install** in the library, or menu → **Add to Home screen** → **Install**          |
| iPhone and iPad, Safari | **Share** → **Add to Home Screen**                                                  |

On iOS the installed app has storage of its own: a game started in Safari is not in the installed
app, and the other way round. Elsewhere the installed app and the browser share the games.

The invitation in the library goes away for good when dismissed, and is never shown in the
installed app.

## Offline

A service worker keeps the app on the device at the first visit: code, fonts, icons and the covers
and descriptions of the books. A book itself (its story, texts and pictures) is brought the first
time it is opened and kept from then on; its page says when it is there. A book opened once is read
with no connection, a game in progress included; one never opened says that it needs a connection
the first time, and arrives by itself when the network is back. Nothing is ever requested from
another site.

The books are kept in a cache of their own (`bivio-books`). A new version of the app brings, before
it waits to be taken, the new version of each book already kept; the old one is dropped only once the
app is the newer one and the new book is all there. A book that could not be brought is read in its
older version, whole: texts and pictures of two versions are never mixed. Coming from a version that
kept every book, the new one does not take its place until it has all of them.

Keeping is what the browser allows: it may remove the files and the saved games of a site when the
device runs short of space, and Safari may do so for sites not visited for some time that have not
been added to the Home Screen.

If only the cache of the site is cleared, by developer tools or a cleaning program, while its
service worker stays, the app goes on working online but no longer offline, and does not say so,
until the next version is published. Unregistering the service worker and opening the app again while
online puts it right; so does clearing all the data of the site, which also removes the saved games.

## Updates

The app looks for a new version when it is opened, when it comes back to the foreground and every
hour. A new version is downloaded beside the one in use and **waits**: a notice offers to reload,
and the reader may carry on and choose **Later**. Reloading keeps the games and what was found,
which are written after every action.

Once one window has taken the new version, the other windows of the app say that they are out of
date and ask to be reloaded before anything else is done in them. The same happens to a page whose
database has been changed by a newer version.

A release that changes the format of the saved games must raise `saveVersion` and migrate the old
ones; one that changes the stores of the database must raise `DATABASE_VERSION` in
`apps/web/src/saves/indexeddb.ts`.

## Publishing

The app is static files, published on [Cloudflare Workers static
assets](https://developers.cloudflare.com/workers/static-assets/), which the free plan covers. The
settings are in [`apps/web/wrangler.jsonc`](apps/web/wrangler.jsonc).

The site is published **by hand, from a commit whose checks in GitHub have passed**:

```sh
npx wrangler login    # once
git status            # nothing uncommitted: what is in the folder is what gets published
npm run deploy
```

Do not connect the repository to a service that publishes every push: it would not wait for the
checks, and a release that fails them would reach the readers' devices.

Rules for every release, on any hosting:

- **Never publish an older build again once the version of the database has been raised**, not with
  the dashboard's rollback either: devices that have opened the newer one can no longer use an older
  app, which stops and says so. Undo a change by releasing a new version that undoes it. The database
  is now at version 2.
- **The service worker must not be cached**, nor the page and the manifest: `public/_headers` asks
  for them again at every visit. Without it, readers would hear of a new version late or never.
- **A missing file must be answered as missing.** A home page sent with status 200 in its place
  would be kept by the service worker as that file. Here `404.html`, made by the build, is sent with
  status 404.

No file is given a long life, not even those under `assets/`, which have their content in their name:
on Cloudflare the headers of a path also go to its "not found" answers, and a browser would go on
believing that a file is missing. Everything else is revalidated at every request, as Cloudflare does
by default, and speed and offline reading come from what the service worker keeps on the device. It
fetches past the browser's cache when it first keeps a file, so another hosting that did remember
such an answer would not stop it.

## Pictures

A book may have a cover and one picture for each section, each with a text for those who cannot see
it. The files are in the `images` folder of the book:

```jsonc
"cover": { "src": "images/cover.svg", "altKey": "cover.alt" },
"sections": {
  "gate": { "image": { "src": "images/gate.svg", "altKey": "gate.image" } /* … */ }
}
```

- Types: `svg`, `png`, `jpg`, `jpeg`, `webp`, with the extension in lower case. At most 200 KiB
  (204,800 bytes) each, and not empty.
- Names are matched with their case, folder `images` included: a system that ignores it would hide
  a picture that another one, building the app, does not find.
- Shapes the reader keeps room for: covers 2:3, scenes 16:9. Another shape is fitted inside.
- `altKey` is a text like any other, in every language of the book.
- SVG files are shown as images: they cannot run scripts or load anything else, so fonts and
  pictures they use must be inside them.

`story-check` reports a declared file that is missing, a text missing or blank in a language, a type
not listed, an empty file or one too large (errors), and a file nothing shows (warning).

### What the pictures give away

The reader shows only the picture of the page being read: no other one is on the page or in its
markup, apart from the map of a book that draws one, which is meant to give nothing away. In a build
the files are named after their content alone (`assets/img/<hash>.svg`).

This keeps a reader from coming across later pages, not from looking for them: once a book has been
opened its texts, structure and pictures are all on the device (`books/<id>.<hash>.json`). A book
never opened is not downloaded. The development server serves the same files.

### Fixing the dice

In the development server, and in builds made with `--mode e2e`, `?seed=<number>` in the address
fixes the dice of the games started from then on, for example `/?seed=5#/book/glasshouse-night`.
A normal build ignores it.

### End-to-end tests

`npm run e2e` builds the app, serves it under `/bivio/` and drives it with Playwright: whole games
in Italian and English, resuming after a reload, the maps, the saves and the colours of the moods, books brought when first opened, reading with the keyboard only, an automated
accessibility scan, reading with no server and no network or where the browser keeps nothing, taking
a new version with the app open in several windows, the browser's criteria for installing, and that
pictures and notices move nothing when they arrive. A second build, made for the update tests, goes
to a temporary folder. On a developer's machine it uses the installed Microsoft Edge; where `CI` is
set it uses Playwright's Chromium (`npx playwright install --with-deps chromium`).

## Checking a book

```sh
npm run story-check -- stories/glasshouse-night   # one book
npm run story-check -- stories                    # every book in the folder, as CI does
```

Errors make the command fail; warnings do not. Options: `--max-states <n>` (the limit of the
exploration, 1,000,000 by default), `--random-games <n>`, `--seed <n>`, `--strict` (fail when the
exploration is incomplete) and, with it, `--min-coverage <percent>` (unless that much of the book was
played). The checks work in three ways.

**Reading the files** reports documents that do not follow the format, broken references, sections
nothing links to or from which no link leads to an ending, choices that could all be locked at once,
missing, empty, unused or mismatched texts, keys written twice, unknown placeholders, variables
never asked for, impossible ranges, conditions asking for more of an item than can be carried,
pictures that are missing, too large or of another type, locale files not named with a language tag,
colours of a mood that leave a text hard to read, and stat thresholds whose target is a combat or
does not bring the stat back. Declarations nothing uses are warnings.

**Exploring the book** with the engine, every choice and every outcome of the dice, in a first game
and in the games that start with what earlier ones found, reports:

- sections that are linked but never entered;
- choices that are never open;
- places from which no ending can be reached (soft locks), two thresholds sending the reader back
  and forth included, with an example of how to get there.

What this guarantees, when the output says `all of them`: none of the three happens in any sequence
of actions and dice results, across any number of games. What it does not guarantee:

- it says what is possible, not what is likely: a way out that needs very lucky dice counts;
- it takes any dice result as able to follow any other, while a game draws them from its seed;
- it says nothing about balance, length, or whether the texts make sense in the order they are read,
  such as a placeholder shown before the reader has answered.

**Playing games**: the walkthroughs of a book (`walkthroughs.json`), games written down by the
author, are replayed and must arrive where they say. When the exploration stops at its limit the
output says `INCOMPLETE` and `NOT ALL CHECKED`, never that all is well: only the faults already
proven are reported, and games are also played at random. The share of sections, choices and endings
these games went through is printed; having played a part does not prove it has no fault.

To keep the states few, only what something ahead can still ask about is remembered: a keyword, an
item or a number that no reachable rule reads is forgotten. The [author guide](docs/authoring.md)
says how to write a book that stays small enough to be explored.

The checks are pure functions, exported as `@bivio/engine/check`; only the command reads files.
The one about choices that can all be locked takes every condition as free to vary by itself, so it
can report a situation that the story never produces: an unconditional choice settles it.

## Support the project

bivio is free, with no advertising and no tracking. The library has a discreet link to donate, and at
an ending the app may show a small invitation, once a day at most, that can be switched off for good.
Nothing is asked for while a book is being read, and nothing is requested from another site until the
link is opened. If you enjoy it, you can offer the author a coffee:

**[Donate with PayPal → paypal.me/MircoSolato](https://paypal.me/MircoSolato)**

## License

Copyright (C) 2026 Mirco Solato.

The **code** is free software released under the
**[GNU Affero General Public License v3.0](LICENSE)** or later: you can use, study, share and modify
it, but if you distribute it, or offer a modified version as an online service, you must publish your
source code under the same license and keep the copyright notices. It comes with no warranty.

The **books** — their stories, texts, designs and pictures — are not under that license: all rights
are reserved, wherever they are: in `stories/`, in the designs of the books, and where they are
quoted or summarised. See
[CONTENT-LICENSE.md](CONTENT-LICENSE.md).

The libraries and fonts shipped with the app keep their own licenses: see
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md), which `npm run notices` rewrites from what the
production build contains.
