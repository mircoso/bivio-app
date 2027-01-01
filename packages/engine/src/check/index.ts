/** Static checks of a book, for authors and applications. It reads data only, never files. */
import { toIssues, unsupportedVersion } from '../parse';
import { findReferenceIssues } from '../references';
import { storySchema, type Section, type Story } from '../schema';
import { carriedFindings, stepFindings } from './carried';
import type { TextCondition } from './abstraction';
import { choiceFindings } from './choices';
import { declarationFindings } from './declarations';
import {
  DEFAULT_MAX_STATES,
  explore,
  lookForTexts,
  MOST_STATES,
  type ChapterExploration,
  type ExplorationResult,
} from './explore';
import { finding, type CheckFinding } from './findings';
import { graphFindings } from './graph';
import { imageFindings, type PictureSize } from './images';
import { lettersFindings, layoutFindings } from './layout';
import { lengthsOf, readingTime, type Lengths, type Reading } from './reading';
import { hiddenAreaFindings, mapFindings, mapPictureFindings } from './map';
import {
  conditionalTexts,
  nothingExercised,
  playAtRandom,
  playWalkthroughs,
  type Exercised,
  type Page,
} from './play';
import type { Span } from './search';
import { statsInTexts, textFindings } from './texts';
import { themeFindings } from './themes';
import { triggerFindings } from './triggers';
import { conditionsOf } from './walk';

export interface BookSource {
  /** Parsed content of `story.json`. */
  story: unknown;
  /** Parsed content of each `locales/<language>.json`, by language. */
  locales: Readonly<Record<string, unknown>>;
  /**
   * The size in bytes of every file in the images folder of the book, by path from the book, such
   * as `images/cover.svg`. Without it the pictures are not looked for.
   */
  files?: Readonly<Record<string, number>>;
  /**
   * The measures of the pictures that have been read, by path as above; null for one whose measures
   * cannot be told. Those of the geographic map are compared with what the story says.
   */
  pictureSizes?: Readonly<Record<string, PictureSize | null>>;
  /** Parsed content of `walkthroughs.json`, when the book has one. */
  walkthroughs?: unknown;
}

export { IMAGE_EXTENSIONS, MAX_IMAGE_BYTES, MAX_TOTAL_IMAGE_BYTES } from './images';
export {
  BEGINNER_LABEL_CHARS,
  BEGINNER_LINE_CHARS,
  BEGINNER_PAGE_CHARS,
  BEGINNER_WORD_LETTERS,
} from './layout';
export type { Length, Lengths, Reading, Spread } from './reading';
export type { Span } from './search';
export type { PictureSize } from './images';

function intervalFindings(story: Story): CheckFinding[] {
  const ranges = [
    ...conditionsOf(story).flatMap(({ condition, path }) =>
      condition.type === 'stat' || condition.type === 'day' ? [{ ...condition, path }] : [],
    ),
    ...Object.entries(story.stats).flatMap(([name, stat]) =>
      stat.triggers.map((trigger, i) => ({ ...trigger, path: `stats.${name}.triggers.${i}` })),
    ),
  ];
  return ranges.flatMap(({ atLeast, atMost, path }) =>
    atLeast !== undefined && atMost !== undefined && atLeast > atMost
      ? [
          finding('impossible-interval', path, {
            atLeast: String(atLeast),
            atMost: String(atMost),
          }),
        ]
      : [],
  );
}

/** Conditions asking for more of an item than can ever be carried. */
function quantityFindings(story: Story): CheckFinding[] {
  return conditionsOf(story).flatMap(({ condition, path }) => {
    if (condition.type !== 'item') {
      return [];
    }
    const { item, atLeast } = condition;
    const max = Object.hasOwn(story.items, item) ? story.items[item]?.max : undefined;
    return max !== undefined && atLeast > max
      ? [
          finding('impossible-quantity', path, {
            item,
            atLeast: String(atLeast),
            max: String(max),
          }),
        ]
      : [];
  });
}

export interface CheckOptions {
  /** How many states the exploration may look at before it gives up and says so. */
  maxStates?: number;
  /**
   * How many games to play at random. Left out, none are played unless the exploration is
   * incomplete.
   */
  randomGames?: number;
  /** Which games are played at random. */
  seed?: number;
}

/** How much of a part of a book has been played. */
export interface Count {
  done: number;
  total: number;
}

/** What walkthroughs and random games have gone through, of a book or of a chapter. */
export interface Coverage {
  sections: Count;
  choices: Count;
  endings: Count;
}

export interface ChapterReport extends ChapterExploration {
  coverage: Coverage | null;
}

export interface Review {
  findings: CheckFinding[];
  /** What was done to find them: null when the story could not be played. */
  report: {
    /** The different states looked at, without the stats followed by themselves. */
    states: number;
    /** The same states, each counted once for every combination of those stats seen there. */
    counted: number;
    /** Allowed in the book or, for a book in chapters, in each of them: of the first kind. */
    maxStates: number;
    complete: boolean;
    walkthroughs: { passed: number; total: number } | null;
    random: { games: number; seed: number } | null;
    /**
     * What walkthroughs and random games have gone through: null when there were none of either.
     * Having been played says nothing of the games that were not.
     */
    coverage: Coverage | null;
    /** The same chapter by chapter, for a book that has them. */
    chapters: ChapterReport[] | null;
    /** What a reading comes to, from the walkthroughs: null when there are none to go by. */
    reading: Reading | null;
    /** How long games played at random are: null when none was played. */
    lengths: Lengths | null;
    /**
     * The texts shown only under a condition: how many there are, and of how many it is not known
     * whether any game shows them.
     */
    texts: { unknown: number; total: number };
    /**
     * By section, what each stat is worth on its page, as long as a rule there or ahead asks about
     * it. Of a part not explored whole, it is what was seen.
     */
    stats: Record<string, Record<string, Span>>;
  } | null;
}

/** Games played at random when the exploration is incomplete and no number is asked for. */
const DEFAULT_RANDOM_GAMES = 1000;

/** Games played at random to see how long they are and which texts they read, in any case. */
const MEASURED_GAMES = 300;

/** How much of the sections that are `among` those asked for has been played. */
function coverageOf(
  story: Story,
  exercised: Exercised,
  among: (section: Section) => boolean = () => true,
): Coverage {
  const sections = Object.entries(story.sections).filter(([, section]) => among(section));
  const names = new Set(sections.map(([name]) => name));
  const choices = sections.flatMap(([name, section]) =>
    section.type === 'choices' ? section.choices.map(({ id }) => `${name}.${id}`) : [],
  );
  const endings = sections.flatMap(([, section]) =>
    section.type === 'ending' ? [section.ending] : [],
  );
  const count = (all: ReadonlySet<string>, done: ReadonlySet<string>): Count => ({
    done: [...all].filter((name) => done.has(name)).length,
    total: all.size,
  });
  return {
    sections: count(names, exercised.sections),
    choices: count(new Set(choices), exercised.choices),
    endings: count(new Set(endings), exercised.endings),
  };
}

interface Played extends Review {
  /** The text keys read along each walkthrough. */
  read: string[][];
  /** The pages of each game played at random to its end. */
  random: Page[][];
}

const sectionOf = ({ location }: CheckFinding) => location.path.slice('sections.'.length);

/**
 * What the links and the conditions make one fear, as far as playing the book does not show the
 * contrary, along with what playing it found: each thing once.
 */
function provenFindings(
  feared: readonly CheckFinding[],
  explored: ExplorationResult,
): CheckFinding[] {
  const { seen, known, entered, ends, stuck } = explored;
  const kept = feared.flatMap((found): CheckFinding[] => {
    const section = sectionOf(found);
    switch (found.code) {
      case 'no-way-to-ending':
        return !known(section) || (entered.has(section) && !ends.has(section)) ? [found] : [];
      case 'no-open-choice':
      case 'open-choice-unverified':
        if (!seen(section)) {
          return [found];
        }
        return stuck.has(section) ? [finding('no-open-choice', found.location.path)] : [];
      default:
        return [found];
    }
  });
  const told = new Set(
    kept.flatMap((found) => (found.code === 'no-way-to-ending' ? [sectionOf(found)] : [])),
  );
  const isNew = (found: CheckFinding) =>
    !(
      (found.code === 'soft-lock' || found.code === 'section-never-entered') &&
      told.has(sectionOf(found))
    );
  return [...kept, ...explored.findings.filter(isNew)];
}

/**
 * The texts that no game shows. What was read in some game needs no proof; for the others, if all
 * the rest is known, every state is looked at again, telling apart also what they ask about.
 */
function textsNeverRead(
  story: Story,
  explored: ExplorationResult,
  read: ReadonlySet<string>,
  maxStates: number,
): { findings: CheckFinding[]; unknown: number; total: number } {
  const all = conditionalTexts(story);
  const open = all.filter(({ section, place }) => !read.has(`${section}.${place}`));
  // Of a page never reached it has been said already.
  const wanted = open.filter(({ section }) => explored.entered.has(section));
  const again =
    explored.complete && wanted.length > 0
      ? lookForTexts(story, maxStates, wanted satisfies TextCondition[])
      : null;
  const findings: CheckFinding[] = [];
  let unknown = again
    ? 0
    : open.filter(({ section }) => !explored.seen(section) || explored.entered.has(section)).length;
  wanted.forEach(({ section, place }, i) => {
    if (again && !again.read.has(i)) {
      if (again.complete) {
        findings.push(finding('text-never-read', `sections.${section}.body.${place}`));
      } else {
        unknown += 1;
      }
    }
  });
  for (const [name, section] of Object.entries(story.sections)) {
    if (section.type === 'choices' && explored.seen(name) && explored.entered.has(name)) {
      section.choices.forEach(({ id, lockedTextKey }, i) => {
        if (lockedTextKey !== undefined && !explored.shut.has(`${name}.${id}`)) {
          const path = `sections.${name}.choices.${i}.lockedTextKey`;
          findings.push(finding('text-never-read', path, { locked: 'true' }));
        }
      });
    }
  }
  return { findings, unknown, total: all.length };
}

function review(
  story: Story,
  locales: BookSource['locales'],
  walkthroughs: unknown,
  options: CheckOptions,
): Played {
  const { seed = 1 } = options;
  const maxStates = Math.min(options.maxStates ?? DEFAULT_MAX_STATES, MOST_STATES);
  const references = findReferenceIssues(story).map(({ code, path, details }) =>
    finding(code, path, details),
  );
  const graph = graphFindings(story);
  const choices = choiceFindings(story);
  const declared = [
    ...references,
    ...intervalFindings(story),
    ...quantityFindings(story),
    ...stepFindings(story),
    ...triggerFindings(story),
    ...declarationFindings(story, statsInTexts(locales)),
    ...themeFindings(story),
    ...mapFindings(story),
  ];
  const unentered = (found: readonly CheckFinding[]) =>
    new Set(
      found.flatMap(({ code, location, details }) => {
        if (code === 'unreachable-section' || code === 'section-never-entered') {
          return [location.path.slice('sections.'.length)];
        }
        // Nothing is said of the pages of such a chapter one by one.
        return code === 'chapter-never-entered'
          ? Object.keys(story.sections).filter(
              (name) => story.sections[name]?.chapter === details.chapter,
            )
          : [];
      }),
    );
  // A story with broken references cannot be played.
  if (references.length > 0) {
    return { findings: [...declared, ...graph, ...choices], report: null, read: [], random: [] };
  }

  const unreachable = graph.filter(({ code }) => code === 'unreachable-section');
  const explored = explore(story, maxStates, new Set(unreachable.map(sectionOf)));
  const findings = [...declared, ...provenFindings([...graph, ...choices], explored)];
  const exercised = nothingExercised();
  const walked =
    walkthroughs === undefined ? null : playWalkthroughs(story, walkthroughs, exercised);
  const games = options.randomGames ?? (explored.complete ? 0 : DEFAULT_RANDOM_GAMES);
  const random = games > 0 ? playAtRandom(story, games, seed, exercised) : null;
  // What these others show counts for the texts and the lengths: it is not asked of an author that
  // random games go through a book that has been explored whole.
  const aside = nothingExercised();
  const measured =
    random ??
    (options.randomGames === undefined ? playAtRandom(story, MEASURED_GAMES, seed, aside) : null);
  const readSomewhere = new Set([...exercised.texts, ...aside.texts]);
  const texts = textsNeverRead(story, explored, readSomewhere, maxStates);
  const locked = new Set(
    explored.findings.flatMap((f) => (f.code === 'soft-lock' ? [f.location.path] : [])),
  );
  const played = walked !== null || games > 0;

  return {
    read: walked?.read ?? [],
    random: measured?.read ?? [],
    findings: [
      ...findings,
      ...texts.findings,
      ...hiddenAreaFindings(story, unentered([...graph, ...explored.findings])),
      ...(random?.findings ?? []).filter((found) => !locked.has(found.location.path)),
      ...(walked?.findings ?? []),
    ],
    report: {
      states: explored.states,
      counted: explored.counted,
      maxStates,
      complete: explored.complete,
      walkthroughs: walked && { passed: walked.passed, total: walked.total },
      random: games > 0 ? { games, seed } : null,
      reading: null,
      lengths: null,
      texts: { unknown: texts.unknown, total: texts.total },
      stats: Object.fromEntries(
        [...explored.spans].map(([section, spans]) => [section, Object.fromEntries(spans)]),
      ),
      coverage: played
        ? {
            ...coverageOf(story, exercised),
            endings: { done: exercised.endings.size, total: Object.keys(story.endings).length },
          }
        : null,
      chapters:
        explored.chapters?.map((chapter) => ({
          ...chapter,
          coverage: played
            ? coverageOf(story, exercised, (section) => section.chapter === chapter.id)
            : null,
        })) ?? null,
    },
  };
}

/**
 * Every problem of a book, and what was done to find them. A story that does not follow the schema
 * is reported as such, and its other checks wait until it does.
 */
export function reviewStory(
  { story, locales, files, pictureSizes, walkthroughs }: BookSource,
  options: CheckOptions = {},
): Review {
  const version = unsupportedVersion(story);
  if (version !== null) {
    const details = { version: String(version) };
    return {
      findings: [
        finding('unsupported-format-version', 'formatVersion', details),
        ...textFindings(locales, null),
      ],
      report: null,
    };
  }

  const parsed = storySchema.safeParse(story);
  if (!parsed.success) {
    return {
      findings: [
        ...toIssues(parsed.error).map(({ path, message }) =>
          finding('invalid-story', path, { message }),
        ),
        ...textFindings(locales, null),
      ],
      report: null,
    };
  }
  const reviewed = review(parsed.data, locales, walkthroughs, options);
  const time = readingTime(parsed.data, locales, reviewed.read);
  return {
    findings: [
      ...reviewed.findings,
      ...(reviewed.report ? carriedFindings(parsed.data, locales) : []),
      ...(files ? imageFindings(parsed.data, files) : []),
      ...(pictureSizes ? mapPictureFindings(parsed.data, pictureSizes) : []),
      ...layoutFindings(parsed.data, locales),
      ...lettersFindings(parsed.data, locales),
      ...time.findings,
      ...textFindings(locales, parsed.data),
    ],
    report: reviewed.report && {
      ...reviewed.report,
      reading: time.reading,
      lengths: lengthsOf(parsed.data, locales, reviewed.random),
    },
  };
}

/** Every problem of a book: see `reviewStory`. */
export function checkStory(source: BookSource, options: CheckOptions = {}): CheckFinding[] {
  return reviewStory(source, options).findings;
}

/**
 * A book that does not say from what age it is, is treated as one for adults. Whoever publishes it
 * is told; the check of a story does not ask, as it asks nothing of the other details.
 */
export function audienceFindings(story: unknown): CheckFinding[] {
  const parsed = storySchema.safeParse(story);
  return parsed.success && !parsed.data.audience ? [finding('no-audience', 'audience.minAge')] : [];
}

export { MOST_STATES } from './explore';
export { duplicateKeyFindings, findDuplicateKeys } from './duplicates';
export type { Multiplier, Thing } from './entries';
export type { CheckCode, CheckFinding, CheckLevel, CheckLocation } from './findings';
