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
| `order`, `published`         | Where the book stands in the library (see below)                         |
| `layout`, `letters`          | How the book asks to be shown to a beginning reader (see below)          |
| `start`                      | The first section                                                        |
| `stats`                      | Numbers the rules read and change (see below)                            |
| `items`                      | What can be carried: `nameKey`, and `max` for the most                   |
| `keywords`, `keywordNames`   | Flags; only those with a text in `keywordNames` are shown to the reader  |
| `variables`                  | Text the reader types, such as a name: `maxLength`, `fallbackKey`        |
| `calendar`                   | `slots` of a day, names and date of the days, `triggers` (see below)     |
| `combat`                     | The rules of every fight: the stats used, the dice, the damage           |
| `moods`, `themes`            | Atmospheres, and their colours                                           |
| `groups`                     | Headings for the choices of a page (see below)                           |
| `endings`, `secrets`         | What a game can reach and discover, each with a `titleKey`               |
| `revealsEndingCount`         | `true` to tell the reader how many endings they have still to find       |
| `chapters`                   | The parts of a long book, with no way back (see [Chapters](#chapters))   |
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
- `audience.minAge`, from 3 to 18: shown as "Ages 6+", and 18 as "For adults". The library filters by bands of readers (3
  to 5, 6 to 8, 9 to 11, 12 and 13, 14 to 17, adults), offering those that hold a book; a book is in the
  band its age falls in. Advice to whoever chooses, never a lock. A book for readers under 10 is
  never followed by the invitation to donate, and its readers are not asked to write an opinion.
  Declare it in every book: without it the book is taken for one for adults, and `story-check`
  says so with a warning. Where the adverts are switched on (see "Adverts" in the
  [README](../README.md#adverts)), 18 also puts them in the book: raising the age to it is
  switching them on there.
- `readingMinutes`, from 1 to 6000: one reading from the start to an ending, shown as "About 30
  minutes", or in hours from 90 minutes on. `story-check` estimates it from the walkthroughs (see
  below).
- `layout: "picture"`: for a reader who has just learnt to read. A large picture on top of each
  page (beside the words on a screen wider than tall), short lines in large type, ways that look like
  keys, and only the panels the book uses: the character sheet only if the book shows abilities,
  things or notes, the map only if it draws its own. While reading there is no bar and no title, what
  has changed is said after the page, the map has no tools and no legend, and saving, starting again
  and the library are behind a button for grown-ups, on the page of the book too with forgetting.
  The sheet comes over the page. No word is hyphenated. **Every section needs an `image`** (error). A page with more than 280 characters of text (the
  fixed text plus the longest of the conditional parts) is a warning.
- `letters: "capitals"`, with or without the picture layout: everything on the screen of the book
  (title, pages, ways, reasons, tools, sheet, map, notices) is shown in block capitals, and so are
  its title and line in the library. Write the texts as usual: only the presentation changes, so
  screen readers and copying keep the real spelling, and each language keeps its own rules. What is
  for grown-ups stays as written. Warnings: a word of more than 14
  letters; a way (or the reason it is closed) of more than 40 characters; a line of any other text
  of more than 160.
- `sounds`: words of the texts to show larger (`big`) or smaller (`small`) than the others, such as
  `{ "big": ["HIC!"], "small": ["Hic!"] }`. A sound is found as a whole word, in the case it is
  written in; the texts carry no mark, so it is read aloud once, as any word. A sound that no text
  says is a warning. It works in any layout.

#### The book's own words for the app

A book may say some of the app's words its own way, as keys of its locales; what it leaves out stays
as the app says it. One language with such a key asks it of all of them.

| Key                                    | Stands for                         | Gap      |
| -------------------------------------- | ---------------------------------- | -------- |
| `ui.sheet.open`, `.close`              | the buttons of the character sheet |          |
| `ui.sheet.title`                       | the name of the sheet              |          |
| `ui.sheet.stats`, `.items`             | its headings                       |          |
| `ui.sheet.noItems`, `.notes`           | nothing carried; the notes         |          |
| `ui.changes.gained`, `.lost`           | one thing got or lost              | `{name}` |
| `ui.changes.noteAdded`, `.noteRemoved` | a note added or struck             | `{note}` |
| `ui.map.open`, `ui.map.title`          | the map                            |          |
| `ui.chapter.end`                       | the words where a chapter ends     |          |
| `ui.chapter.goOn`, `.stop`             | the two ways on from there         |          |

An app installed before these fields existed keeps reading the book: the published file keeps them
apart from the story.

### Where the book stands in the library

Both fields are optional.

`on-the-shelf.json`, fields added to `story.json`:

```json
{
  "order": 35,
  "published": "2026-12-31"
}
```

- `order`: a whole number from 1, the place of the book in the order the library recommends, lowest
  first. No two books of the same folder may have the same one: `story-check` refuses it. Books
  without a number follow those with one, by title. Number them 10, 20, 30, so that a later book can go
  between two without renumbering the others.
- `published`: the day the book was published, as `YYYY-MM-DD`. Readers can put the newest first;
  books without a date come last.

The reader can also sort by title, age (`audience.minAge`) and reading time (`readingMinutes`);
what a book does not say puts it last, and ties follow the recommended order. A title is sorted
without the article it begins with, in Italian and in English. The library shows twelve books a page.

These two fields are on the card of the library alone, not in the published file of the book: moving
a book does not have its readers bring it again.

### Sections

Every section has a `type`, and either `textKey` or `body`: a list of `{ "textKey", "when" }`
paragraphs, each shown while its condition holds. It may also have `titleKey` (the name of the
place on the map; without one the map shows a number), `mood`, `image` and `onEnter` (effects
applied on arriving).

| `type`    | What the reader does   | Fields                                                                   |
| --------- | ---------------------- | ------------------------------------------------------------------------ |
| `choices` | Picks a way            | `choices`: `id`, `textKey`, `to`, `showWhen`, `when`, `effects`, `group` |
| `check`   | Rolls the dice         | `check`, `success`, `failure`                                            |
| `combat`  | Fights round by round  | `enemy`, `victory`, `defeat`, optionally `flee`                          |
| `input`   | Types an answer        | `variable`, `next`                                                       |
| `ending`  | Nothing: the game ends | `ending`                                                                 |

`success`, `failure`, `victory`, `defeat`, `flee` and `next` are `{ "to": "section", "effects": [] }`.

A choice whose `when` does not hold is shown locked, with its `lockedTextKey` if it has one, unless
it says `"ifLocked": "hide"`. Make sure every section keeps at least one choice open: `story-check`
reports a place where all can be locked.

A choice can also have a `showWhen`: while that does not hold it is not there at all, whatever `when`
says. So one way can be hidden for a reason and closed for another: the train is there from Friday
on, and then costs 8 coins.

```json
{
  "id": "train",
  "textKey": "station.train",
  "to": "train",
  "showWhen": { "type": "day", "atLeast": 5 },
  "when": { "type": "stat", "stat": "coins", "atLeast": 8 },
  "lockedTextKey": "station.noMoney"
}
```

A check is either `{ "rule": "roll-under", "dice", "stat", "modifier" }` (success when dice plus
modifier do not exceed the stat) or `{ "rule": "roll-over", "dice", "difficulty", "stat" }`
(success when dice plus the optional stat reach the difficulty).

### Conditions and effects

Conditions: `all` / `any` (`of`: a list), `not` (`condition`), `stat` (`stat`, `atLeast`, `atMost`),
`item` (`item`, `atLeast`), `keyword`, `visited` (a section of this game; with chapters, of the same
one or carried), `firstVisit`, `day`, `timeSlot`, and across games `firstVisitEver`,
`endingReached`, `lastEnding`, `endingsReached` (`atLeast`) and `secretDiscovered`.

Effects: `changeStat` (`by`), `setStat` (`value`), `addItem` / `removeItem` (`quantity`),
`addKeyword` / `removeKeyword`, `discoverSecret`, `advanceTime` (`slots`), `advanceTo` (`day`,
`slot`).

Any effect may have a `when`, and is then applied only if it holds:

```json
{ "type": "changeStat", "stat": "nerve", "by": -1, "when": { "type": "item", "item": "key" } }
```

The `when` of a whole list of effects (of a choice, of an outcome, of `onEnter`) are all looked at
**before the first of them is applied**: what one effect changes is not seen by the conditions of the
others in the same list. So two effects with opposite conditions never both apply. The list of
`onEnter` comes later and does see what the way taken has changed.

### Names and numbers in the texts

In a text, `{name}` is replaced by what the reader answered for the variable `name`, and
`{stat:coins}` by the value of the stat `coins` at that moment: "You have {stat:coins} coins left."
The number is written as the sheet writes it. A hidden stat can be told too: it is for the book to say.

- They are filled in the pages, in the ways and the reasons they are closed for, in the headings of
  the groups, in the titles of places and chapters, and in the descriptions of scenes and of the map.
  Anywhere else (the title of the book, the names of stats, items, endings, days, and the words of the
  app said in the book's own way, such as `ui.chapter.end`, beyond the gaps they have) the text is
  shown as it is written: there `placeholder-not-filled` is an error.
- `undeclared-placeholder` (error): no variable or stat has that name, or the braces are written
  otherwise, as in `{stat: coins}`.
- With a `fallbackKey` the reader may leave the answer empty, and the texts say those words instead:
  `"variables": { "name": { "fallbackKey": "name.nobody" } }`. Choose words that read well wherever the
  name stands. In a walkthrough, `"answer:"` gives no answer.
- An app installed before `{stat:…}` existed cannot write the number. As with a field it does not know,
  it asks to be updated before opening the book: the build sees to it.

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

On arriving, in this order: the effects of the way taken; if a chapter begins here, what it does not
carry is put back; the section counts as visited; its `onEnter`; the thresholds (of the stats, then
of the calendar); then an ending ends the game or a fight begins. A threshold shows the page it was
crossed on first, and its target is entered when the reader goes on. Loading a saved game applies
nothing again.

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

A stat has `nameKey`, `initial`, `min` (0), optionally `max`, `hideMax`, `hidden` and `triggers`. The
sheet says "7 of 10"; with `"hideMax": true` it says "7", for a maximum that is there only for the
checker, as that of money. A trigger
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
| `calendar.dayNames`                 | Optional: text keys, what the days are called from the first on          |
| `calendar.startDate`                | Optional: the date of day 1, as `1912-10-12`                             |

Days start at 1. `advanceTime` moves on by one slot, or by `slots`; past the last one a new day
begins. The conditions `day` (`atLeast`, `atMost`) and `timeSlot` (`slot`) read the time.

`advanceTo` goes on to a given moment, however long it takes, and to the first slot of the day if it
names none:

```json
{ "type": "advanceTo", "day": 12, "slot": "night" }
```

It never goes back: where that moment has already come, nothing happens. The thresholds on the
calendar it goes past are served one at a time in the order written, as after any other advance.

Without more, the app says "Day 3". With `startDate` it says the date in the language of the book,
without the year: "Monday 14 October". With `dayNames` it says the names, and begins again from the first
after the last one, so seven names make a week. With both, the name takes the place of the day of the
week. The conditions go on counting the days from 1. A locked way that asks for a day by a name that
comes back gives its number too.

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

## Chapters

A long book can be cut into chapters: parts the reader goes through in order and never goes back to.
At each boundary the game keeps what the next chapter says it carries and forgets the rest. That is
what lets `story-check` explore a book of any length whole, one chapter at a time. Without chapters
nothing changes: a book is then one piece.

`chapters` lists them in the order they are read, and **every section names its own** in `chapter`:

```json
{
  "id": "tower",
  "titleKey": "chapter.tower",
  "start": "stairs",
  "carries": {
    "stats": ["nerve", { "stat": "oil", "steps": [1] }],
    "items": ["key"],
    "keywords": ["warned"],
    "variables": ["name"],
    "calendar": true,
    "visited": ["shore"]
  }
}
```

- A chapter is entered only through its `start`; the first starts where the book does. A way may skip
  a chapter, never lead back to one, nor into the middle of one.
- `carries` is what comes **into** the chapter, whichever one the reader comes from. All of it is
  optional; the first chapter carries nothing.
- A chapter may have endings of its own.

### What the reader sees

- The title of the chapter stands over the text of its `start`, the first chapter included, until the
  reader goes on from there.
- Where a chapter ends and the book goes on there is a pause: that the chapter is over, that the game
  is saved, and two ways, going on or stopping for today. Dice and changes of the last step are said
  there; what the next chapter does not carry goes without a word, so let the text tell of it. In the
  picture layout the pause keeps the last picture, with two short lines. The words can be
  [the book's own](#the-books-own-words-for-the-app).
- Who stops, or closes the app, finds the first page of the new chapter when they come back.
- The page of the book and the saves say which chapter a game is in: a title is read before the
  chapter is, so do not give anything away in it.

### What crosses a boundary

| What                                   | On entering a chapter                                          |
| -------------------------------------- | -------------------------------------------------------------- |
| Stats                                  | Carried, whole or in steps; otherwise back to `initial`        |
| Items                                  | Carried, whole or in steps; otherwise gone                     |
| Keywords, answers (`variables`)        | Carried; otherwise gone                                        |
| Day and slot                           | With `"calendar": true`; otherwise the first slot of day 1     |
| `visited`                              | Holds for the sections carried; for any other, never again     |
| Thresholds of the calendar once served | Forgotten: those of the chapters before no longer work         |
| Map, `firstVisit`                      | Untouched: the places and the ways of the game are still there |
| Endings, secrets, `firstVisitEver`     | Untouched: they last across games                              |

The boundary comes after the effects of the way that crosses it, and before the `onEnter` of the
`start`: a way can still settle a last account, and the start sees only what has crossed.

**Steps** carry less than the whole value. It is lowered to the highest step it reaches, or to the
`min` of the stat (no items at all) if it reaches none:

- `{ "stat": "debt", "steps": [1] }`: is there a debt? Three becomes one, none stays none.
- `{ "stat": "bond", "steps": [2, 4] }`: 0 and 1 become 0; 2 and 3 become 2; from 4 on, 4.

A **visit** is carried by the name of its section, which must be in a chapter before. Every chapter in
between carries it too, also those that do not ask about it.

The sheet shows the lowered value: hide the stat, or say in the text what has become of it.

A **threshold** works only in the chapter of its target. Where health at 0 must end the game in every
chapter, give the stat one threshold for each, to an ending of that chapter (they may share the texts
and the `ending`). One whose target is the `start` of a later chapter brings the reader there from any
chapter before it, and has no effect once there. On arriving in a chapter only its own thresholds are
looked at: a wound taken on the very way out of a chapter is not that chapter's any more.

### A book cut in two

The small book above, with a second chapter in the tower and oil to beg from the neighbours. These
replace the parts of the same name:

`chapters.json`:

```json
{
  "stats": {
    "nerve": { "nameKey": "stat.nerve", "initial": 8 },
    "oil": { "nameKey": "stat.oil", "initial": 0, "max": 4 }
  },
  "chapters": [
    { "id": "ashore", "titleKey": "chapter.ashore", "start": "shore" },
    {
      "id": "tower",
      "titleKey": "chapter.tower",
      "start": "stairs",
      "carries": { "stats": [{ "stat": "oil", "steps": [1] }] }
    }
  ],
  "sections": {
    "shore": {
      "chapter": "ashore",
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
          "id": "beg",
          "textKey": "shore.beg",
          "to": "shore",
          "when": { "type": "stat", "stat": "oil", "atMost": 3 },
          "ifLocked": "hide",
          "effects": [{ "type": "changeStat", "stat": "oil", "by": 1 }]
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
    "home": { "chapter": "ashore", "type": "ending", "textKey": "home.text", "ending": "dark" },
    "stairs": {
      "chapter": "tower",
      "type": "check",
      "titleKey": "place.stairs",
      "textKey": "stairs.text",
      "mood": "night",
      "check": { "rule": "roll-under", "dice": { "count": 2, "sides": 6 }, "stat": "nerve" },
      "success": { "to": "lantern" },
      "failure": { "to": "stairs" }
    },
    "lantern": {
      "chapter": "tower",
      "type": "choices",
      "textKey": "lantern.text",
      "choices": [
        {
          "id": "light",
          "textKey": "lantern.light",
          "to": "lamp",
          "when": { "type": "stat", "stat": "oil", "atLeast": 1 }
        },
        { "id": "watch", "textKey": "lantern.watch", "to": "dawn" }
      ]
    },
    "lamp": { "chapter": "tower", "type": "ending", "textKey": "lamp.text", "ending": "lit" },
    "dawn": { "chapter": "tower", "type": "ending", "textKey": "dawn.text", "ending": "dark" }
  }
}
```

The way back from the stairs to the shore had to go: a failed roll now stays in the tower. The key is
left behind, since nothing in the tower asks for it. `nerve` never changes, so there is nothing to
carry of it. Of the oil the tower only asks whether there is any, so that is all it carries.

### Reading the report

```
explored 7 states in 2 chapters, of at most 1000000 in each (17 with every value of the stats): all of them
chapter "ashore": started in 1 state, 3 states (11 with every value of the stats): all of them; about 64 words, 1 minute
chapter "tower": entered in 1 state, 4 states (6 with every value of the stats): all of them; carried without adding states: oil; about 31 words, 1 minute
```

- **The states** are what the limit counts. A stat with no threshold of its own is
  [followed by itself](#keeping-the-number-of-states-small): however many values it has, it makes no
  more of them. In brackets is how many they would be telling those values apart: all were looked at.

- **Entered in** how many different states: how many situations the chapter must be right for. For
  the first, one for each thing earlier games may have found that the book asks about.
- **Carried without adding states**: the stats followed by themselves that come in with more than one
  value. They cost next to nothing here, and their steps are for the story's sake only.
- **Multiplied by**, the most first, as in `multiplied by the keyword "warned" (×2)`: `×2` says that without that thing there would be half as many
  entries. "What earlier games found" is what `endingReached`, `secretDiscovered` and the like tell
  apart: no chapter can leave it behind.
- Things that change **together** are counted together, however many they are: if every debt also brings
  fame, leaving out one of the two spares nothing, since the other still tells them apart. The same goes
  for a room that leaves a visit, a clue and an object. Lower them all, or carry one keyword for them.
  Things of which some always tell the others, as two amounts and their sum, are named together too.
- "Next to nothing more by itself" is what the other things carried already tell, as whether there is a
  debt where its amount is carried: leaving it out alone spares next to nothing.
- Where the names are many, each at about `×1.1`, and yet the entries are thousands, those things are
  probably linked in a way the checker does not see: each is almost told by all the others. Look at
  them as one, and carry what came of them.
- What is carried and not named there is the same in every entry, or nothing ahead asks about it.
- **The limit is for each chapter.** `INCOMPLETE` is one that stopped at it, and every one after it:
  they are entered in **at least** so many states, since more may lead there. So are those before it,
  if the book asks what earlier games have found.
- **About so many words** is the chapter in the middle by length among the games played at random that
  went through it, and the time to read it.
- **`DEAD ENDS NOT ALL KNOWN`**: all the states of the chapter were seen, but it leads to one that is
  incomplete. What is never open or never reached in it has been reported; a way that comes to no
  ending may not have been, since that depends on what comes after.
- `--strict` names the chapters of both kinds, and `--min-coverage` asks its share of **each** of them.
- If the ways in are as many as the limit, the checker says so: a higher limit will hardly help, a
  narrower `carries` will.

### Keeping boundaries narrow

The cost of a chapter grows with its entries, and those multiply: four friendships from 0 to 4, a debt
from 0 to 9 and five keywords make 200,000 of them, if each stat has a threshold. Before anything else:

- Carry only what a later page asks about or shows. Start from an empty list: the checker says what is
  missing.
- Carry a yes or no, or two or three steps, rather than a number that has thresholds.
- Turn what happened into one keyword on the way out, by its outcome: `friend-lost`, not the four
  things that led to it.
- Cut where the story gathers: after a scene every game goes through, with one page as the `start`.
- Look at "multiplied by". Where the first names stand well above the others, lower those. Where many
  are alike, as with a dozen keywords at `×2`, no single one is worth much: fold several into one that
  says what came of them all.

### What the checker says about it

Besides the ways that chapters forbid:

- `not-carried` (error): a condition, a check, a fight, a threshold or a `{name}` in a text asks about
  something an earlier chapter changed, that has not crossed, and that nothing in the chapter can have
  set by then. It would always be as when a game starts. A `{stat:name}` counts too. A text is also the
  description of a picture, the heading of a group and the title of the chapter. The same goes for `visited` with a section of another chapter that is not
  carried.
- `may-not-be-carried` (warning): something in the chapter sets it, but not on every way there.
  Also: an item taken away that cannot be there, and what the map goes on saying of a chapter once
  left, the names of its places and areas included.
- If a new beginning is meant, say so: set the thing as the chapter begins, in the `onEnter` of its
  `start` (`setStat`, `addKeyword`, `removeKeyword`). Where the reader can come back to that page, add
  `"when": { "type": "firstVisit" }`, or it is set again each time. Changing a stat by some amount is
  not enough. Nothing is said of what no earlier chapter changes, nor of time once the chapter lets it
  pass.
- `chapter-never-entered` (error): no way of playing gets there.
- `visited-not-before`, `visited-not-carried-through` (errors): a visit to a section that is not in a
  chapter before, or that a chapter in between does not carry.
- `impossible-step` (error): a step the stat or the item can never have.

## A second game

What a game finds is kept for the next ones: `endingReached`, `lastEnding` and `endingsReached`
open ways once an ending has been reached. To open something **from the second game on, use
endings, not secrets**: a secret is known from the moment it is discovered, so a condition on it
opens already in the same game.

## Languages

A language of a book is one file, named with a valid BCP 47 language tag: `it.json`, `pt-BR.json`,
`zh-Hant.json`. A file named otherwise (`italian.json`, `pt_BR.json`) is left out and reported.
Every file must have the same keys: copy the base one and translate its values, leaving each
placeholder (`{name}`) as it is. The tests compare the keys and the placeholders of every book of
`stories/` and `drafts/` written in more than one language.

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

**Without areas the picture is shown whole the first time the map is opened.** It must give nothing away: no names,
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
name in any language. A book without `map` keeps the drawing of its pages; a map without
areas is shown whole.

### Uncovering the map area by area

A map may be a drawing of the places themselves: the rooms of a house, the streets of a town. Give
it `areas`, and only the parts the reader has been to are shown: the rest stays under a veil. To the
map above add the areas, and here also a bend in one way, so that it goes round the foot of the
tower instead of through the rock:

`map-areas.json`:

```json
{
  "areas": [
    {
      "id": "beach",
      "nameKey": "area.beach",
      "shape": { "x": 0, "y": 300, "width": 800, "height": 300 },
      "sections": ["shore", "home"]
    },
    {
      "id": "tower",
      "nameKey": "area.tower",
      "shape": [
        [280, 60],
        [560, 60],
        [560, 300],
        [280, 300]
      ],
      "sections": ["stairs", "lamp"]
    }
  ],
  "ways": [
    { "between": ["shore", "lamp"], "via": [[360, 300]] },
    { "between": ["shore", "home"], "closed": { "seenIn": ["stairs"] } }
  ]
}
```

| Field        | What it is                                                                                                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `areas`      | `id`, a `shape` in the measures of the picture, the `sections` that uncover it and, if you like, a `nameKey`: the name is written on the area and in the list, so it needs no drawing |
| `shape`      | A rectangle, `{ "x", "y", "width", "height" }`, or the corners of a polygon, `[[x, y], …]`, at least three                                                                            |
| `ways[].via` | The points a way bends through, from the first place of `between` to the second: through a door, round a wall. Without it the way is a straight line                                  |

- An area is uncovered when one of its pages has been read, in this game or an earlier one, and it
  stays so in the saved game. What was read only in earlier games is shown under a light veil, with a
  dashed outline.
- Under the veil there is nothing else: no place, no name, no way, neither to see nor for a screen
  reader. Whatever is in no area stays veiled for ever.
- A page belongs to one area at most, a page of a place to the area where its dot is. A page in no
  area uncovers nothing.
- Draw each room within its own walls: the veil follows your shapes, with a soft edge. Let areas
  touch; do not let them lie on one another.
- The rule of the picture holds all the more: write nothing on it, and draw nothing the story has not
  yet told where it stands. A hatch in the floor of a room is seen as soon as the room is.

`story-check` refuses an area that leaves the picture, a page in two areas, a place outside every
area or whose pages do not uncover the area it stands in, an area no game can uncover, and a way that
leaves the picture. It warns of two areas that overlap by more than a twentieth of the smaller, and
of a way that goes through areas other than those of its ends: a stretch of it would not be drawn
while they are covered. The cross of a closed way is drawn half way along it, so it is left out when
that point is covered; the list still says the way is closed.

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
npm run story-check -- stories/<folder> --stats
```

With walkthroughs it also says what a reading comes to: the words of the pages and of the ways
along the walkthrough in the middle by length, at 60 words a minute for a book in capitals or in
the picture layout or from age 8 down, 130 up to 12, 200 above. It takes no account of the time
spent choosing, so it is a floor. A `readingMinutes` less than half or more than twice the estimate
is a warning.

It also says how long the games it plays at random are, from the shortest to the longest, and how
much of a game is pages read before in the same game, with the texts that come back the most: where
that is a lot, give those pages a shorter text for the next times. Who plays at random wanders more
than a reader does. Unless `--random-games 0` is given, 300 games are played for this even when the
exploration is complete.

It reads the files (references, texts, pictures, themes, declarations) and then plays the book,
taking every choice and every outcome of the dice, in a first game and in those that follow. It
prints how many states it explored and the limit.

- **When the exploration is complete**: no section is out of reach, no choice is never open, no page
  leaves the reader with every choice locked, and from nowhere is every ending out of reach, in any
  sequence of actions and dice, over any number of games. What the links and conditions alone make one
  fear, as choices that could all be locked, is reported only if it does happen. It says nothing about balance, length, how likely a way is, or whether the texts make
  sense.
- **`text-never-read`** (warning): a conditional part of a page, or the text of a locked choice, that no
  game shows. Either its condition is wrong, or nothing brings it about. It is reported only when it
  is proven; otherwise the report says of how many texts it is not known. Seeing a text shown in some
  game settles it; only for the others is the book explored a second time, until all have been seen. A walkthrough that is given
  `endings`, `secrets` or `visited` does not settle it: nothing proves that earlier games can find them.
- **When it stops at the limit** (`INCOMPLETE`, `NOT ALL CHECKED`): only what it proved is
  reported. It then plays 1000 games at random (or as many as `--random-games` asks) and says how
  many sections, choices and endings they and the walkthroughs went through. **That a part was
  played does not prove it has no fault**, and a part not played may be perfectly fine.

An incomplete exploration does not make the command fail: it says so and succeeds if it proved no
fault. Where that is not enough, as in an automatic check, add `--strict`: a book not explored whole
then fails. With `--min-coverage <percent>`, from 1 to 100, such a book is accepted if the walkthroughs
and the random games went through at least that share of its sections, of its choices and of its
endings. A book of which nothing was played is never accepted.

`--stats` adds a line for each page with the least and the most each stat can be worth there, as long
as a rule on that page or after it asks about the stat. It helps to choose the bounds of a condition.
Of a book not explored whole it says what was seen.

## Keeping the number of states small

A state is where the reader is plus everything the rules can still ask about: stats, items,
keywords, places visited, the time, and what earlier games found. Its number grows with every thing
that is remembered independently. What helps:

- Give `max` to stats and items that can grow: an unbounded number that goes up and down, or an item
  gathered and spent without limit, can make a book impossible to explore.
- **A stat with no threshold does not multiply the states**, so money, debts and friendships can be
  numbers. The checker keeps, for each state, the set of values they can have there together. That
  takes a stat that has no `triggers`, is not the attack or the health of a fight, and can have only
  some values: it has a `max`, or nothing lowers it. Up to 8192 combinations of values are
  followed so; of the stats that do not fit, each value makes a state, as for those with thresholds.
- What multiplies a long book, then, is mostly its keywords, items and visits: each one that a later
  page asks about can double the states between the two.
- Cut a long book into [chapters](#chapters): each is explored by itself, up to the limit. Even
  without them, what only the first part of a book asks about is forgotten in a part with no way back.
- Ask about a keyword or an item near where it is obtained; a condition at the end of the book keeps
  it alive all the way there.
- A threshold that sends the reader back into the story (rather than to an ending) keeps
  everything that lies beyond its target alive from every section.
- `firstVisitEver` makes the checker remember, across games, which of the sections that ask have been
  visited: every one of them can double the number of games it has to try. `firstVisit` is cheaper.
- Prefer a few meaningful values to many small ones, in a stat with thresholds.

The limit is 1,000,000 states, in each chapter of a book that has them. `--max-states` raises it up to
8,000,000, which is all the checker has room for. Where a book needs more, chapters help and a higher
limit does not.

Where stats have many values together, each state is gone through again and again, and takes more
room. So there are two more limits: on **the work**, a few minutes for a million states and in
proportion for more, and on **the memory** of the values and of the ways between the states, 2 GB
besides the states themselves. They hold for **each chapter**, each time it is gone through again, and
once more for the texts never read: many heavy chapters can take many times those minutes. An
exploration that goes past one of them stops there and is
`INCOMPLETE` like any other; the warning says whether it was for the time or for the memory, and
names the stats. Give them a smaller `max`, or cut the book into chapters. With books made to ask
for the most, the command took up to 4 GB in all with the limit of 1,000,000 states, and up to 5 GB
with that of 8,000,000.

For scale: a book of 31 sections has 301,390 states (a hub visited again and again, with a threshold
leading back into it), one of 41 sections 3,543 (mostly one way), and one of 120 sections with three
numbers 470,604, which would be 395 million counting every value of the numbers.

## Changing a book that people are reading

Saved games, the reader's saves included, refer to the story by name. After an update, a game in
progress **cannot be opened** if:

- a section it went through was **renamed or removed**;
- a stat was added, removed or renamed, or its bounds no longer allow the value saved;
- an item, keyword or variable it holds was removed or renamed;
- the calendar was added, removed or shortened.

A game in progress stays in the chapter of its page: moving a boundary, or cutting into chapters a book
that had none, breaks nothing, and what the reader has with them stays until the next boundary.

A threshold on the calendar that is renamed counts as not yet served in the games in progress, and
one added whose moment has already passed sends the reader at their next step. A book that starts
asking about first visits treats the page a saved game is on as one already seen.

The reader is told and can start again; what earlier games found is kept. Changing texts, choices,
conditions and pictures, and adding sections, items or keywords, does not break anything.
