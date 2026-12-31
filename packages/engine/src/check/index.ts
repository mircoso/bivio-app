/** Static checks of a book, for authors and applications. It reads data only, never files. */
import { toIssues, unsupportedVersion } from '../parse';
import { findReferenceIssues } from '../references';
import { storySchema, type Section, type Story } from '../schema';
import { carriedFindings, stepFindings } from './carried';
import { choiceFindings } from './choices';
import { declarationFindings } from './declarations';
import { DEFAULT_MAX_STATES, explore, type ChapterExploration } from './explore';
import { finding, type CheckFinding } from './findings';
import { graphFindings } from './graph';
import { imageFindings, type PictureSize } from './images';
import { lettersFindings, layoutFindings } from './layout';
import { readingTime, type Reading } from './reading';
import { hiddenAreaFindings, mapFindings, mapPictureFindings } from './map';
import { nothingExercised, playAtRandom, playWalkthroughs, type Exercised } from './play';
import { textFindings } from './texts';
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
export type { Reading } from './reading';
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
    states: number;
    /** Allowed in the book or, for a book in chapters, in each of them. */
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
  } | null;
}

/** Games played at random when the exploration is incomplete and no number is asked for. */
const DEFAULT_RANDOM_GAMES = 1000;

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
}

function review(story: Story, walkthroughs: unknown, options: CheckOptions): Played {
  const { maxStates = DEFAULT_MAX_STATES, seed = 1 } = options;
  const references = findReferenceIssues(story).map(({ code, path, details }) =>
    finding(code, path, details),
  );
  const graph = graphFindings(story);
  const findings = [
    ...references,
    ...intervalFindings(story),
    ...quantityFindings(story),
    ...stepFindings(story),
    ...graph,
    ...choiceFindings(story),
    ...triggerFindings(story),
    ...declarationFindings(story),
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
    return { findings, report: null, read: [] };
  }

  const reported = new Set(graph.map((found) => found.location.path.slice('sections.'.length)));
  const explored = explore(story, maxStates, reported);
  const exercised = nothingExercised();
  const walked =
    walkthroughs === undefined ? null : playWalkthroughs(story, walkthroughs, exercised);
  const games = options.randomGames ?? (explored.complete ? 0 : DEFAULT_RANDOM_GAMES);
  const stuck = games > 0 ? playAtRandom(story, games, seed, exercised) : [];
  const locked = new Set(
    explored.findings.flatMap((f) => (f.code === 'soft-lock' ? [f.location.path] : [])),
  );
  const played = walked !== null || games > 0;

  return {
    read: walked?.read ?? [],
    findings: [
      ...findings,
      ...explored.findings,
      ...hiddenAreaFindings(story, unentered([...graph, ...explored.findings])),
      ...stuck.filter((found) => !locked.has(found.location.path)),
      ...(walked?.findings ?? []),
    ],
    report: {
      states: explored.states,
      maxStates,
      complete: explored.complete,
      walkthroughs: walked && { passed: walked.passed, total: walked.total },
      random: games > 0 ? { games, seed } : null,
      reading: null,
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
  const reviewed = review(parsed.data, walkthroughs, options);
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
    report: reviewed.report && { ...reviewed.report, reading: time.reading },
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

export { duplicateKeyFindings, findDuplicateKeys } from './duplicates';
export type { Multiplier, Thing } from './entries';
export type { CheckCode, CheckFinding, CheckLevel, CheckLocation } from './findings';
