# Writing a book

A book is data. Nothing in the code names a book or a language: adding one means adding files.

```
stories/<folder>/
  story.json            the structure: sections, choices, rules
  locales/<tag>.json    the texts of one language, one file each
  images/               optional pictures
  walkthroughs.json     optional: games you write down, which the checker replays
```

After adding or changing files, check them and try them:

```sh
npm run story-check -- stories/<folder>
npm run dev --workspace @bivio/web          # restart it after adding a folder or a file
```

## A complete small book

Three files make a book that can be read to two endings.

`stories/the-lighthouse/story.json`:

```json
{
  "formatVersion": 1,
  "id": "the-lighthouse",
  "baseLanguage": "en",
  "titleKey": "story.title",
  "descriptionKey": "story.description",
  "start": "shore",
  "stats": { "nerve": { "nameKey": "stat.nerve", "initial": 8 } },
  "items": { "key": { "nameKey": "item.key" } },
  "moods": ["night"],
  "themes": {
    "night": {
      "light": {
        "paper": "#e9ecf2",
        "leaf": "#f7f8fc",
        "ink": "#161c2b",
        "soft": "#454e66",
        "way": "#284a86",
        "mark": "#6e4510",
        "rule": "#b6bdcd"
      },
      "dark": {
        "paper": "#10141f",
        "leaf": "#191f2d",
        "ink": "#e3e8f4",
        "soft": "#a6afc6",
        "way": "#a6c0f7",
        "mark": "#e2b87a",
        "rule": "#374057"
      }
    }
  },
  "endings": {
    "lit": { "titleKey": "ending.lit" },
    "dark": { "titleKey": "ending.dark" }
  },
  "sections": {
    "shore": {
      "type": "choices",
      "titleKey": "place.shore",
      "textKey": "shore.text",
      "mood": "night",
      "choices": [
        {
          "id": "mat",
          "textKey": "shore.mat",
          "to": "shore",
          "when": { "type": "not", "condition": { "type": "item", "item": "key" } },
          "ifLocked": "hide",
          "effects": [{ "type": "addItem", "item": "key" }]
        },
        {
          "id": "door",
          "textKey": "shore.door",
          "to": "stairs",
          "when": { "type": "item", "item": "key" },
          "lockedTextKey": "shore.door.locked"
        },
        { "id": "leave", "textKey": "shore.leave", "to": "home" }
      ]
    },
    "stairs": {
      "type": "check",
      "titleKey": "place.stairs",
      "textKey": "stairs.text",
      "mood": "night",
      "check": { "rule": "roll-under", "dice": { "count": 2, "sides": 6 }, "stat": "nerve" },
      "success": { "to": "lamp" },
      "failure": { "to": "shore" }
    },
    "lamp": { "type": "ending", "textKey": "lamp.text", "ending": "lit" },
    "home": { "type": "ending", "textKey": "home.text", "ending": "dark" }
  }
}
```

`stories/the-lighthouse/locales/en.json`:

```json
{
  "story.title": "The Lighthouse",
  "story.description": "The lamp is out and a boat is due.",
  "stat.nerve": "Nerve",
  "item.key": "Iron key",
  "ending.lit": "The lamp burns",
  "ending.dark": "A dark night",
  "place.shore": "The shore",
  "place.stairs": "The stairs",
  "shore.text": "The door of the lighthouse is shut. There is a mat in front of it.",
  "shore.mat": "Lift the mat",
  "shore.door": "Open the door",
  "shore.door.locked": "It is locked.",
  "shore.leave": "Go home",
  "stairs.text": "The stairs are steep and the wind shakes the tower.",
  "lamp.text": "You reach the lamp and light it. Far off, a horn answers.",
  "home.text": "You walk home with your back to the sea."
}
```

`stories/the-lighthouse/walkthroughs.json`:

```json
{
  "walkthroughs": [
    {
      "name": "the lamp is lit",
      "actions": ["mat", "door", "roll:success"],
      "reach": { "ending": "lit" }
    },
    { "name": "turning back", "actions": ["leave"], "reach": { "ending": "dark" } }
  ]
}
```

## The story format

The format is defined by [the schema](../packages/engine/src/schema.ts), which refuses unknown
fields, so a typo is reported rather than ignored. Names (of sections, choices, items and the rest)
are lower case letters, digits, `-` and `_`. Texts are never written in `story.json`: it refers to
them by key, and every language gives the text of each key.

| Field                        | What it is                                                               |
| ---------------------------- | ------------------------------------------------------------------------ |
| `formatVersion`              | `1`                                                                      |
| `id`                         | The identity of the book. Saved games are kept under it: never change it |
| `baseLanguage`               | The language shown where another has no file                             |
| `titleKey`, `descriptionKey` | Title, and a few lines for the library                                   |
| `cover`                      | A picture for the library and the page of the book                       |
| `genres`, `audience`         | What the library shows and filters by (see below)                        |
| `readingMinutes`             | How long one reading lasts, shown to whoever chooses                     |
| `layout`, `letters`          | How the book asks to be shown to a beginning reader (see below)          |
| `start`                      | The first section                                                        |
| `stats`                      | Numbers the rules read and change (see below)                            |
| `items`                      | What can be carried: `nameKey`, and `max` for the most                   |
| `keywords`, `keywordNames`   | Flags; only those with a text in `keywordNames` are shown to the reader  |
| `variables`                  | Text the reader types, such as a name: `maxLength`                       |
| `calendar`                   | `slots` of a day and `triggers`; time moves only with `advanceTime`      |
| `combat`                     | The rules of every fight: the stats used, the dice, the damage           |
| `moods`, `themes`            | Atmospheres, and their colours                                           |
| `groups`                     | Headings for the choices of a page (see below)                           |
| `endings`, `secrets`         | What a game can reach and discover, each with a `titleKey`               |
| `revealsEndingCount`         | `true` to tell the reader how many endings they have still to find       |
| `sections`                   | The pages                                                                |

### Who the book is for

All of these are optional: a book without them is shown as books always were.

`who-it-is-for.json`, fields added to `story.json`:

```json
{
  "genres": ["adventure", "everyday-life"],
  "audience": { "minAge": 6 },
  "readingMinutes": 30,
  "layout": "picture",
  "letters": "capitals"
}
```

- `genres`: one or more of `fantasy`, `fairy-tale`, `adventure`, `mystery`, `magic-school`,
  `everyday-life`, `science-fiction`, `historical`, `humour`. The library offers those of its books
  as a filter. A new genre is one entry in
  [`genres.ts`](../packages/engine/src/genres.ts) and its name, under `genre.<id>`, in every file of
  `apps/web/src/locales`.
- `audience.minAge`, from 3 to 18: shown as "Ages 6+". The library filters by bands of readers (3
  to 5, 6 to 8, 9 to 11, 12 and 13, 14 and up), offering those that hold a book; a book is in the
  band its age falls in. Advice to whoever chooses, never a lock. A book for readers under 10 is
  never followed by the invitation to donate.
- `readingMinutes`, from 1 to 6000: one reading from the start to an ending, shown as "About 30
  minutes", or in hours from 90 minutes on. `story-check` estimates it from the walkthroughs (see
  below).
- `layout: "picture"`: for a reader who has just learnt to read. A large picture on top of each
  page, short lines in large type, large ways well apart, and only the panels the book uses: the
  character sheet only if the book shows abilities, things or notes, the map only if it draws its
  own. **Every section needs an `image`** (error). A page with more than 280 characters of text (the
  fixed text plus the longest of the conditional parts) is a warning.
- `letters: "capitals"`, with or without the picture layout: the words of the book (title, pages,
  ways, reasons, names on the map and on the sheet, its title in the library) are shown in block
  capitals, as is what is pressed to go on. Write the texts as usual: only the presentation changes,
  so screen readers and copying keep the real spelling, and each language keeps its own rules. The
  tools, the dialogs and the rest of the app stay as they are. Warnings: a word of more than 14
  letters; a way (or the reason it is closed) of more than 40 characters; a line of any other text
  of more than 160.

An app installed before these fields existed keeps reading the book: the published file keeps them
apart from the story.

### Sections

Every section has a `type`, and either `textKey` or `body`: a list of `{ "textKey", "when" }`
paragraphs, each shown while its condition holds. It may also have `titleKey` (the name of the
place on the map; without one the map shows a number), `mood`, `image` and `onEnter` (effects
applied on arriving).

| `type`    | What the reader does   | Fields                                                       |
| --------- | ---------------------- | ------------------------------------------------------------ |
| `choices` | Picks a way            | `choices`: `id`, `textKey`, `to`, `when`, `effects`, `group` |
| `check`   | Rolls the dice         | `check`, `success`, `failure`                                |
| `combat`  | Fights round by round  | `enemy`, `victory`, `defeat`, optionally `flee`              |
| `input`   | Types an answer        | `variable`, `next`                                           |
| `ending`  | Nothing: the game ends | `ending`                                                     |

`success`, `failure`, `victory`, `defeat`, `flee` and `next` are `{ "to": "section", "effects": [] }`.

A choice whose `when` does not hold is shown locked, with its `lockedTextKey` if it has one, unless
it says `"ifLocked": "hide"`. Make sure every section keeps at least one choice open: `story-check`
reports a place where all can be locked.

A check is either `{ "rule": "roll-under", "dice", "stat", "modifier" }` (success when dice plus
modifier do not exceed the stat) or `{ "rule": "roll-over", "dice", "difficulty", "stat" }`
(success when dice plus the optional stat reach the difficulty).

### Conditions and effects

Conditions: `all` / `any` (`of`: a list), `not` (`condition`), `stat` (`stat`, `atLeast`,
`atMost`), `item` (`item`, `atLeast`), `keyword`, `visited` (a section of this game), `firstVisit`,
`day`, `timeSlot`, and across games `firstVisitEver`, `endingReached`, `lastEnding`,
`endingsReached` (`atLeast`) and `secretDiscovered`.

Effects: `changeStat` (`by`), `setStat` (`value`), `addItem` / `removeItem` (`quantity`),
`addKeyword` / `removeKeyword`, `discoverSecret`, `advanceTime` (`slots`).

Any effect may have a `when`, and is then applied only if it holds:

```json
{ "type": "changeStat", "stat": "nerve", "by": -1, "when": { "type": "item", "item": "key" } }
```

The `when` of a whole list of effects (of a choice, of an outcome, of `onEnter`) are all looked at
**before the first of them is applied**: what one effect changes is not seen by the conditions of the
others in the same list. So two effects with opposite conditions never both apply. The list of
`onEnter` comes later and does see what the way taken has changed.

In a text, `{name}` is replaced by what the reader answered for the variable `name`.

### The first visit of a place

`firstVisit` holds while the reader is in a section they had never visited before entering it, in
this game; `firstVisitEver` if no earlier game had visited it either. Both are about the section
that has the condition: its text, its choices, the effects of its ways and of its `onEnter`. A way
that leads back to the same section is a new entry, no longer the first. Use `not` for "when coming
back". (`visited` is different: a section counts as visited as soon as it is entered.)

Two consequences to write around. A choice that leads back to the same section, even one that costs
nothing, ends the first visit, so the "coming back" text must also read well when the reader has not
moved: if it cannot, add a keyword on the ways that leave instead. And if a threshold fires on the
page during the first visit, the choices that ask for `firstVisit` are never offered: the reader is
taken away, and coming back is no longer the first time.

### Entering a section

On arriving, in this order: the effects of the way taken; the section counts as visited; its
`onEnter`; the thresholds (of the stats, then of the calendar); then an ending ends the game or a
fight begins. A threshold shows the page it was crossed on first, and its target is entered when the
reader goes on. Loading a saved game applies nothing again.

### Groups of choices

A book can put the choices of a page under headings. Declare them once, in the order they are to be
shown, and name one in a choice with `group`:

```json
"groups": [
  { "id": "here", "titleKey": "group.here" },
  { "id": "go", "titleKey": "group.go" }
]
```

Choices in no group come first, then each group under its heading. A group with nothing to show on a
page (all its choices hidden) is left out there.

### Stats and thresholds

A stat has `nameKey`, `initial`, `min` (0), optionally `max`, `hidden` and `triggers`. A trigger
sends the reader to a section while the stat is in a range:

```json
"health": {
  "nameKey": "stat.health",
  "initial": 10,
  "max": 10,
  "triggers": [{ "atMost": 0, "to": "collapse" }]
}
```

Its pitfalls:

- **A threshold is not a one-off event.** It applies every time a section is entered while the stat
  is in the range. To make something happen once, use a keyword and a choice that asks for its
  absence.
- **The target must end the story or bring the stat back**, on entry or with the first action from
  it; otherwise the reader is sent back for ever. `story-check` reports it.
  An effect with a `when` is not relied upon for this, since it may not happen: restore with one
  that has none.
- **A target must not be a combat.**
- Thresholds are looked at in the order the stats are declared; give the ranges of one stat no
  overlap.

The full rules are on `trigger` in the schema.

### Fights and time

A book with a `combat` section gives the rules of its fights once, in `combat`; a book where time
passes gives the parts of a day, in `calendar`. These are the parts to add to the small book above,
with a choice leading to `guard` and the new texts.

`fight-and-calendar.json`:

```json
{
  "stats": {
    "strength": { "nameKey": "stat.strength", "initial": 6 },
    "health": { "nameKey": "stat.health", "initial": 10, "max": 10 }
  },
  "combat": {
    "attackStat": "strength",
    "healthStat": "health",
    "dice": { "count": 2, "sides": 6 },
    "damageToEnemy": 2,
    "damageToPlayer": 2
  },
  "calendar": {
    "slots": [
      { "id": "day", "nameKey": "time.day" },
      { "id": "night", "nameKey": "time.night" }
    ]
  },
  "sections": {
    "guard": {
      "type": "combat",
      "textKey": "guard.text",
      "enemy": { "nameKey": "enemy.guard", "attack": 5, "health": 4 },
      "victory": { "to": "lamp", "effects": [{ "type": "advanceTime" }] },
      "defeat": { "to": "home" },
      "flee": { "to": "shore" }
    }
  }
}
```

| Field                               | What it is                                                               |
| ----------------------------------- | ------------------------------------------------------------------------ |
| `combat.attackStat`                 | The stat added to the reader's roll                                      |
| `combat.healthStat`                 | The stat damage takes from; at its `min` the fight is lost               |
| `combat.dice`                       | What each side rolls at every round: `count`, `sides`                    |
| `combat.damageToEnemy`              | Health the enemy loses when the reader's total is higher                 |
| `combat.damageToPlayer`             | Health the reader loses when the enemy's total is higher                 |
| `enemy.nameKey`, `attack`, `health` | The enemy of one combat section: name, what it adds, what it starts with |
| `calendar.slots`                    | The parts of a day in order, each with `id` and `nameKey`                |

Days start at 1. `advanceTime` moves on by one slot, or by `slots`; past the last one a new day
begins. The conditions `day` (`atLeast`, `atMost`) and `timeSlot` (`slot`) read the time.

### Thresholds on the calendar

`calendar.triggers` sends the reader to a section once a day and a slot have come (the first slot of
the day if it names none):

```json
{ "id": "dusk", "atLeast": { "day": 1, "slot": "night" }, "to": "dusk" }
```

- It holds from then on, so an advance that skips several slots still finds it.
- **It is served once in a game**: time cannot be put back. It is spent when the reader is in its
  target while it holds, whether it sent them there or not, so it never sends anyone to where they
  already are, and it cannot loop.
- Thresholds of stats are served first, then those of the calendar, in the order written; one
  redirect at a time. Like those of stats, it takes the reader from an ending they chose, and an
  ending it leads to is final. Its target must not be a combat.
- `story-check` reports a threshold whose moment no game can reach.
- The `id` is kept in saved games: do not rename it.

A threshold is not an alarm clock that rings at the exact moment, so write around it:

- **An advance that skips the moment brings the page late.** A page that says night has fallen can be
  read the next morning. Let it read the hour with `when` (`timeSlot`, `day`) and word each case; for
  something that happens every evening, give each day its own threshold, which may share a target.
- **A deadline holds the reader only if nothing leads back.** Give it a section of its own, used by
  nothing else: an ending, or a page whose ways do not return to the life before. A target with ways
  back lets the reader carry on, and a target they can also walk into spends the threshold early.
- A deadline wins over an ending the reader chooses at the same moment. Several thresholds that hold
  together are served in the order written, not in the order of their times: write them in time
  order.
- After a threshold the reader is not taken back to where they were: the target says where they go.

### The new parts together

Put these in the small book above (they replace `shore` and add `dusk`), with the new texts:

`places-and-groups.json`:

```json
{
  "groups": [
    { "id": "here", "titleKey": "group.here" },
    { "id": "go", "titleKey": "group.go" }
  ],
  "calendar": {
    "slots": [
      { "id": "day", "nameKey": "time.day" },
      { "id": "night", "nameKey": "time.night" }
    ],
    "triggers": [{ "id": "dusk", "atLeast": { "day": 1, "slot": "night" }, "to": "dusk" }]
  },
  "sections": {
    "shore": {
      "type": "choices",
      "titleKey": "place.shore",
      "body": [
        { "textKey": "shore.text" },
        { "textKey": "shore.first", "when": { "type": "firstVisit" } }
      ],
      "mood": "night",
      "onEnter": [
        {
          "type": "changeStat",
          "stat": "nerve",
          "by": 1,
          "when": { "type": "firstVisitEver" }
        }
      ],
      "choices": [
        {
          "id": "mat",
          "textKey": "shore.mat",
          "to": "shore",
          "group": "here",
          "when": { "type": "firstVisit" },
          "ifLocked": "hide",
          "effects": [{ "type": "addItem", "item": "key" }]
        },
        {
          "id": "wait",
          "textKey": "shore.wait",
          "to": "shore",
          "group": "here",
          "effects": [{ "type": "advanceTime" }]
        },
        {
          "id": "door",
          "textKey": "shore.door",
          "to": "stairs",
          "group": "go",
          "when": { "type": "item", "item": "key" },
          "lockedTextKey": "shore.door.locked"
        },
        { "id": "leave", "textKey": "shore.leave", "to": "home", "group": "go" }
      ]
    },
    "dusk": {
      "type": "choices",
      "textKey": "dusk.text",
      "choices": [{ "id": "home", "textKey": "shore.leave", "to": "home" }]
    }
  }
}
```

## A second game

What a game finds is kept for the next ones: `endingReached`, `lastEnding` and `endingsReached`
open ways once an ending has been reached. To open something **from the second game on, use
endings, not secrets**: a secret is known from the moment it is discovered, so a condition on it
opens already in the same game.

## Languages

A language of a book is one file, named with a valid BCP 47 language tag: `it.json`, `pt-BR.json`,
`zh-Hant.json`. A file named otherwise (`italian.json`, `pt_BR.json`) is left out and reported.
Every file must have the same keys: copy the base one and translate its values.

The interface of the app (buttons, notices) has its own files, in `apps/web/src/locales`: add one,
named the same way, to offer the interface in that language. Without it, a book can still be read
in the language, with the interface in the language the reader had chosen or in English.

## Pictures

```json
"cover": { "src": "images/cover.svg", "altKey": "cover.alt" }
```

`svg`, `png`, `jpg`, `jpeg` or `webp`, extension in lower case, at most 200 KiB (204,800 bytes),
not empty. Names are matched with their case. Covers are shown 2:3, scenes 16:9. `altKey` is a text
like any other, needed in every language: it is what a reader who cannot see the picture is told.
An SVG cannot load anything from outside itself.

Drawings in SVG stay light and sharp; paintings, photographs or anything with texture go in WebP
(smaller) or PNG. The limit holds for every type, since every picture of a book is kept on the
device: a book of 40 pictures can weigh 8 MiB. `story-check` prints how much the pictures of a book
weigh in all, and warns above 6 MiB. The reader keeps the room of each picture before it arrives (2:3 for a cover, 16:9 for
a scene), whatever its own measures, so nothing moves; draw them in those shapes and at twice the
width they are shown (about 1280 by 720 for a scene).

## A geographic map

A book may draw its own map: a picture, the places on it and the ways between them. The reader
opens it from the page being read, in place of the drawing of the pages gone through. Added to the
small book above, with a picture `images/coast.svg`:

`map.json`:

```json
{
  "map": {
    "image": { "src": "images/coast.svg", "altKey": "map.alt", "width": 800, "height": 600 },
    "points": [
      { "id": "shore", "nameKey": "point.shore", "x": 200, "y": 420, "sections": ["shore"] },
      { "id": "lamp", "nameKey": "point.lamp", "x": 420, "y": 140, "sections": ["lamp"] },
      { "id": "home", "nameKey": "point.home", "x": 700, "y": 460, "sections": ["home"] }
    ],
    "ways": [
      { "between": ["shore", "lamp"] },
      { "between": ["shore", "home"], "closed": { "seenIn": ["stairs"] } }
    ]
  }
}
```

| Field    | What it is                                                                                                                                                                                                                                   |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `image`  | A picture of the book (types and limits as above), with its text for those who cannot see it; `width` and `height` are the measures the places are given in, in the proportions of the picture (an SVG's `viewBox`, a raster picture's size) |
| `points` | `id`, `nameKey` (a short name), `x` and `y` from the top left corner, and the `sections` that are that place                                                                                                                                 |
| `ways`   | `between` two places; `closed` says on which pages the reader learns it is shut (`seenIn`) and, with `while`, for how long                                                                                                                   |

**The picture is shown whole the first time the map is opened.** It must give nothing away: no names,
no marks for hidden places, nothing the reader has not been told. `story-check` cannot tell what is
in it.

What the reader sees is only what they have found:

- the places reached, in this game or an earlier one, and where they are now; between two places,
  where they set out from;
- the ways taken between them. A way is taken when the reader goes from a page of one place to a page
  of another, directly or through pages that belong to no place (a road, say);
- a closed way, only between two places they have reached, only after reading one of the `seenIn`
  pages **in this game**, and only while `while` holds. It cannot ask about first visits.

Nothing is said of the others: not their names, not their positions, not how many there are.

A page with no place that several roads share may make it impossible to tell which was taken: the
map then draws none. Where one can turn back from such a page at both ends, going there and back
from each looks the same as going through, and the map may draw a way never walked. `story-check`
warns of both: give each road pages of its own. A move made by a threshold (of a stat or of the
calendar) is not a way taken.

`story-check` refuses places outside the picture, a section in two places, a way from a place to
itself or written twice, references to places or sections that do not exist, and a missing picture or
name in any language. A book without `map` keeps the drawing of its pages.

## How a book reaches the reader

The library carries only the title, the description and the cover of each book. The rest of a book,
with every picture it declares, is brought when it is first opened and then kept on the device: it
reads with no network from then on. So:

- what a book weighs is paid at its first opening: keep pictures small;
- the cover comes with the app for every book: keep it smaller still;
- a changed book is a new file. A reader who cannot fetch it yet keeps reading the version they have,
  whole: texts and pictures of two versions are never mixed.

## Moods and themes

`moods` lists the atmospheres of the book; a section names one with `mood`. A theme gives a mood its
colours, for both the light and the dark scheme of the reader's device:

`paper` (the page), `leaf` (panels), `ink` (text), `soft` (secondary text), `way` (choices, buttons,
links), `mark` (dice and changes), `rule` (separators), each written `#rrggbb`. `type` may be
`serif` (default) or `sans`.

`ink`, `soft`, `way` and `mark` must have a contrast of at least 4.5:1 (WCAG AA) on both `paper` and
`leaf`, and `paper` at least 4.5:1 on `way` (the words of a button). `story-check` refuses a theme
that does not. A mood without a theme looks as usual.

## Walkthroughs

A walkthrough is a game you write down; the checker replays it through the engine and fails if it no
longer arrives. Write one for each ending, so that a change that breaks a road is noticed.

```json
{
  "name": "the seed, on a second night",
  "endings": ["leaves"],
  "actions": ["answer:Ada", "pot"],
  "reach": { "section": "pot" }
}
```

| Field     | Meaning                                                                              |
| --------- | ------------------------------------------------------------------------------------ |
| `name`    | Shown when it fails                                                                  |
| `seed`    | The dice of the actions that ask for no outcome (default 1)                          |
| `endings` | Endings earlier games are taken to have reached, the latest last                     |
| `secrets` | Secrets earlier games are taken to have found                                        |
| `visited` | Sections earlier games are taken to have visited (for `firstVisitEver`)              |
| `actions` | What the reader does, one step at a time                                             |
| `reach`   | `{ "ending": … }`: the game has ended there; `{ "section": … }`: the reader is there |

An action is read according to the section the reader is in: the id of a choice; `roll`,
`roll:success` or `roll:failure`; `attack` (one round), `attack:win`, `attack:lose` or `flee`;
`answer:` followed by the answer; `continue` when a threshold is taking the reader away.

## What the checker guarantees

```sh
npm run story-check -- stories/<folder>
npm run story-check -- stories/<folder> --random-games 5000 --seed 7
npm run story-check -- stories/<folder> --max-states 3000000
npm run story-check -- stories/<folder> --strict --min-coverage 90
```

With walkthroughs it also says what a reading comes to: the words of the pages and of the ways
along the walkthrough in the middle by length, at 60 words a minute for a book in capitals or in
the picture layout or from age 8 down, 130 up to 12, 200 above. It takes no account of the time
spent choosing, so it is a floor. A `readingMinutes` less than half or more than twice the estimate
is a warning.

It reads the files (references, texts, pictures, themes, declarations) and then plays the book,
taking every choice and every outcome of the dice, in a first game and in those that follow. It
prints how many states it explored and the limit.

- **When the exploration is complete**: no section is out of reach, no choice is never open, and
  from nowhere is every ending out of reach, in any sequence of actions and dice, over any number of
  games. It says nothing about balance, length, how likely a way is, or whether the texts make
  sense.
- **When it stops at the limit** (`INCOMPLETE`, `NOT ALL CHECKED`): only what it proved is
  reported. It then plays 1000 games at random (or as many as `--random-games` asks) and says how
  many sections, choices and endings they and the walkthroughs went through. **That a part was
  played does not prove it has no fault**, and a part not played may be perfectly fine.

An incomplete exploration does not make the command fail: it says so and succeeds if it proved no
fault. Where that is not enough, as in an automatic check, add `--strict`: a book not explored whole
then fails. With `--min-coverage <percent>`, from 1 to 100, such a book is accepted if the walkthroughs
and the random games went through at least that share of its sections, of its choices and of its
endings. A book of which nothing was played is never accepted.

## Keeping the number of states small

A state is where the reader is plus everything the rules can still ask about: stats, items,
keywords, places visited, the time, and what earlier games found. Its number grows with every thing
that is remembered independently. What helps:

- Give `max` to stats and items that can grow: an unbounded number that goes up and down, or an item
  gathered and spent without limit, can make a book impossible to explore.
- Divide a long book into parts with no way back. What only the first part asks about is forgotten
  in the next, and the checker does the same.
- Ask about a keyword or an item near where it is obtained; a condition at the end of the book keeps
  it alive all the way there.
- A threshold that sends the reader back into the story (rather than to an ending) keeps
  everything that lies beyond its target alive from every section.
- `firstVisitEver` makes the checker remember, across games, which of the sections that ask have been
  visited: every one of them can double the number of games it has to try. `firstVisit` is cheaper.
- Prefer a few meaningful values to many small ones.

For scale: the two books here have 31 sections and 533,739 states (a hub visited again and again,
with a threshold leading back into it), and 41 sections and 103,378 states (mostly one way).

## Changing a book that people are reading

Saved games, the reader's saves included, refer to the story by name. After an update, a game in
progress **cannot be opened** if:

- a section it went through was **renamed or removed**;
- a stat was added, removed or renamed, or its bounds no longer allow the value saved;
- an item, keyword or variable it holds was removed or renamed;
- the calendar was added, removed or shortened.

A threshold on the calendar that is renamed counts as not yet served in the games in progress, and
one added whose moment has already passed sends the reader at their next step. A book that starts
asking about first visits treats the page a saved game is on as one already seen.

The reader is told and can start again; what earlier games found is kept. Changing texts, choices,
conditions and pictures, and adding sections, items or keywords, does not break anything.
