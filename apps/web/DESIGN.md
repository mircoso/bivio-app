# Design note: the reader

Bivio means a fork in the road. The app is a gamebook held in one hand: you read a page, you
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

### Between two chapters

The end of a chapter is a page like the others, with the fork: what has just happened, a heading that
says which chapter has ended, a line that says the game is kept, and two ways of the same weight, going
on and stopping for today. Neither is pressed on the reader. The bar stays, the tools go: there is
nothing to look up between two chapters. Nothing is said of the next one; its title stands over its
first page, in the size of a heading. The page comes up where the reader has just pressed, so for a
moment it hears no pointer, as the questions do. In a picture book the last picture and its colours
stay, with two short lines and two keys.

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

A map with areas is a drawing that uncovers itself. What has not been found is under a veil of the
leaf colour, hatched with the rule colour so that it reads as missing paper and not as part of the
drawing, with a soft edge; neither names, places nor ways exist under it, on screen or for a screen
reader. A part seen only in earlier games shows through a light veil inside a dashed outline. Area
names are serif italic on the leaf colour and give way to the names of places. Ways are drawn over
the veil, so that they read at 3 to 1 in a part seen earlier too, and clipped to the uncovered
areas, so that nothing shows on the rest; they are thicker than on a map shown whole, but not on a
phone. The cross of a closed way is left out where it would fall on a covered part.

Such a plan opens whole and as large as the panel allows: under the buttons it takes all the height
there is, and the words that explain it come after. Where it is drawn narrow, only the places where
the reader is and next to them are named. Names keep their place whichever way their words are
written: the picture is not mirrored.

A newly uncovered area fades in once, not under reduced motion. The list says which areas are
uncovered.

## Waiting for a book

The title of a book is there at once, from the library's card; under it "opening the book" until it
has arrived. A book that cannot be had says why in plain words and offers to try again; it also
tries by itself when the network returns. Once a book is wholly on the device, its page says so.

The list of the books is never waited for: it is there at once, as it was last known. What the server
then says of it is put in only while nobody is using the library, or else at the next screen or the next
return to the app, so that nothing moves under a hand. A book withdrawn while it is read stays until the
reader leaves it.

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
the end of the page can be scrolled clear of it. When the version asked for cannot come in because Bivio
is open in other windows, the same panel says to close them, and the reading goes on meanwhile. If it is
only slow, the app steps aside for a moment on `updating.html`, the name alone on `paper`, and comes back
where it was.

## Languages and support

A flag only adorns the name of a language: the name is what is read out and what tells them apart.
The link to donate sits quietly at the foot of the library and on the page about the app. The
invitation is a panel in `leaf` below an ending, in the flow of the page: it covers nothing, never
appears while a book is being read, comes once a day at most and can be refused for good. A book for readers under 10 is never followed
by it.

## Adverts

Off as published. When they are on, they are only in books for adults, never in a picture book and
never in the library. They always say «Advertisement» and have a room of their own that is kept from
the start, so that nothing moves when one arrives; none on a screen shown with no network.

Those of Google stand between two thin lines, with nothing else inside: a band at the foot of a
book's page and of its ending on a phone, a rectangle in the column of the sheet on a wide screen. A
long page may have a rectangle in the middle, between two paragraphs, with a third of the text before
it and a third after: never beside a way, so that nobody follows one by mistake. One page in four at
most. When none can come the places go, and the text is as if they had never been there.

Those of the house are a box with a dashed edge, under the invitation at an ending: on the path but
with no branch, as it is not a way of the story.

## The privacy page

A page of its own, without scripts, for readers and search engines: it takes the style sheet of the
app and the layout of the About page (the way back and the other language above, headings and text
in one column). It says only what the texts of the app say.

## Finding a book

Under each title the library says what the book is: its genres, the age it is for and how long a
reading takes, as small outlined words, never colour alone. Two plain lists to choose from, genre
and age, stand above the books when they could change what is shown, with the number of books under
them. Ages are fixed bands (3 to 5, 6 to 8, 9 to 11, 12 and 13, 14 to 17, adults), only those that hold a
book. When nothing matches, a panel says so and gives the way back. Where large text leaves no room
beside a cover, what is said of the book goes under it.

## For a beginning reader

A book may ask for two things. The picture layout makes the page fit the screen: while reading, the
bar and the title step aside; the picture takes at most a little over a quarter of the height, or
stands beside the words on a screen wider than tall; the text is 1.375rem on a screen at least
44rem tall and 1.25rem on a lower one (1.5rem on a large upright screen); on a low upright screen the
picture gives up some height, more where there are three ways, so that they stay on it with the line
of what has just changed; the ways are keys, one under the other, with an edge and a side that goes down when
pressed. What has changed is said after the page. The tools are below: the sheet, which
comes over the page, the map (the drawing and the way to close it) and one button for grown-ups, whose panel offers the way out first
and shows saving, starting again and the library only after a second press; on the page of the book
saving, starting again and forgetting are behind the same button. Nothing to press is
lower than 48px, nothing fades in, no word is hyphenated. Capitals: everything in the screen of the
book is set in block capitals by the style alone, pages, tools, panels, map and notices; as written
stay what is for grown-ups (the way to them and what is behind it, with the saves and the questions
of a picture book; the block for parents, the opinions, invitations and adverts) and what belongs to
the app rather than the book (its update notices). A book's sounds are larger or smaller and heavier than the
words around them.

## Opinions

A page of its own, reached from the page of a book and from its endings, never in the way of the
reading. What is kept, that it is read before it appears and that nothing personal should be written
stand above the form, before the first word is typed. One form at a time, under the button that
opened it; the stars are radio buttons, not a drawing. Before a form comes the question of the age,
in its place: two answers of the same weight, the focus on the question, and to a no a few kind words
with the way back to the book. What gives the story away is closed until
opened. The average is an addition: its line is kept empty until it arrives, so nothing moves, and
nothing is said of it when it cannot be had.

## Moderation

A page of its own for the author, in the same clothes: the queue first, what is published under it.
The way in is one step: the key and the code of the authenticator app are asked for and refused
together, since a step for each would tell whoever tries that the key was right.
What must be judged comes in the order it is needed: who and when, of which book, what is unusual in
the name, what it answers, the words. Publishing is the one full button of each entry; what erases is
quiet, asks first, and puts the safe answer first. After each action the entry stays where it is and says
what was done with it in place of its buttons; the focus goes to those words, and the page does not
scroll.

No answer of the server moves anything, at any width: a press aimed before the answer must not land on
the next entry after it. All that an entry may say, a failure included, has its room under the buttons
from the start, and the button of the spoiler is as wide as the longer of its two labels. What
concerns the whole page takes the place of the lists. The lists change only when they are asked for
again. Only the question before erasing makes an entry taller, at the press itself, and what it has
taken is kept. As a second line of defence, a press of the pointer on an entry that has moved in the
last half second is not heard; the keyboard always is.

The books come last, those that wait before the others. Both publishing and withdrawing ask first, for
everyone sees what they do at once. In the library a book that waits has a small mark in the colour of
the notes, in words and not in colour alone, and no other difference: it is judged as readers will see it.

## Motion

One motion: after an action the new page fades in over 180 ms, so the reader sees that something
happened, also when the page is the same one. What changed is listed in words as well. With
`prefers-reduced-motion` nothing moves.

## Voice

Plain words for what the reader does: "Roll the dice", "Fight a round", "Start again". Errors say
what happened and what to do next. Every word comes from the language files.
