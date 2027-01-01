/** The texts of each language against what the story asks for. */
import { isLanguageTag } from '../language';
import { toIssues } from '../parse';
import { OWN_WORDS } from '../own-words';
import { splitSounds } from '../sounds';
import { localeSchema, type Locale, type Story } from '../schema';
import { placeholderNames, STAT_PREFIX } from '../text';
import { finding, type CheckFinding } from './findings';

/** Nothing a reader could see: white space and invisible format characters only. */
const BLANK = /^[\s\p{Cf}]*$/u;

/** Text in braces meant to be a number of the game, however it is written. */
const MEANT_AS_STAT = /\{(\s*stat\s*:[^{}]*)\}/gi;

/** A place of the story that uses a text. */
interface Use {
  key: string;
  path: string;
  /** Whether the app puts the answers and the numbers of the game in it: see `textValues`. */
  filled: boolean;
}

function usesOf(story: Story): Use[] {
  const uses: Use[] = [];
  const add = (filled: boolean) => (key: string | undefined, path: string) => {
    if (key !== undefined) {
      uses.push({ key, path, filled });
    }
  };
  const use = add(true);
  const name = add(false);

  name(story.titleKey, 'titleKey');
  name(story.descriptionKey, 'descriptionKey');
  name(story.cover?.altKey, 'cover.altKey');
  use(story.map?.image.altKey, 'map.image.altKey');
  story.map?.points.forEach((point, i) => use(point.nameKey, `map.points.${i}.nameKey`));
  story.map?.areas?.forEach((area, i) => use(area.nameKey, `map.areas.${i}.nameKey`));
  for (const [keyword, key] of Object.entries(story.keywordNames)) {
    name(key, `keywordNames.${keyword}`);
  }
  for (const [stat, { nameKey }] of Object.entries(story.stats)) {
    name(nameKey, `stats.${stat}.nameKey`);
  }
  for (const [item, { nameKey }] of Object.entries(story.items)) {
    name(nameKey, `items.${item}.nameKey`);
  }
  for (const [variable, { fallbackKey }] of Object.entries(story.variables)) {
    name(fallbackKey, `variables.${variable}.fallbackKey`);
  }
  for (const [ending, { titleKey }] of Object.entries(story.endings)) {
    name(titleKey, `endings.${ending}.titleKey`);
  }
  for (const [secret, { titleKey }] of Object.entries(story.secrets)) {
    name(titleKey, `secrets.${secret}.titleKey`);
  }
  story.calendar?.slots.forEach((slot, i) => name(slot.nameKey, `calendar.slots.${i}.nameKey`));
  story.calendar?.dayNames?.forEach((key, i) => name(key, `calendar.dayNames.${i}`));
  story.chapters.forEach((chapter, i) => use(chapter.titleKey, `chapters.${i}.titleKey`));
  story.groups.forEach((group, i) => use(group.titleKey, `groups.${i}.titleKey`));
  for (const [id, section] of Object.entries(story.sections)) {
    const at = `sections.${id}`;
    use(section.titleKey, `${at}.titleKey`);
    use(section.textKey, `${at}.textKey`);
    use(section.image?.altKey, `${at}.image.altKey`);
    section.body?.forEach((fragment, i) => use(fragment.textKey, `${at}.body.${i}.textKey`));
    if (section.type === 'choices') {
      section.choices.forEach((choice, i) => {
        use(choice.textKey, `${at}.choices.${i}.textKey`);
        use(choice.lockedTextKey, `${at}.choices.${i}.lockedTextKey`);
      });
    } else if (section.type === 'combat') {
      name(section.enemy.nameKey, `${at}.enemy.nameKey`);
    }
  }
  return uses;
}

/** Every text key among some uses, with the first place that uses it. */
function firstUses(uses: readonly Use[]): Map<string, string> {
  const first = new Map<string, string>();
  for (const { key, path } of uses) {
    if (!first.has(key)) {
      first.set(key, path);
    }
  }
  return first;
}

/** Every text key of the story, with the first place that uses it. */
export const keysOf = (story: Story): Map<string, string> => firstUses(usesOf(story));

/** The stats whose value some text says. */
export const statsInTexts = (documents: Readonly<Record<string, unknown>>): Set<string> =>
  new Set(
    Object.values(documents).flatMap((document) => {
      const read = localeSchema.safeParse(document);
      return Object.values(read.success ? read.data : {}).flatMap((text) =>
        placeholderNames(text).flatMap((name) =>
          name.startsWith(STAT_PREFIX) ? [name.slice(STAT_PREFIX.length)] : [],
        ),
      );
    }),
  );

/** What is in braces in a text and looks as if the game should put something in its place. */
function namesIn(text: string): string[] {
  const names = placeholderNames(text);
  const meant = [...text.matchAll(MEANT_AS_STAT)].map((match) => match[1] as string);
  return [...new Set([...names, ...meant])];
}

/** A sound declared and made by no text of the book is a slip: a letter or a case. */
function soundFindings(story: Story, locales: [string, Locale][]): CheckFinding[] {
  const texts = locales.flatMap(([, locale]) => Object.values(locale));
  return (['big', 'small'] as const).flatMap((size) =>
    (story.sounds?.[size] ?? [])
      .filter(
        (word) =>
          !texts.some((text) => splitSounds(text, { [size]: [word] }).some((piece) => piece.size)),
      )
      .map((word) => finding('unused-sound', `sounds.${size}`, { word })),
  );
}

export function textFindings(
  documents: Readonly<Record<string, unknown>>,
  story: Story | null,
): CheckFinding[] {
  const findings: CheckFinding[] = [];
  const locales: [string, Locale][] = [];

  if (story && !Object.hasOwn(documents, story.baseLanguage)) {
    findings.push(finding('missing-base-locale', '', { language: story.baseLanguage }));
  }
  for (const language of Object.keys(documents).sort()) {
    if (!isLanguageTag(language)) {
      findings.push(finding('invalid-language', '', { language }, language));
    }
    const result = localeSchema.safeParse(documents[language]);
    if (result.success) {
      locales.push([language, result.data]);
    } else {
      for (const { path, message } of toIssues(result.error)) {
        findings.push(finding('invalid-locale', path, { message }, language));
      }
    }
  }

  if (story) {
    findings.push(...soundFindings(story, locales));
  }

  const uses = story && usesOf(story);
  const needed = uses && firstUses(uses);
  const unfilled = firstUses((uses ?? []).filter(({ filled }) => !filled));
  const known = (name: string) =>
    story !== null &&
    (name.startsWith(STAT_PREFIX)
      ? Object.hasOwn(story.stats, name.slice(STAT_PREFIX.length))
      : Object.hasOwn(story.variables, name));
  const everyKey = [...new Set(locales.flatMap(([, texts]) => Object.keys(texts)))].sort();
  for (const [language, texts] of locales) {
    for (const key of everyKey) {
      if (!Object.hasOwn(texts, key)) {
        const presentIn = locales.filter(([, other]) => Object.hasOwn(other, key));
        const names = presentIn.map(([name]) => name).join(', ');
        findings.push(finding('key-set-mismatch', key, { presentIn: names }, language));
      }
    }
    for (const [key, text] of Object.entries(texts)) {
      if (BLANK.test(text)) {
        findings.push(finding('blank-text', key, {}, language));
      }
    }
    if (!story || !needed) {
      continue;
    }
    for (const [key, usedAt] of needed) {
      if (!Object.hasOwn(texts, key)) {
        findings.push(finding('missing-text-key', key, { usedAt }, language));
      }
    }
    for (const [key, text] of Object.entries(texts)) {
      const own = Object.hasOwn(OWN_WORDS, key) ? OWN_WORDS[key] : undefined;
      if (!needed.has(key) && !own) {
        findings.push(finding('unused-text-key', key, {}, language));
      }
      // The words of the app have gaps of their own, and nothing else is put in them.
      const usedAt = own ? key : unfilled.get(key);
      for (const name of namesIn(text)) {
        if (own?.includes(name)) {
          continue;
        }
        if (!known(name)) {
          findings.push(finding('undeclared-placeholder', key, { name }, language));
        } else if (usedAt !== undefined) {
          findings.push(finding('placeholder-not-filled', key, { name, usedAt }, language));
        }
      }
    }
  }
  return findings;
}
