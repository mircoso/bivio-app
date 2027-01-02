# Bivio

A web app (installable PWA) for playing multiple digital gamebooks.

The game engine, the story format, the book checker and a web reader that can be installed and used
offline are in place, with a short demo book. To write a book, read the
[author guide](docs/authoring.md). Readers can leave [reviews and messages](#opinions) about a book,
which appear once the author has approved them.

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
| `npm run e2e:worker`              | The same, behind the server         |
| `npm run build`                   | Production build of the web app     |
| `npm run story-check -- <folder>` | Check the books in a folder         |
| `npm run notices`                 | Rewrite the third-party notices     |
| `npm run deploy`                  | Build and publish the web app       |
| `npm run opinions:pending`        | List the opinions waiting           |
| `npm run ads:status`              | Say whether the adverts are on      |

`npm test` also runs the tests under `scripts/`, `stories/` and `drafts/`. It leaves out working copies under a
`worktrees` folder: their tests are not those of this one.

## Layout

| Path                   | Content                                                  |
| ---------------------- | -------------------------------------------------------- |
| `packages/engine`      | Game engine: pure TypeScript, no DOM and no UI framework |
| `apps/web`             | React and Vite web client                                |
| `apps/web/worker`      | The server of the opinions, a Cloudflare Worker          |
| `apps/web/migrations`  | The tables of its D1 database                            |
| `packages/story-check` | Command line wrapper of the book checker                 |
| `stories`              | One folder per book: `story.json`, `locales/`, `images/` |
| `drafts`               | Books only the administrator of the site sees            |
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
book. A book not yet for everyone goes under `drafts/`: it is offered while developing and testing, and
on the official site [only its administrator sees it](#books-that-wait-for-approval), until it is
published. The library is at `#/`, the page of a book (cover, description, languages, start or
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
explored) and can forget it; starting the book again asks whether to start from nothing, forgetting
it, or to keep it (in a picture book only grown-ups are asked). A game is another matter: a window
whose page is no longer the latest says so and offers to load the saved game, without replacing it.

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
the first time, and arrives by itself when the network is back. Nothing is requested from another
site, save by the anonymous [visit counter](#privacy) where it is switched on. The
[opinions](#opinions) of a book are read and written with a network only, and never kept on the
device.

At each start, and when it is brought back to the front after a minute or more, the app asks its server
how the list of the books has changed since it was built: one request. It never waits for the answer.
The last one is remembered, so with no network, or with the server away, the library is the one last
known.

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

## Opinions

Each book has a page of opinions (`#/book/<id>/opinions`), linked from the page of the book and from
its endings: reviews, from one to five stars with a short text, and a discussion with one level of
replies. There are no accounts and no e-mail addresses. The library and the page of a book show the
average of the stars.

**Only grown-ups write.** Before a form the app asks "Are you 18 or over?". A no is answered kindly,
with the way back to the book, and is not remembered; a yes is kept in memory until the page is closed
or loaded anew, never on the device. What is sent says so (`adult: true`), and the server takes nothing
without it (403 `adult`); the database does not keep it. It is the reader's own word, not a check.
Reading the opinions and the averages is open to everyone. An app not yet updated cannot send until it
is.

A book for young children (`audience.minAge` below 10, the age under which nothing is asked for money
either) is different: no ending leads to its opinions, their page is read-only and addressed to the
parents, and the server refuses what is sent for it. The build says which books those are, in a list
that only the server reads (`new-books/index.json`). For a book that is
[not published](#books-that-wait-for-approval) the server answers as for one that does not exist.

**Nothing appears until the author approves it.** A review marked as giving away the story stays
closed until the reader opens it. Texts are shown as text: no markup, and no link to click.

What is kept of a contribution, and nothing more: its text, the stars, the name chosen, the book, the
language of the interface, whether it gives the story away, the post it answers, whether it has been
approved, and when it was sent. **No network address, browser, e-mail or device identifier is
stored**, and the server keeps no log of requests. Cloudflare, which runs it, sees each request as any
host does.

Limits: a text of 1,000 characters and a name of 40; five submissions from one source in ten
minutes, refused ones included; 60 in an hour from everyone together, and no more than 500 waiting to
be read. Past the last two nobody can send until there is room, and the opinions are still read.

A source may also read 200 times in ten minutes. The averages of all books are read again at most
once a minute by each instance of the server, so what is taken down leaves them up to a minute later;
texts are never kept, and leave at once.

For now a name to show is written in Latin letters, accented ones too, with digits, spaces,
apostrophes, hyphens and full stops: anything else is refused, so that no name can be made to look
like another with the letters of another writing. A language written otherwise needs this rule
thought again. The text of a contribution has no such rule; what cannot be seen is only taken out
of it.

A name that is the author's or the site's, or that of a role ("author", "admin", "staff",
"redazione", "moderator" and the like), is refused too, however it is accented or spaced. More names
can be kept aside with the variable `RESERVED_NAMES` (separated by commas). Who approves is still the
defence: refuse what imitates someone, and what seems written by a child.

A source is an IPv4 address or an IPv6 /64, with ten submissions for the whole /56 around it. The
server keeps it in memory only, as a digest with a random salt. It counts for ten minutes, and is
dropped at the first submission after that, when the salt is changed too, or with the instance of
the server. It is best effort: it does not stop whoever sends from many networks, whom only the two
limits of everyone bound. A field that no reader sees catches the simplest robots.

### Moderating

There are two ways, which do the same things with the same rules: a private page of the site, and
commands for who has the repository at hand.

#### The page

It is at `/moderazione` (or `/moderation`, the same page), on a phone too. It asks for two things
together: **a key**, and **the code that an authenticator app shows** (Google Authenticator or any
other), so that neither a key that got out nor a phone alone lets anyone in. **It is there only once
both have been set**: until then it and its routes answer 404, as any address that is not there, and
the rest of the site works as always. Nothing links to it, search engines are asked to leave it out,
it is not kept on the device and it counts no visit.

To set them the first time, from `apps/web`, once the app has been published:

```sh
npx wrangler login                                        # once
npx wrangler d1 migrations apply bivio --remote           # the tables of the attempts and the codes
npx wrangler secret put MODERATION_KEY                    # asks for the key, without showing it
npm --prefix ../.. run moderation:enroll                  # sets up the codes, see below
npm run deploy                                            # last: from now on the page asks for both
```

- The key is chosen by the author, kept by Cloudflare as a secret of the Worker, and known to nobody
  else: it is never written in the repository, in `wrangler.jsonc`, or in a command. It has **at least
  16 characters**, or it is taken as not set. Let a password manager make a long random one, and keep
  it there: the page lets it fill the key in.
- It works at once, with no new publication, and the ones that follow keep it. `npm run deploy` says
  when it or the secret of the codes is missing, and publishes all the same.
- **To change it**, or to sign out every device at once, run `npx wrangler secret put MODERATION_KEY`
  again with another key: every open session ends. Never put back a key used before: the sessions
  opened with it less than twelve hours ago would hold again. **To switch the page off**,
  `npx wrangler secret delete MODERATION_KEY`.
- **The codes** are set up by `npm run moderation:enroll`, which makes a secret on this computer, shows
  it as a QR code to scan with the app, asks for the code the app shows, and only if it is right hands
  the secret to Cloudflare. With a wrong code nothing is set. The entry in the app is called "Bivio".
  **The QR code is the secret**: whoever sees it, or a picture or a recording of it, can make the same
  codes for ever. Run it yourself, in a terminal window of your own that is not shared or recorded, at
  least 80 columns by 30 rows, and clear or close the window after. The secret is written in no file,
  argument, environment or log.
- **With a new phone, or a lost one**, run `npm run moderation:enroll` again: the old codes stop
  working and every open session ends. Delete the old entry from the app. There are no spare codes: in
  the meantime there are [the commands](#the-commands), which use the login of Cloudflare. If the app
  copies its entries to an account (Google Authenticator can), whoever gets into that account has them
  too.
- A code works once, and for about a minute and a half; the clock of the phone may be half a minute
  off. If a right code is refused, wait for the next one.
- The key is taken over an encrypted connection only: the page asked with `http://` sends to
  `https://`, its routes answer 404, and a browser that has been there asks for `https://` by itself
  for a year. Turn on "Always Use HTTPS" too (Cloudflare's dashboard, the domain, SSL/TLS, Edge
  Certificates), which does the same for the whole site before the Worker is reached.
- If `/moderazione` shows the library, the browser still has an older version of the app: open the
  site, accept the new version with "Reload", and try again.

Signing in lasts twelve hours in that browser, in a cookie that no script can read, with a second one
beside it that only lets the [books that wait](#books-that-wait-for-approval) be read; "Sign out" takes
both away. At the address on `workers.dev` the page sends to the official one (`OFFICIAL_HOST` in
`wrangler.jsonc`), while the app stays as it is, for the games of who uses it there. A source that gives a wrong key or a wrong code five times in ten minutes is kept
out until they are over, the right ones included. Which of the two was wrong is never told. Fifty
failures from all sources together keep everyone out in the same way. Little is needed for that: ten
IPv4 addresses, or one common allotment of IPv6 (a /48), and fifty requests every ten minutes. It
keeps the author from signing in and does nothing else: sessions already open go on, and so do the
commands. The failures are counted in the database, so for every instance of the server alike, under
a digest of the address that only the secrets can make, and are deleted at the first attempt after
ten minutes.

**If "Too many attempts" appears and it was not you, change the key.** Whoever has the key can still
guess at the codes, slowly: at the most that the limit allows, about 2% of the times in a day. With
another key they start again from nothing.

| Button            | What it does                                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------------ |
| Approve           | Publishes it. A reply can be published only while the message it answers is                      |
| Refuse            | Erases the text and the name of what waits, after a question                                     |
| Mark as a spoiler | The text stays closed until a reader opens it; waiting or published, and it can be undone        |
| Take down         | Erases the text and the name of what is published, after a question; with a message, its replies |

What has been dealt with stays in its place, with what became of it and no buttons, so that the next
entry is never where a press was meant for the one before it. "Refresh" brings the lists as they are.

It lists the hundred oldest waiting and the hundred published last; for older ones, or to refuse
everything at once after a flood, there are the commands. What cannot be seen in a text is shown as its
code, such as `<U+200B>`, and a name with unusual characters or close to the author's is marked.

#### Books that wait for approval

The third list of the page is that of the books. A book whose folder is in `drafts/` waits: on the site
it is seen, and read, only by who has signed in to the moderation page, in the same browser. In the
library it is among the others, marked "Waiting"; its opinions are closed, reading it is not counted, and
no advert or invitation to donate comes with it. To anybody else its addresses answer as if it were not
there.

| Button   | A book in `drafts/`                                                        | A book in `stories/`                                                                      |
| -------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Publish  | Everyone sees it at once                                                   | Takes back a withdrawal                                                                   |
| Withdraw | Only the administrator sees it, at once; its files are no longer given out | It leaves the library, the opinions and the averages at once. **Its files do not**: below |

The way of a new book:

1. Its folder goes in `drafts/`, and the site is published (`npm run deploy`). The book is there, waiting.
2. Read it on the site, then **Publish** it from the moderation page. From then on the server gives it
   out, and each file of it is a request to the server, counted in the daily limit of the free plan.
3. Move its folder to `stories/` and publish the site again, when it suits: the book becomes files like
   the others, which cost no request. `npm run deploy` says which books are still to be moved.

Only a book that passes `story-check --strict --min-coverage 100` can be published: `npm run deploy`
runs it on every draft, and the page says of one that does not pass that it cannot be.

**When `npm run deploy` stops for a book.** Nothing is published if readers would lose a book that is for
everyone: a published draft that no longer passes its checks, a folder that can no longer be read as a
book, a book published from the page whose folder is gone. It says which one, and why. Correct it, or
withdraw it first from the page of the site as it is. A folder that repeats the id of another book, or
that was never on the site, is corrected or moved away: there is nothing of its own to withdraw. A folder of `drafts/` that cannot be read, of a book
never published or withdrawn, stops nothing: it is left out, of the moderation page too, and the command
says so with the reason. A file that is not valid JSON always stops the build.

**After the first Publish**, look at how a file of the book arrives. Open
`https://bivio.mircoso.com/new-books/shelf.json`, take the address in `file` under `new-books/`, and ask
for it:

```sh
curl -sI https://bivio.mircoso.com/new-books/<id>/<name>.json | grep -i cache-control
# cache-control: public, max-age=0, must-revalidate
```

With anything else a browser could go on showing a book that has been withdrawn: in Cloudflare's
dashboard, set the domain's Caching, Configuration, Browser Cache TTL to "Respect Existing Headers".
`npm run deploy` looks at the same on the site as it is, and warns.

**Withdrawing a book of `stories/`** takes it out of what the app shows, not off the server: whoever knows
the address of its files can still have them, until its folder is moved to `drafts/` and the site is
published again. Whoever is reading a withdrawn book can finish. A device that had kept it drops it the
next time it opens the app with a network; the saved games stay, and are found again if the book comes
back. A browser that read it while it was for everyone may still have its files in its own HTTP cache: the
app does not show them, but who knows how to look there can find them, until the browser drops them.

A book that waits is read with a network only, and no copy of it is kept on the device. **What stays there
is the administrator's own games in it**: the id of the book, the names of its sections and what was
typed as answers, not its texts. They are seen by whoever uses the same browser later, as "a game in a
book that is not available", and only by the address of that book. Signing out takes the books that wait
off every open window, and the cookie that reads them out of that browser. **The server keeps no list of
sessions**: a copy of the cookie made before signing out goes on reading the books that wait until its
twelve hours are over. Changing the key, or setting up the codes again, ends it at once.

The id of a book that has been published or withdrawn from the page is not to be given to another: the
server would treat it as the first.

#### The commands

They work on the database with the author's own Cloudflare login (`npx wrangler login`, once): on the
local test one unless `--remote` is given. The answer begins with the one it is about: `LIVE SITE`, or
`LOCAL TEST DATABASE`, which leaves the site as it was. The two dashes matter: without them npm keeps
`--remote`, `--off` and `--all` for itself, and the command stops with an error and does nothing.

```sh
npm run opinions:pending -- --remote            # what waits, with its ids (100 at a time)
npm run opinions:approve -- 12 15 --remote      # publish
npm run opinions:reject  -- 13 --remote         # refuse, erasing the text and the name
npm run opinions:reject  -- --all --remote      # refuse all that waits, after a flood
npm run opinions:remove  -- 12 --remote         # take down, erasing it; with a post, its replies
npm run opinions:spoiler -- 15 --remote         # mark as giving the story away
npm run opinions:spoiler -- 15 --off --remote   # take the mark back
```

What cannot be seen is listed as its code, such as `<U+200B>`. Above a name with anything but plain
ASCII in it a line starting with `!` gives the codes, and a name one letter away from the author's
(from those of `RESERVED_NAMES` too) is marked «simile a un nome riservato»: whether to approve it
is for who reads.

**Pausing.** To stop new contributions while the published ones are still read, set
`"SUBMISSIONS_PAUSED": "yes"` in [`wrangler.jsonc`](apps/web/wrangler.jsonc) and publish: the pages
then show no form and say that writing is not open. It lasts as long as the file says so, whoever
publishes next. In a hurry, `npm run deploy -- --var SUBMISSIONS_PAUSED:yes` from `apps/web` does the
same without a commit, but **only until the next publication**: write it in the file too.

With more than one Cloudflare account, set `CLOUDFLARE_ACCOUNT_ID` to the one of the app. What is
erased can still be brought back for 7 days from the history that Cloudflare keeps of the
database ([Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)).

### Asking for a removal

Anyone can ask for a contribution to be taken down by writing to <mircoso@mircoso.com>, or in public
by opening an issue in the [public repository](https://github.com/mircoso/bivio-app/issues), naming
the book, the name under it and the day. Issues are public: write nothing personal in them.

### Trying it on your machine

```sh
cd apps/web
npx vite build
npx wrangler d1 migrations apply bivio --local
npx wrangler dev --infer-origin-from-routes=false
```

`npm run dev` has no server, so it shows no opinions. To try the moderation page, add
`--var MODERATION_KEY:<a key made up for this> --var MODERATION_TOTP:<32 of the letters A-Z and the
figures 2-7, made up too>` to the last command, never the real ones, and write the second by hand in
the authenticator app. Without
`--infer-origin-from-routes=false` the Worker takes the request for one to the real site without
encryption, and the page sends there.

## Publishing

The app is static files, published on [Cloudflare Workers static
assets](https://developers.cloudflare.com/workers/static-assets/), with a small Worker for the
routes under `/api/` and the [moderation page](#the-page), and a
[D1](https://developers.cloudflare.com/d1/) database, all within the free plan. The settings are in [`apps/web/wrangler.jsonc`](apps/web/wrangler.jsonc). Requests for files
that are there are free and do not run the Worker. Those under `/api/` count towards the daily limits
of the plan, as do those under `/new-books/` (one at each start of the app, and the files of the
[books published since the last release](#books-that-wait-for-approval)) and requests for a file that is
not there. Past the limits the opinions stop answering, while the app and the books in `stories/` go on
being served.

`npm run build` makes the app without anything of `drafts/`, for any hosting. `npm run deploy` makes that
of the official site, with the drafts under `/new-books/`, where every request goes to the Worker
(`run_worker_first` in the settings): **a build made for it must not be put on a hosting without the
Worker**, which would give the drafts to anybody.

`npm run deploy` stops while `wrangler.jsonc` has no id of a database. The one written there is that
of the official site: a copy published elsewhere creates its own, and changes the address in
`routes` and `OFFICIAL_HOST`. It also puts its own words in the [privacy page](#privacy), which
speaks of the official site: `privacy.scope`, `privacy.who` and `privacy.host` in `apps/web/src/locales`, and
`CONTACT_EMAIL` in `apps/web/src/support/links.ts`.

### Putting the opinions online the first time

Writing starts paused (`"SUBMISSIONS_PAUSED": "yes"` in `wrangler.jsonc`) and is opened last.

1. The notice shown before writing has been read and agreed to (it makes <mircoso@mircoso.com>
   public). From `apps/web`: `npx wrangler login`, then `npx wrangler whoami` (is it the right
   account?), then `npx wrangler d1 create bivio --jurisdiction=eu --update-config=false`. The
   jurisdiction keeps the data in the European Union and **cannot be added or changed later**.
2. Write the id it prints in `wrangler.jsonc`, check that writing is paused there, commit on a branch,
   and wait for green checks in GitHub, the end-to-end tests against the Worker included.
3. From that commit: `npx wrangler d1 migrations apply bivio --remote`, then
   `npm run opinions:pending -- --remote` from the root must say `LIVE SITE` and `Nothing is waiting.`
   Without the migrations everything under `/api/` answers 500: the books work, the opinions do not.
4. Merge into `main` and wait for green checks.
5. Note the version online (`npx wrangler deployments list`), then `npm run deploy` from `main`. The
   opinions can be read (there are none yet) and nothing can be written. The counter of visits starts
   with this publication (to wait, leave `COUNTER_ENDPOINT` empty).
6. Check what is online, with `HOST` the address of the site:
   - the home page and a book open; `sw.js` is answered with `Cache-Control: no-cache`; an address
     that is not there gives 404 with its page; `/api/nothing` gives 404 in JSON;
   - the service:

     ```sh
     curl -i https://HOST/api/ratings          # {"ratings":{}}, Cache-Control: no-store
     curl -i -X POST https://HOST/api/books/glasshouse-night/opinions \
       -H "origin: https://example.org" -H "content-type: application/json" -d "{}"    # 403
     curl -i -X POST https://HOST/api/books/glasshouse-night/opinions \
       -H "origin: https://HOST" -H "content-type: application/json" -d "{}"           # 503, paused
     ```

   - in the settings of GoatCounter, the collection of individual pageviews is off; open the site
     from a browser that does not send Do Not Track or Global Privacy Control: `/bivio/` appears in
     the panel;
   - on a device that already has the app, with a game in progress: the new version arrives and the
     game is still there.

7. When the author says so, open writing: `"SUBMISSIONS_PAUSED": "no"`, commit, wait for green
   checks, `npm run deploy`. Then:
   - check the limit of one source:

     ```sh
     for i in 1 2 3 4 5 6; do
       curl -s -o /dev/null -w "%{http_code}\n" -X POST https://HOST/api/books/glasshouse-night/opinions \
         -H "origin: https://HOST" -H "content-type: application/json" \
         -H "cf-connecting-ip: 198.51.100.$i" -d "{}"
     done                                      # 400 five times, then 429
     ```

     It shows that Cloudflare puts its own `cf-connecting-ip` in place of the one sent. If all six
     are answered 400, the limit of one source does not hold: pause the opinions;

   - ten minutes later (that source has used its turns), do a first round of moderation: send a
     review from the site, see it in `pending`, approve it, see it on the site, remove it, see it
     gone; then send a message and reject it;
   - in the first days, read what is waiting every day.

If something is wrong, publish a new version that undoes it (see the rules below). The database does
not go back with the Worker. To stop writing at once, pause the opinions.

**What the limits do not stop.** Every request to `/api/` counts towards the daily limit of the free
plan before the Worker runs, refused ones included: whoever sends a hundred thousand in a day, or
fills the hourly bound of all, stops the opinions until it passes. The books go on being served. On a
domain of your own, one rate limiting rule of the free plan, counting by address, can stop such a
flood before the Worker; the address on `workers.dev` must then be switched off, or it goes round the
rule.

A release that adds a file to `migrations/` runs `npx wrangler d1 migrations apply bivio --remote`
before it is published. Until the table of the books is there (`0004_books.sql`) `npm run deploy` stops.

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
  is now at version 2. Going back to a version from before the books could be withdrawn shows again those
  that have been.
- **The service worker must not be cached**, nor the page and the manifest: `public/_headers` asks
  for them again at every visit. Without it, readers would hear of a new version late or never.
- **A missing file must be answered as missing.** A home page sent with status 200 in its place
  would be kept by the service worker as that file. Here `404.html`, made by the build, is sent with
  status 404.
- **`updating.html` must be published too**: the app waits there when the browser is slow to let a new
  version in (see `apps/web/src/pwa/updates.ts`). It may be served without its `.html`.

No file is given a long life, not even those under `assets/`, which have their content in their name:
on Cloudflare the headers of a path also go to its "not found" answers, and a browser would go on
believing that a file is missing. Everything else is revalidated at every request, as Cloudflare does
by default, and speed and offline reading come from what the service worker keeps on the device. It
fetches past the browser's cache when it first keeps a file, so another hosting that did remember
such an answer would not stop it.

## Search engines

The build writes what search engines read, as static files (`apps/web/build/seo.ts`): the title and
description of the home page, one page for each book of `stories/` and language (`/libro-<id>`,
`/libro-<id>-<language>`), `sitemap.xml` and `robots.txt`. Opened, the page of a book is the app at
that book. Books that wait, or published from the moderation page alone, have none.

The build also writes the [privacy page](#privacy) (`apps/web/build/privacy.ts`), in `sitemap.xml` too
and linked from what the other pages show without JavaScript.

The address of the site is `OFFICIAL_HOST` in `apps/web/wrangler.jsonc`: without it the pages name no
address and there is no sitemap. The addresses on `workers.dev` answer with `X-Robots-Tag: noindex`.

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
pictures and notices move nothing when they arrive. More builds go to temporary folders: a newer
version, for the update tests, and two libraries made only of the invented books of `e2e/books`, one
of a few and one of several pages, so that the tests of the library do not depend on how many real
books there are. On a developer's machine it uses the installed Microsoft Edge; where `CI` is
set it uses Playwright's Chromium (`npx playwright install --with-deps chromium`).

## Adverts

The app is published with none: `AD_SLOT` in `apps/web/src/support/ads.ts` is empty, and such a build
carries nothing of advertising, asks nothing of Google and has the same headers as ever. There are
two kinds: those of Google AdSense, which a number switches on, and those of the house.

**Who may see them.** Only readers of a book that says it is for adults (`audience.minAge` 18), and that
is not a picture book: adverts are only in the books meant for adults. The app does not check the age of
who reads. A book that declares no age is for everybody, so it has none. Nor has the library, the
opinions, the maps, the saves or the page about the app. **With no network** a screen has no place for an
advert; one already shown keeps the room, empty. **With Do Not Track or Global Privacy Control** in the
browser there are none of Google, which is not even contacted.

### Google AdSense

**Where:**

- on the page of a book, and at an ending under the invitation to donate: a band of 320 by 100 at the
  foot on a phone, a rectangle of 300 by 250 beside the text on a wide screen;
- in the middle of a long page that is read, between two paragraphs: a rectangle, only if the page has
  more than `ADS.page.minWords` words (250), a page of choices with no picture, and at most one page
  in `ADS.page.every` (4). At least a third of the words stand between it and the choices.

Each has its size from the start, so nothing moves when an advert arrives. Automatic adverts are not
used. Google's script is asked for when the page of such a book, or its ending, is drawn: never by a
page that is read, so that its message of consent does not come up over one. If it is refused, blocked
or does not answer, the places go and the text takes back their room. What is found to be empty in the
middle of a page keeps its room while it is on the screen.

**Only in that book.** A script that has run cannot be taken out of a page, so leaving a book that
brought it, for the library or for another book, loads the page anew once the game is written. The
others are never read in the same page as it. It is still the same visit: it is not counted again, and
what was chosen stays even where the browser keeps nothing. With no network, and the app not yet kept on
the device, a screen says so and waits for it to come back.

**Nobody is to follow one by mistake.** Each is at least 150 pixels from anything that is pressed, does
not move when the invitation above it is closed, and cannot be followed in its first second.

**To switch them on**, in this order:

1. In AdSense, have the site approved (the domain, not the subdomain), with `ads.txt` at the root of
   the domain. The app publishes no `ads.txt`: on a subdomain nobody reads it.
2. In _Privacy & messaging_, publish the message for the European regulations for the site. It comes
   with the same script, and must be there before the first advert.
3. Leave automatic adverts off for the address of the app, and the option to optimise existing adverts.
4. Apply the migrations of the database (`npx wrangler d1 migrations apply bivio --remote`, from
   `apps/web`): `npm run ads:status -- --remote` must say `LIVE SITE`, and that the adverts are on.
5. Make one _display_ unit and write its number in `AD_SLOT`, digits alone. Build and publish.

That number does the rest: the pages of the app get a `Content-Security-Policy`
([`build/ads.ts`](apps/web/build/ads.ts)) and the page about the app says what Google collects, with a
button that opens the message of consent again. Without adverts the app declares no policy, so there is
none to relax: this one lets in what an advert needs, which for AdSense is any address over `https`,
and refuses the rest. The page carries a mark of the policy, so a change of it alone reaches, as a new
version, whoever has the app already. Taking the number out switches everything off again, as soon as
each reader has the new version.

**To switch them off at once**, for everybody and with nothing to publish, there is a switch in the D1
database, which an app built with a number asks for (`GET /api/adverts`) before it asks anything of
Google:

```sh
npm run ads:status -- --remote   # whether they are on
npm run ads:off    -- --remote   # off, in about a minute
npm run ads:on     -- --remote   # on again
```

They use the author's own Cloudflare login, and say which database they have worked on, as
[those of the opinions](#the-commands) do: only `LIVE SITE` is the site. No address of the server changes it. The migration that makes the
table leaves it on. The app asks only where there would be an advert, sends nothing of the reader, and
asks again every 45 seconds while one may be seen. Without a plain yes within five seconds there are no
adverts and no script of Google: so it is with no table yet, or past the daily limits of the plan. An
advert on the screen goes at the next answer; one in the middle of a page leaves its room, so that the
text stays where it is. No answer is kept by the browser or the service worker.

They are shown only at the addresses in `ADS.adsense.hosts`: a copy published elsewhere has none,
unless it puts its own there, with a publisher of its own in `AD_CLIENT`.

### Adverts of the house

The other provider is `house`: the app's own adverts, with no other party, no cookie and nothing asked
of another site until a link is followed. **To switch them on**, set `ADS.provider` to `house` and
build. One is shown at an ending, under the invitation to donate, taking turns from one visit to the
next with nothing kept of the reader, among:

- the other books of the library, with their own titles and covers, while `ADS.books` is true:
  never the one just finished;
- the entries of `ADS.house`, each with a title and a text (keys of `ads.<language>.json`, beside
  the configuration, one file for each language of the interface), an optional picture that comes
  with the app, and an `href`: the donation address (in the library
  only, and never for who has asked not to be invited again) or a sponsor's address over `https`,
  which opens apart, with `rel="noopener noreferrer sponsored"`.

The place they have in the library is switched off (`ADS.slots.library`); switched on, it shows one
only while every book listed is for adults.

`advertHooks` in the configuration does nothing: the [counter of visits](#privacy) is told nothing of
the adverts, so following the donation advert is not counted as a use of the link to donate.

Two guards keep them from being switched on by mistake. `npm test` fails while the committed
provider is `house` (`apps/web/test/committed.test.ts`): deciding to switch on means changing the
value expected there too. And `npm run deploy` refuses to publish them unless `BIVIO_PUBLISH_ADS=yes`
is in the environment.

### Trying them

In the development server, and in builds made with `--mode e2e`, `?ads=house`, `?ads=adsense` or
`?ads=none` in the address choose the adverts; a normal build ignores it. There Google is asked for
adverts of trial. The development server has no switch to answer, so those of Google do not come there:
build with `--mode e2e` and [run the Worker](#trying-it-on-your-machine). To check that everything
passes with them switched on as well, run it through
`node apps/web/build/house-state.ts "<command>"`, for example `"npm test"` or `"npm run e2e"`, with
`adsense` after the command for those of Google. It writes nothing: it sets `BIVIO_ADS`, which the
builds for development and tests read and a published build ignores. The end-to-end tests make up what
Google would answer, and their browser cannot reach it.

## Checking a book

```sh
npm run story-check -- stories/glasshouse-night   # one book
npm run story-check -- stories                    # every book in the folder, as CI does
```

Errors make the command fail; warnings do not. Options: `--max-states <n>` (the limit of the
exploration, 1,000,000 by default and 8,000,000 at most), `--random-games <n>`, `--seed <n>`, `--strict` (fail when the
exploration is incomplete) and, with it, `--min-coverage <percent>` (unless that much of the book was
played); `--stats` says what each stat can be worth on every page. The checks work in three ways.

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
  and forth included, with an example of how to get there;
- texts shown only under a condition, and texts of locked choices, that no game shows (a warning).

What this guarantees, when the output says `all of them`: none of these happens in any sequence
of actions and dice results, across any number of games. The texts are the one exception: proving
that one is never shown takes a second exploration, and when that one stops at its limit the output
says `all of them` and also of how many texts it is not known. What it does not guarantee:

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
item or a number that no reachable rule reads is forgotten. Numbers with no threshold are followed by
themselves, as the set of the values they can have in each state, and make no more of them. The [author guide](docs/authoring.md)
says how to write a book that stays small enough to be explored.

The checks are pure functions, exported as `@bivio/engine/check`; only the command reads files.
Two of those made by reading, choices that can all be locked and sections no ending can be reached
from, fear more than what can happen: when the exploration is complete it decides. Of a book not
explored whole they may report a situation the story never produces; for the first, an unconditional
choice settles it.

## Privacy

What follows is said to readers at `/privacy` (Italian) and `/privacy-en`: static pages, read with no
JavaScript and kept with the app for reading offline, linked from the About page. The build makes
them from the texts of the app (`src/locales`, and `src/support/ads.<language>.json` once the adverts
of Google are on), so change what they say there. The part about adverts is there only in a build
that has them, the part about opinions only where they can be written.

Saved games, what you found, the name a book asks for and your preferences stay in your browser:
they are never sent anywhere. The app sets no cookies: only the [moderation page](#the-page), which is
the author's, sets two, one of which only lets them read the
[books that wait](#books-that-wait-for-approval). What you send to the [opinions](#opinions) of
a book, and only that, is kept on the server as said there.

The official site counts anonymous usage with [GoatCounter](https://www.goatcounter.com), an open
source, privacy-friendly counter: how many times the app is opened (web page or installed app) or
installed, which books are opened (their id) and read to an ending (the id of the book, not which
ending), and how many times the donation link is used. Never texts, names, choices or saved games.

Each count is the request of a picture that carries what was counted, the title of that count, a
random token against caching and, for the visit only, the origin of the site you came from. Nothing
about the screen is sent. As with any request, the counter's server receives your network address,
the `User-Agent` of your browser and its languages. GoatCounter
[says](https://www.goatcounter.com/help/privacy) that it does not store the address, the full
`User-Agent` or any identifier; that it keeps the address and the `User-Agent` in memory for at most
8 hours to tell repeated visits apart; and that what it stores are totals: by browser and system, by
language, by country or region, and by site of origin.

Nothing is counted:

- on any copy not served from the official site, in development and in automated tests;
- while the browser sends Do Not Track or Global Privacy Control;
- once you check **Do not count my visits** in the About page (kept on your device; where the browser
  does not let it be kept, the page says so, and it lasts until the page is closed or reloaded);
- with no network: what is not sent is lost, never queued.

If the adverts of Google are switched on, which they are not as published, Google and its partners may
use cookies and collect data from who opens a book for adults, with consent asked first where the
law requires it: the page about the app then says so (see [Adverts](#adverts)).

The code of the counter is in [`apps/web/src/counter`](apps/web/src/counter), and is loaded only when there is
something to count.

**Where it counts.** The address of the counter is the constant `COUNTER_ENDPOINT` in
[`settings.ts`](apps/web/src/counter/settings.ts), `https://bivio.goatcounter.com/count`; while it
is empty the counter is off and no request is ever made. It counts only when the app is served from a
host listed in `OFFICIAL_HOSTS`, next to it. A copy published elsewhere sends nothing as it is; to
count its own visits it sets an address and hosts of its own there. The browser used by the
end-to-end tests cannot reach GoatCounter.

## Support the project

Bivio is free, and its books for children and teens carry no adverts (see [Adverts](#adverts)). The library has a discreet link to donate, and at
an ending the app may show a small invitation, once a day at most, that can be switched off for good.
Nothing is asked for while a book is being read, and nothing is requested from the payment site until
the link is opened. If you enjoy it, you can offer the author a coffee:

**[Donate on Ko-fi → ko-fi.com/mircoso](https://ko-fi.com/mircoso)**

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
