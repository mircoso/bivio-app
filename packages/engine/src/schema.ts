/**
 * Story format, version 1. `story.json` holds the structure and refers to every text by key;
 * `locales/<language>.json` holds the texts. Objects are strict so that typos are reported.
 *
 * In a locale text, `{name}` stands for what the reader answered for the story variable `name`, and
 * `{stat:name}` for the value of the stat `name`; braces around anything else are ordinary text.
 * See `textValues`.
 */
import { z } from 'zod';
import { GENRES } from './genres';
import { cornersOf, surfaceOf } from './geometry';
import { isLanguageTag } from './language';

export const STORY_FORMAT_VERSION = 1;

/** Names of sections, stats, items and the other things a story declares. */
const id = z.string().regex(/^[a-z0-9][a-z0-9_-]*$/);
/**
 * Stat names start with a letter: the declaration order of stats matters, and object keys that
 * look like numbers would not keep it.
 */
const statName = z.string().regex(/^[a-z][a-z0-9_-]*$/);
const textKey = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);
const integer = z.int();
const positive = z.int().min(1);

const dice = z.strictObject({ count: positive.max(20), sides: z.int().min(2).max(1000) });
export type Dice = z.output<typeof dice>;

export type Condition =
  | { type: 'all'; of: Condition[] }
  | { type: 'any'; of: Condition[] }
  | { type: 'not'; condition: Condition }
  | { type: 'stat'; stat: string; atLeast?: number | undefined; atMost?: number | undefined }
  | { type: 'item'; item: string; atLeast: number }
  | { type: 'keyword'; keyword: string }
  | { type: 'visited'; section: string }
  /** The place the reader is in had never been visited in this game before they entered it. */
  | { type: 'firstVisit' }
  /** Nor in any earlier game. */
  | { type: 'firstVisitEver' }
  /** Reached in this run or in an earlier one. */
  | { type: 'endingReached'; ending: string }
  /** How many different endings have been reached across runs. */
  | { type: 'endingsReached'; atLeast: number }
  /** The ending reached most recently, in this run or in an earlier one. */
  | { type: 'lastEnding'; ending: string }
  | { type: 'secretDiscovered'; secret: string }
  | { type: 'day'; atLeast?: number | undefined; atMost?: number | undefined }
  | { type: 'timeSlot'; slot: string };

const bounded = (value: { atLeast?: number | undefined; atMost?: number | undefined }) =>
  value.atLeast !== undefined || value.atMost !== undefined;
const BOUNDS_MESSAGE = 'Give atLeast, atMost or both';

const condition: z.ZodType<Condition> = z.lazy(() =>
  z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('all'), of: z.array(condition).min(1) }),
    z.strictObject({ type: z.literal('any'), of: z.array(condition).min(1) }),
    z.strictObject({ type: z.literal('not'), condition }),
    z
      .strictObject({
        type: z.literal('stat'),
        stat: id,
        atLeast: integer.optional(),
        atMost: integer.optional(),
      })
      .refine(bounded, BOUNDS_MESSAGE),
    z.strictObject({ type: z.literal('item'), item: id, atLeast: positive.default(1) }),
    z.strictObject({ type: z.literal('keyword'), keyword: id }),
    z.strictObject({ type: z.literal('visited'), section: id }),
    z.strictObject({ type: z.literal('firstVisit') }),
    z.strictObject({ type: z.literal('firstVisitEver') }),
    z.strictObject({ type: z.literal('endingReached'), ending: id }),
    z.strictObject({ type: z.literal('endingsReached'), atLeast: positive }),
    z.strictObject({ type: z.literal('lastEnding'), ending: id }),
    z.strictObject({ type: z.literal('secretDiscovered'), secret: id }),
    z
      .strictObject({
        type: z.literal('day'),
        atLeast: positive.optional(),
        atMost: positive.optional(),
      })
      .refine(bounded, BOUNDS_MESSAGE),
    z.strictObject({ type: z.literal('timeSlot'), slot: id }),
  ]),
);

/**
 * A change to the state. With `when` it is applied only while the condition holds. All the
 * conditions of one list of effects (those of a choice, of an outcome or of `onEnter`) are looked
 * at before any of its effects is applied, so what an effect changes is not seen by the `when` of
 * the others of the same list; those that hold are then applied in the declared order. The list of
 * `onEnter` is a later one: it sees what the way taken has changed.
 *
 * `advanceTo` lets the time pass until a moment, the first slot of the day unless one is named. Time
 * never goes back: when that moment has come already, nothing happens.
 */
const when = condition.optional();
const effect = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('changeStat'), stat: id, by: integer, when }),
  z.strictObject({ type: z.literal('setStat'), stat: id, value: integer, when }),
  z.strictObject({ type: z.literal('addItem'), item: id, quantity: positive.default(1), when }),
  z.strictObject({ type: z.literal('removeItem'), item: id, quantity: positive.default(1), when }),
  z.strictObject({ type: z.literal('addKeyword'), keyword: id, when }),
  z.strictObject({ type: z.literal('removeKeyword'), keyword: id, when }),
  z.strictObject({ type: z.literal('discoverSecret'), secret: id, when }),
  z.strictObject({ type: z.literal('advanceTime'), slots: positive.max(1000).default(1), when }),
  z.strictObject({
    type: z.literal('advanceTo'),
    day: positive.max(10_000),
    slot: id.optional(),
    when,
  }),
]);

const effects = z.array(effect).default([]);

/** Where a check or a combat leads. */
const outcome = z.strictObject({ to: id, effects });

const choice = z.strictObject({
  id,
  textKey,
  to: id,
  /** While it is false the choice is not there: not seen, and not to be taken. */
  showWhen: condition.optional(),
  /** While it is false a choice that is there is closed. */
  when: condition.optional(),
  /** What the reader sees while `when` is false: a locked choice, or nothing. */
  ifLocked: z.enum(['show', 'hide']).default('show'),
  lockedTextKey: textKey.optional(),
  /** One of the groups the story declares: the choice is shown under its heading. */
  group: id.optional(),
  effects,
});

const check = z.discriminatedUnion('rule', [
  /** Succeeds when dice plus modifier do not exceed the stat. */
  z.strictObject({ rule: z.literal('roll-under'), dice, stat: id, modifier: integer.default(0) }),
  /** Succeeds when dice plus the optional stat reach the difficulty. */
  z.strictObject({
    rule: z.literal('roll-over'),
    dice,
    difficulty: integer,
    stat: id.optional(),
  }),
]);

/**
 * A picture inside the story package, with the text that stands for it: what is read aloud, and
 * what is shown when the picture cannot be. The file is directly in `images/`; `story-check` says
 * which types and sizes are accepted.
 */
const image = z.strictObject({
  src: z.string().regex(/^images\/[A-Za-z0-9][A-Za-z0-9._-]*$/, 'Not a file in images/'),
  altKey: textKey,
});
export type Picture = z.output<typeof image>;

/** Part of a section text, shown while its condition holds. */
const fragment = z.strictObject({ textKey, when: condition.optional() });

const sectionBase = {
  /** The chapter the section belongs to: given in every section of a book that has chapters. */
  chapter: id.optional(),
  /** A short name of the place, for a map of where the reader has been. */
  titleKey: textKey.optional(),
  /** A section has either one `textKey` or a `body` of fragments, shown in order. */
  textKey: textKey.optional(),
  body: z.array(fragment).min(1).optional(),
  /** One of the moods the story declares. */
  mood: id.optional(),
  /** The scene as the protagonist sees it, shown with the page. Best at 16:9. */
  image: image.optional(),
  /**
   * Effects of entering the section. On arriving, in this order: the effects of the way taken, what
   * a chapter that begins here does not carry is put back, the section counts as visited, these
   * effects, the thresholds (those of stats, then those of the calendar), then an ending ends the
   * game or a fight begins. The target of a threshold is entered when the reader goes on, not
   * before. Loading a saved game applies nothing again.
   */
  onEnter: effects,
};

const section = z.discriminatedUnion('type', [
  z.strictObject({ ...sectionBase, type: z.literal('choices'), choices: z.array(choice).min(1) }),
  z.strictObject({
    ...sectionBase,
    type: z.literal('check'),
    check,
    success: outcome,
    failure: outcome,
  }),
  z.strictObject({
    ...sectionBase,
    type: z.literal('combat'),
    enemy: z.strictObject({ nameKey: textKey, attack: integer, health: positive }),
    victory: outcome,
    defeat: outcome,
    flee: outcome.optional(),
  }),
  /** Asks the reader for the value of a variable. */
  z.strictObject({ ...sectionBase, type: z.literal('input'), variable: id, next: outcome }),
  z.strictObject({ ...sectionBase, type: z.literal('ending'), ending: id }),
]);

/**
 * Sends the reader to a section while a stat is in the range: energy at 0, no days left, alarm at
 * 10 or more.
 *
 * - Thresholds are looked at whenever a section is entered, the start one included, and after
 *   each combat round. The reader continues to the target from where they are.
 * - Every threshold that holds is served, one redirect at a time: stats in declaration order,
 *   then the thresholds of each stat in declaration order. Use ranges that do not overlap for
 *   thresholds that exclude each other.
 * - A threshold does not apply inside its own target section. Between two actions of the reader
 *   no section is redirected to twice, so sections that cannot put a stat right never loop.
 * - While its stat stays in the range a threshold applies again after the reader moves on: the
 *   target must end the story, or bring the stat out of the range on entry or with the reader's
 *   first action.
 * - A target must not be a combat: until the fight is over every round would send the reader away
 *   again, or another threshold would keep them from it, and the enemy would start afresh.
 *   `story-check` reports both faults.
 * - An ending reached through a redirect is final. An ending reached by the reader's own action
 *   gives way to a threshold that holds.
 * - On arriving at the defeat section of a combat, the thresholds of the health stat are skipped.
 * - In a book with chapters a threshold works only in the chapter of its target. One whose target
 *   is the start of a chapter after the first brings the reader into it: it works in all the
 *   chapters before, and not in the one it opens.
 */
const trigger = z
  .strictObject({ atLeast: integer.optional(), atMost: integer.optional(), to: id })
  .refine(bounded, BOUNDS_MESSAGE);

const stat = z
  .strictObject({
    nameKey: textKey,
    initial: integer,
    min: integer.default(0),
    max: integer.optional(),
    /** The sheet gives the value alone, not out of how many: for a maximum that means nothing. */
    hideMax: z.boolean().optional(),
    /** Not to be shown to the reader; conditions and effects use it like any other stat. */
    hidden: z.boolean().default(false),
    /** In the order they are served: the rules are on `trigger`. */
    triggers: z.array(trigger).default([]),
  })
  .refine((value) => value.max === undefined || value.max >= value.min, 'max is below min')
  .refine((value) => !value.hideMax || value.max !== undefined, 'hideMax without a max')
  .refine(
    (value) => value.initial >= value.min && value.initial <= (value.max ?? value.initial),
    'initial is out of bounds',
  );

/**
 * Sends the reader to a section once a moment of the calendar has come: the first slot of the day
 * unless one is named. It holds from then on, however many slots an effect skips.
 *
 * - Looked at when the thresholds of the stats are, after all of them, in the declared order, with
 *   the same rules about redirects, endings and chapters: see `trigger`.
 * - It is served once in a game, since time cannot be put back: it is spent when the reader is in
 *   its target while it holds, whether it sent them there or not. So it cannot loop, and it does
 *   nothing to a reader who is already there.
 */
const timeTrigger = z.strictObject({
  /** Saved games remember by it which thresholds have been served: do not rename it. */
  id,
  atLeast: z.strictObject({ day: positive, slot: id.optional() }),
  to: id,
});
export type TimeTrigger = z.output<typeof timeTrigger>;

/** Days split into a fixed number of slots; time only moves through `advanceTime` and `advanceTo`. */
const calendar = z.strictObject({
  slots: z.array(z.strictObject({ id, nameKey: textKey })).min(1),
  /**
   * What the days are called, from the first on, in place of their number. After the last name
   * comes the first again, as in a week.
   */
  dayNames: z.array(textKey).min(1).optional(),
  /**
   * The date of the first day, such as `1912-10-12`. Days are then shown by their date, without the
   * year; the names of `dayNames`, where given, take the place of those of the week.
   */
  startDate: z.iso.date().optional(),
  triggers: z.array(timeTrigger).default([]),
});

/**
 * A geographic map of the book, in place of the map of its sections. Only what the reader has
 * reached is ever shown: `chartOf` decides what. The picture is shown whole, so it must tell
 * nothing the reader has not found: the checker cannot see that.
 */
const mapPoint = z.strictObject({
  id,
  /** The short name of the place. */
  nameKey: textKey,
  /** Where it is in the picture, from the top left corner, in the units of its size. */
  x: z.number(),
  y: z.number(),
  /** The pages that are this place: the reader has been there once they have been in one. */
  sections: z.array(id).min(1),
});

/** A point of the picture, as `[x, y]` from the top left corner. */
const corner = z.tuple([z.number(), z.number()]);

/** A polygon by its corners, or a rectangle by its top left corner and its size. */
const areaShape = z
  .union([
    z.array(corner).min(3),
    z.strictObject({
      x: z.number(),
      y: z.number(),
      width: z.number().positive(),
      height: z.number().positive(),
    }),
  ])
  .refine((shape) => surfaceOf(cornersOf(shape)) > 0, 'The shape has no surface');

/**
 * A part of the picture, covered until the reader has been in one of its pages: what is in it is not
 * shown, and nothing is said of it.
 */
const mapArea = z.strictObject({
  id,
  /** The name of the room or of the region, when it has one to show. */
  nameKey: textKey.optional(),
  shape: areaShape,
  sections: z.array(id).min(1),
});

/** A way between two places, gone either way round. */
const mapWay = z.strictObject({
  between: z.tuple([id, id]),
  /** The points the drawing of the way goes through, from the first place to the second. */
  via: z.array(corner).min(1).optional(),
  /**
   * Shown as closed once the reader has been, in this game, on one of the pages that show it is,
   * and for as long as `while` holds, when given.
   */
  closed: z.strictObject({ seenIn: z.array(id).min(1), while: condition.optional() }).optional(),
});

const map = z.strictObject({
  /** The background, with its own size: the units the places are given in. */
  image: image.extend({ width: positive, height: positive }),
  points: z.array(mapPoint).min(1),
  ways: z.array(mapWay).default([]),
  /** Without them the whole picture is shown from the first opening. */
  areas: z.array(mapArea).min(1).optional(),
});
export type MapDefinition = z.output<typeof map>;

/**
 * How much of a stat or of an item is carried into a chapter: the value is lowered to the highest
 * of the steps it reaches, or to the least there can be (the `min` of the stat, none of the item)
 * when it reaches none. One step of 1 carries whether there is any: a debt becomes a yes or a no.
 */
const carriedStat = z.union([
  id,
  z.strictObject({ stat: id, steps: z.array(integer).min(1).max(1000) }),
]);
const carriedItem = z.union([
  id,
  z.strictObject({ item: id, steps: z.array(positive).min(1).max(1000) }),
]);

/**
 * What the reader takes into a chapter from those before it. Everything else is, there, as when a
 * game starts: stats at their `initial` value, no items, no keywords, no answers, the first moment
 * of the calendar. Fewer things, and fewer values of each, make the next chapter cheaper to check.
 */
const carries = z.strictObject({
  /** By name, whole; or with the steps their value is lowered to. */
  stats: z.array(carriedStat).default([]),
  items: z.array(carriedItem).default([]),
  keywords: z.array(id).default([]),
  variables: z.array(id).default([]),
  /** The day and its slot. */
  calendar: z.boolean().default(false),
  /**
   * Sections of chapters before, about which `visited` goes on answering here. Every chapter in
   * between carries them too.
   */
  visited: z.array(id).default([]),
});

/**
 * A part of the book that is entered once and never gone back to, in the order of the list: ways
 * lead to sections of the same chapter, or to the `start` of a later one. `carries` is what it takes
 * from the chapters before, whichever the reader comes from; the first has nothing to take.
 *
 * - `visited` asks about the sections of the chapter the reader is in, and about those it carries: it
 *   does not hold for any other. The places and the ways of the game are kept all the same, for the
 *   map.
 * - What lasts across games (endings, secrets, places ever visited) has nothing to do with chapters.
 * - Which thresholds work in a chapter is said on `trigger`; those of the calendar that have been
 *   served are forgotten with the chapter, where they cannot apply again.
 */
const chapter = z.strictObject({ id, titleKey: textKey, start: id, carries: carries.prefault({}) });
export type Chapter = z.output<typeof chapter>;

/** One round: each side rolls and adds its attack; the lower total takes damage. */
const combatRules = z.strictObject({
  attackStat: id,
  healthStat: id,
  dice,
  damageToEnemy: positive,
  damageToPlayer: positive,
});

const colour = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Not a colour like #1d5f74');

/**
 * The colours of the reader while a mood lasts: `paper` the page, `leaf` the panels, `ink` the text,
 * `soft` the secondary text, `way` choices and links, `mark` what has just happened, `rule` the
 * separators. `story-check` refuses those that leave a text hard to read.
 */
const palette = z.strictObject({
  paper: colour,
  leaf: colour,
  ink: colour,
  soft: colour,
  way: colour,
  mark: colour,
  rule: colour,
});
export type Palette = z.output<typeof palette>;

const theme = z.strictObject({
  light: palette,
  dark: palette,
  /** The face of the text of the page. */
  type: z.enum(['serif', 'sans']).default('serif'),
});
export type Theme = z.output<typeof theme>;

const genres = z
  .array(z.enum(GENRES))
  .min(1)
  .refine((list) => new Set(list).size === list.length, 'A genre is named twice');

/** Who the book is meant for: advice to whoever chooses it, never a lock. */
const audience = z.strictObject({ minAge: z.int().min(3).max(18) });
export type Audience = z.output<typeof audience>;

const soundList = z
  .array(z.string().refine((word) => word.trim() !== '', 'A sound says nothing'))
  .min(1);

/** Words of the texts shown larger or smaller than the others, written as they are in the texts. */
const sounds = z
  .strictObject({ big: soundList.optional(), small: soundList.optional() })
  .refine(
    ({ big = [], small = [] }) => !big.some((word) => small.includes(word)),
    'A sound is both big and small',
  );

export const storySchema = z.strictObject({
  formatVersion: z.literal(STORY_FORMAT_VERSION),
  id,
  baseLanguage: z.string().refine(isLanguageTag, 'Not a language tag'),
  titleKey: textKey,
  /** A few lines about the book, for a list of books. */
  descriptionKey: textKey.optional(),
  /** The picture of the book, for a list of books and its introduction. Best at 2:3. */
  cover: image.optional(),
  genres: genres.optional(),
  audience: audience.optional(),
  /**
   * `picture` asks to be shown for a reader who has only just learnt to read: a large picture above
   * short lines in large type, and large choices. Every section then has a picture.
   */
  layout: z.literal('picture').optional(),
  /**
   * `capitals` asks for the texts of the book to be shown in block capitals, which a child reads
   * first. The texts are written as usual.
   */
  letters: z.literal('capitals').optional(),
  sounds: sounds.optional(),
  /** How long one reading lasts, from the start to an ending. */
  readingMinutes: z.int().min(1).max(6000).optional(),
  /** The place the author gives the book in a list of books: see `docs/authoring.md`. */
  order: z.int().min(1).optional(),
  /** The day the book was published, such as `2026-12-31`. */
  published: z.iso.date().optional(),
  start: id,
  stats: z.record(statName, stat).default({}),
  /** `max` is the most that can be carried: what effects add beyond it is lost. */
  items: z.record(id, z.strictObject({ nameKey: textKey, max: positive.optional() })).default({}),
  keywords: z.array(id).default([]),
  /**
   * Text keys of the keywords the reader may see, such as on a character sheet, by keyword. The
   * others stay out of sight, and a locked choice never names any of them.
   */
  keywordNames: z.record(id, textKey).default({}),
  /**
   * Text the reader chooses, such as the name of the protagonist. With a `fallbackKey` they may
   * leave it empty, and the texts say those words instead for as long as there is no answer.
   */
  variables: z
    .record(
      id,
      z.strictObject({
        maxLength: positive.max(200).default(40),
        fallbackKey: textKey.optional(),
      }),
    )
    .default({}),
  /**
   * Headings for the choices of a page, shown in this order. Choices in no group come before them,
   * and a group with no choice to show is left out.
   */
  groups: z.array(z.strictObject({ id, titleKey: textKey })).default([]),
  /**
   * The chapters, in the order they are read. A book with none is one piece; in one that has them
   * every section names its own.
   */
  chapters: z.array(chapter).default([]),
  /** Names a section can use to describe its atmosphere. */
  moods: z.array(id).default([]),
  /** How the reader looks in a mood; a mood without a theme looks as usual. */
  themes: z.record(id, theme).default({}),
  /** Tells the reader how many endings they have still to find; otherwise nothing of them. */
  revealsEndingCount: z.boolean().default(false),
  endings: z.record(id, z.strictObject({ titleKey: textKey })),
  secrets: z.record(id, z.strictObject({ titleKey: textKey })).default({}),
  calendar: calendar.optional(),
  combat: combatRules.optional(),
  map: map.optional(),
  sections: z.record(id, section),
});

export const localeSchema = z.record(textKey, z.string());

export type Story = z.output<typeof storySchema>;
export type ChoiceGroup = Story['groups'][number];
export type Section = Story['sections'][string];
export type CombatSection = Extract<Section, { type: 'combat' }>;
export type Choice = z.output<typeof choice>;
export type Check = z.output<typeof check>;
export type Effect = z.output<typeof effect>;
export type Outcome = z.output<typeof outcome>;
export type StatDefinition = z.output<typeof stat>;
export type Locale = z.output<typeof localeSchema>;
