# Design note: the reader

bivio means a fork in the road. The app is a gamebook held in one hand: you read a page, you
reach a fork, you take a branch. Everything on screen serves that, mostly by staying out of the way
of the text.

## The one memorable thing: the fork

Where the text ends, a path runs down the start edge of the column and branches once for every
thing the reader can do. A branch that is open ends in a round stone that fills on focus and press;
a locked branch is dashed and ends at a bar, with the reason written under it. The path is
information, not ornament: it says where the story splits and which ways are shut. The library
uses the same path for the books, since choosing a book is the first fork. Nothing else is
decorated.

## Type

| Role                     | Face          | Why                                                      |
| ------------------------ | ------------- | -------------------------------------------------------- |
| Story text, titles       | Literata      | drawn for long reading on small screens                  |
| Choices, controls, sheet | Alegreya Sans | a humanist sans with a pen in it; clear figures for dice |

Both are bundled with the app (OFL), never fetched from elsewhere at run time.

- Scale, in rem: 0.875, 1, 1.125 (story), 1.375, 1.75.
- Story text 1.125rem, line height 1.65, at most 34rem wide, ragged at the end, never justified.
- Controls 1.125rem. No capitals for labels, no tracked eyebrows.

## Colour

Cool paper by day, deep spruce by night (`prefers-color-scheme`). One colour for the ways you can
take, one for what has just happened.

| Token   | Light     | Dark      | Use                                  |
| ------- | --------- | --------- | ------------------------------------ |
| `paper` | `#EDF0EA` | `#111B1D` | page                                 |
| `leaf`  | `#F9FBF7` | `#1A2729` | panels: sheet, dice, dialog          |
| `ink`   | `#17262A` | `#E3EAE4` | text                                 |
| `soft`  | `#46585B` | `#A8BBB6` | secondary text                       |
| `way`   | `#1D5F74` | `#8ECFDF` | the path, buttons, links, focus ring |
| `mark`  | `#7A4A06` | `#EBBB66` | dice results and changes             |

Every text pair above is at least 6:1. `rule` (`#B7C4BC` / `#3A4C4E`) draws separators only and
never carries meaning alone.

### Moods

While the page of a mood is being read, the story's theme replaces these seven tokens, in the scheme
of the device, on the whole screen: page, sheet, panels and map. A theme may also set the story text
in the sans face. `story-check` refuses a theme whose text pairs fall below 4.5:1, and the colours
change over 400 ms where motion is welcome. Outside the reading the colours above return.

## Layout

Phone first: one column, start-aligned, with 1.25rem of margin.

```
 < Library                     Language [v]
 The Glasshouse Night
 Day 1, evening          [Character sheet]

 Prose prose prose prose prose prose prose
 prose prose prose.

 + Warmth 10 -> 9        (what just changed)
 |
 |--o Go down to the boiler room
 |
 |--o Go to the tool shed
 |
 ¦--| Wrap the basin in the blanket
      You would need something warm.
```

From 60rem the sheet sits beside the text instead of opening above it. Every size and position uses
logical properties, so a right-to-left language mirrors the path without new rules.

## Map and saves

Both open over the page from a button beside the sheet, fill a phone's screen and take a side of a
wider one, and give the focus and the scroll back when closed. Their title bar stays in sight.

The map draws the road, not a place: visited sections from top to bottom in the order first walked,
joined by solid lines for this game and dashed ones for earlier games. The current place is heavier.
A small ring under a place is a way not taken, with nothing said of where it goes. The same content
is a list, which is what a screen reader is given.

A book with a map of its own shows that instead: its picture, whole, fitted to the width and
enlarged on request, with a dot for each place reached (filled in this game, dotted if only earlier)
and a larger ringed one where the reader is, or set out from. Ways are lines with a halo of paper,
solid or dashed as above, with a cross on the closed ones: never colour alone. Names sit on the leaf
colour, so they read on any picture, and slide inwards near its edges. The list under it says the
same places and ways.

## Waiting for a book

The title of a book is there at once, from the library's card; under it "opening the book" until it
has arrived. A book that cannot be had says why in plain words and offers to try again; it also
tries by itself when the network returns. Once a book is wholly on the device, its page says so.

## Pictures

A picture shows what the protagonist has in front of them, never the protagonist. Flat shapes, few
colours, readable on both papers; a scene carries its own background, so it looks the same by day
and by night.

- Cover, 2:3: a small one beside each book in the library, a larger one on the book's page, between
  the title and the description.
- Scene, 16:9, the width of the column, above the text of its section.

Room is kept before a picture arrives, so the words never jump under a reading eye.

## The installed app

The icon is the fork of the favicon on `way`; the maskable one fills the square and keeps the fork
inside the circle no mask cuts. Both are vector files (`public/favicon.svg`, `icons/maskable.svg`)
drawn into PNG files by the build. The window takes `paper` as its colour.

Notices about installing and new versions are panels in `leaf`, and never act by themselves. The one
about a new version may appear at any moment, so it sits at the foot of the screen and moves nothing:
the end of the page can be scrolled clear of it.

## Languages and support

A flag only adorns the name of a language: the name is what is read out and what tells them apart.
The link to donate sits quietly at the foot of the library and on the page about the app. The
invitation is a panel in `leaf` below an ending, in the flow of the page: it covers nothing, never
appears while a book is being read, comes once a day at most and can be refused for good. A book for readers under 10 is never followed
by it.

## Finding a book

Under each title the library says what the book is: its genres, the age it is for and how long a
reading takes, as small outlined words, never colour alone. Two plain lists to choose from, genre
and age, stand above the books when they could change what is shown, with the number of books under
them. Ages are fixed bands (3 to 5, 6 to 8, 9 to 11, 12 and 13, 14 and up), only those that hold a
book. When nothing matches, a panel says so and gives the way back. Where large text leaves no room
beside a cover, what is said of the book goes under it.

## For a beginning reader

A book may ask for two things. The picture layout: the picture across the whole column, which widens
to 40rem, then a short line in large type (1.5rem, line height 1.8), ways 3.5rem tall and well apart,
and the tools below them, so that nothing comes between the picture and the words. Only the panels
the book uses are offered. Capitals: the words of the book and what is pressed to go on are set in
block capitals by the style alone; the tools, the dialogs, the invitation and the bar stay as they
are. In the picture layout nothing to press is lower than 48px and nothing fades in.

## Motion

One motion: after an action the new page fades in over 180 ms, so the reader sees that something
happened, also when the page is the same one. What changed is listed in words as well. With
`prefers-reduced-motion` nothing moves.

## Voice

Plain words for what the reader does: "Roll the dice", "Fight a round", "Start again". Errors say
what happened and what to do next. Every word comes from the language files.
