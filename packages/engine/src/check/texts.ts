/** The texts of each language against what the story asks for. */
import { isLanguageTag } from '../language';
import { toIssues } from '../parse';
import { OWN_WORDS } from '../own-words';
import { splitSounds } from '../sounds';
import { localeSchema, type Locale, type Story } from '../schema';
import { placeholderNames } from '../text';
import { finding, type CheckFinding } from './findings';

/** Nothing a reader could see: white space and invisible format characters only. */
const BLANK = /^[\s\p{Cf}]*$/u;

/** Every text key of the story, with the first place that uses it. */
export function keysOf(story: Story): Map<string, string> {
  const keys = new Map<string, string>();
  const use = (key: string | undefined, path: string) => {
    if (key !== undefined && !keys.has(key)) {
      keys.set(key, path);
    }
  };

  use(story.titleKey, 'titleKey');
  use(story.descriptionKey, 'descriptionKey');
  use(story.cover?.altKey, 'cover.altKey');
  use(story.map?.image.altKey, 'map.image.altKey');
  story.map?.points.forEach((point, i) => use(point.nameKey, `map.points.${i}.nameKey`));
  story.map?.areas?.forEach((area, i) => use(area.nameKey, `map.areas.${i}.nameKey`));
  for (const [name, key] of Object.entries(story.keywordNames)) {
    use(key, `keywordNames.${name}`);
  }
  for (const [name, stat] of Object.entries(story.stats)) {
    use(stat.nameKey, `stats.${name}.nameKey`);
  }
  for (const [name, item] of Object.entries(story.items)) {
    use(item.nameKey, `items.${name}.nameKey`);
  }
  for (const [name, ending] of Object.entries(story.endings)) {
    use(ending.titleKey, `endings.${name}.titleKey`);
  }
  for (const [name, secret] of Object.entries(story.secrets)) {
    use(secret.titleKey, `secrets.${name}.titleKey`);
  }
  story.calendar?.slots.forEach((slot, i) => use(slot.nameKey, `calendar.slots.${i}.nameKey`));
  story.chapters.forEach((chapter, i) => use(chapter.titleKey, `chapters.${i}.titleKey`));
  story.groups.forEach((group, i) => use(group.titleKey, `groups.${i}.titleKey`));
  for (const [name, section] of Object.entries(story.sections)) {
    const at = `sections.${name}`;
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
      use(section.enemy.nameKey, `${at}.enemy.nameKey`);
    }
  }
  return keys;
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

  const needed = story && keysOf(story);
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
      for (const name of placeholderNames(text)) {
        if (!Object.hasOwn(story.variables, name) && !own?.includes(name)) {
          findings.push(finding('undeclared-placeholder', key, { name }, language));
        }
      }
    }
  }
  return findings;
}
