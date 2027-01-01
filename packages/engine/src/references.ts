/** Checks that every name used by a story is declared, and that declared names are unique. */
import { carriedIn } from './chapters';
import { exitsOf } from './check/walk';
import type { Issue } from './errors';
import type { Chapter, Condition, Effect, Outcome, Section, Story } from './schema';

type Path = (string | number)[];
type ReferenceCode =
  | 'broken-reference'
  | 'duplicate-name'
  | 'section-text'
  | 'missing-declaration'
  | 'section-without-chapter'
  | 'chapter-start'
  | 'chapter-way-back'
  | 'chapter-side-entry'
  | 'first-chapter-carries'
  | 'visited-not-before'
  | 'visited-not-carried-through';

export interface ReferenceProblem extends Issue {
  code: ReferenceCode;
  details: Record<string, string>;
}

type Report = (
  path: Path,
  code: ReferenceCode,
  details: Record<string, string>,
  message: string,
) => void;
type Kind =
  | 'section'
  | 'stat'
  | 'item'
  | 'keyword'
  | 'variable'
  | 'mood'
  | 'ending'
  | 'secret'
  | 'time slot'
  | 'group'
  | 'point'
  | 'chapter';

export function findReferenceIssues(story: Story): ReferenceProblem[] {
  const issues: ReferenceProblem[] = [];
  const report: Report = (path, code, details, message) =>
    issues.push({ path: path.join('.'), code, details, message });

  const declared: Record<Kind, Set<string>> = {
    section: new Set(Object.keys(story.sections)),
    stat: new Set(Object.keys(story.stats)),
    item: new Set(Object.keys(story.items)),
    keyword: new Set(story.keywords),
    variable: new Set(Object.keys(story.variables)),
    mood: new Set(story.moods),
    ending: new Set(Object.keys(story.endings)),
    secret: new Set(Object.keys(story.secrets)),
    'time slot': new Set(story.calendar?.slots.map((slot) => slot.id)),
    group: new Set(story.groups.map((group) => group.id)),
    point: new Set(story.map?.points.map((point) => point.id)),
    chapter: new Set(story.chapters.map((chapter) => chapter.id)),
  };

  const need = (kind: Kind, name: string, path: Path) => {
    if (!declared[kind].has(name)) {
      report(path, 'broken-reference', { kind, name }, `Unknown ${kind} "${name}"`);
    }
  };

  const needCalendar = (path: Path) => {
    if (!story.calendar) {
      report(path, 'missing-declaration', { kind: 'calendar' }, 'The story declares no calendar');
    }
  };

  const unique = (names: string[], path: (index: number) => Path) => {
    names.forEach((name, index) => {
      if (names.indexOf(name) !== index) {
        report(path(index), 'duplicate-name', { name }, `Duplicated name "${name}"`);
      }
    });
  };

  const checkCondition = (condition: Condition, path: Path): void => {
    switch (condition.type) {
      case 'all':
      case 'any':
        condition.of.forEach((inner, i) => checkCondition(inner, [...path, 'of', i]));
        return;
      case 'not':
        checkCondition(condition.condition, [...path, 'condition']);
        return;
      case 'stat':
        need('stat', condition.stat, [...path, 'stat']);
        return;
      case 'item':
        need('item', condition.item, [...path, 'item']);
        return;
      case 'keyword':
        need('keyword', condition.keyword, [...path, 'keyword']);
        return;
      case 'visited':
        need('section', condition.section, [...path, 'section']);
        return;
      case 'endingReached':
      case 'lastEnding':
        need('ending', condition.ending, [...path, 'ending']);
        return;
      case 'secretDiscovered':
        need('secret', condition.secret, [...path, 'secret']);
        return;
      case 'day':
        needCalendar(path);
        return;
      case 'timeSlot':
        if (story.calendar) {
          need('time slot', condition.slot, [...path, 'slot']);
        } else {
          needCalendar(path);
        }
        return;
      case 'endingsReached':
        return;
    }
  };

  const checkEffects = (effects: Effect[], path: Path) => {
    effects.forEach((effect, i) => {
      const at = [...path, i];
      if (effect.when) {
        checkCondition(effect.when, [...at, 'when']);
      }
      switch (effect.type) {
        case 'changeStat':
        case 'setStat':
          need('stat', effect.stat, [...at, 'stat']);
          return;
        case 'addItem':
        case 'removeItem':
          need('item', effect.item, [...at, 'item']);
          return;
        case 'addKeyword':
        case 'removeKeyword':
          need('keyword', effect.keyword, [...at, 'keyword']);
          return;
        case 'discoverSecret':
          need('secret', effect.secret, [...at, 'secret']);
          return;
        case 'advanceTime':
          needCalendar(at);
          return;
        case 'advanceTo':
          if (!story.calendar) {
            needCalendar(at);
          } else if (effect.slot !== undefined) {
            need('time slot', effect.slot, [...at, 'slot']);
          }
          return;
      }
    });
  };

  const checkOutcome = (outcome: Outcome, path: Path) => {
    need('section', outcome.to, [...path, 'to']);
    checkEffects(outcome.effects, [...path, 'effects']);
  };

  const checkSection = (section: Section, path: Path) => {
    if ((section.textKey === undefined) === (section.body === undefined)) {
      report(path, 'section-text', {}, 'Give either textKey or body');
    }
    section.body?.forEach((fragment, i) => {
      if (fragment.when) {
        checkCondition(fragment.when, [...path, 'body', i, 'when']);
      }
    });
    if (section.mood !== undefined) {
      need('mood', section.mood, [...path, 'mood']);
    }
    checkEffects(section.onEnter, [...path, 'onEnter']);
    switch (section.type) {
      case 'choices':
        unique(
          section.choices.map((choice) => choice.id),
          (i) => [...path, 'choices', i, 'id'],
        );
        section.choices.forEach((choice, i) => {
          const at = [...path, 'choices', i];
          need('section', choice.to, [...at, 'to']);
          if (choice.showWhen) {
            checkCondition(choice.showWhen, [...at, 'showWhen']);
          }
          if (choice.when) {
            checkCondition(choice.when, [...at, 'when']);
          }
          checkEffects(choice.effects, [...at, 'effects']);
          if (choice.group !== undefined) {
            need('group', choice.group, [...at, 'group']);
          }
        });
        return;
      case 'check':
        if (section.check.stat !== undefined) {
          need('stat', section.check.stat, [...path, 'check', 'stat']);
        }
        checkOutcome(section.success, [...path, 'success']);
        checkOutcome(section.failure, [...path, 'failure']);
        return;
      case 'combat':
        if (!story.combat) {
          const details = { kind: 'combat rules' };
          report(path, 'missing-declaration', details, 'The story declares no combat rules');
        }
        checkOutcome(section.victory, [...path, 'victory']);
        checkOutcome(section.defeat, [...path, 'defeat']);
        if (section.flee) {
          checkOutcome(section.flee, [...path, 'flee']);
        }
        return;
      case 'input':
        need('variable', section.variable, [...path, 'variable']);
        checkOutcome(section.next, [...path, 'next']);
        return;
      case 'ending':
        need('ending', section.ending, [...path, 'ending']);
        return;
    }
  };

  const checkCarries = (carries: Chapter['carries'], path: Path) => {
    for (const [kind, list] of [
      ['stat', carries.stats],
      ['item', carries.items],
    ] as const) {
      const names = list.flatMap((carried) => [...carriedIn([carried]).keys()]);
      names.forEach((name, i) => need(kind, name, [...path, `${kind}s`, i]));
      unique(names, (i) => [...path, `${kind}s`, i]);
    }
    for (const kind of ['keyword', 'variable'] as const) {
      const names = carries[`${kind}s`];
      unique(names, (i) => [...path, `${kind}s`, i]);
      names.forEach((name, i) => need(kind, name, [...path, `${kind}s`, i]));
    }
    if (carries.calendar) {
      needCalendar([...path, 'calendar']);
    }
  };

  /** The visits a chapter carries are to sections left for good, and come through every chapter. */
  const checkVisits = (index: number, path: Path) => {
    const { id, carries } = story.chapters[index] as Chapter;
    unique(carries.visited, (i) => [...path, i]);
    carries.visited.forEach((name, i) => {
      const at = [...path, i];
      need('section', name, at);
      const home = Object.hasOwn(story.sections, name) ? story.sections[name]?.chapter : undefined;
      const from = story.chapters.findIndex((chapter) => chapter.id === home);
      if (from < 0) {
        return;
      }
      const details = { section: name, chapter: id };
      if (from >= index) {
        const message = `"${name}" is not in a chapter before "${id}"`;
        report(at, 'visited-not-before', details, message);
        return;
      }
      const gap = story.chapters
        .slice(from + 1, index)
        .find((chapter) => !chapter.carries.visited.includes(name));
      if (gap) {
        const message = `The chapter "${gap.id}", in between, must carry "${name}" too`;
        report(at, 'visited-not-carried-through', { ...details, missing: gap.id }, message);
      }
    });
  };

  /** Where chapters begin, and that ways only lead on, to where they begin. */
  const checkChapters = () => {
    const { chapters } = story;
    const place = new Map(chapters.map((chapter, i) => [chapter.id, i]));
    unique(
      chapters.map((chapter) => chapter.id),
      (i) => ['chapters', i, 'id'],
    );
    chapters.forEach(({ id, start, carries }, i) => {
      const path = ['chapters', i];
      need('section', start, [...path, 'start']);
      const section = Object.hasOwn(story.sections, start) ? story.sections[start] : undefined;
      if (section && (section.chapter !== id || (i === 0 && start !== story.start))) {
        const details = { chapter: id, start };
        const message =
          section.chapter === id
            ? 'The first chapter must start where the book does'
            : `"${start}" is not in the chapter "${id}"`;
        report([...path, 'start'], 'chapter-start', details, message);
      }
      checkCarries(carries, [...path, 'carries']);
      checkVisits(i, [...path, 'carries', 'visited']);
      const { calendar, ...lists } = carries;
      if (i === 0 && (calendar || Object.values(lists).some((list) => list.length > 0))) {
        const message = 'Nothing comes before the first chapter';
        report([...path, 'carries'], 'first-chapter-carries', { chapter: id }, message);
      }
    });

    for (const [name, section] of Object.entries(story.sections)) {
      if (section.chapter !== undefined) {
        need('chapter', section.chapter, ['sections', name, 'chapter']);
      } else if (chapters.length > 0) {
        report(['sections', name], 'section-without-chapter', {}, 'Name the chapter it is in');
      }
      const from = place.get(section.chapter ?? '');
      for (const { path, to } of exitsOf(name, section)) {
        const target = Object.hasOwn(story.sections, to) ? story.sections[to]?.chapter : undefined;
        const reached = place.get(target ?? '');
        if (target === undefined || from === undefined || reached === undefined) {
          continue;
        }
        const { start } = chapters[reached] as Chapter;
        if (reached < from) {
          const message = `"${to}" is in "${target}", a chapter already left`;
          report([path, 'to'], 'chapter-way-back', { to, chapter: target }, message);
        } else if (reached > from && to !== start) {
          const message = `The chapter "${target}" is entered through "${start}" only`;
          report([path, 'to'], 'chapter-side-entry', { to, chapter: target, start }, message);
        }
      }
    }
  };

  need('section', story.start, ['start']);
  const { points = [], ways = [] } = story.map ?? {};
  unique(
    points.map((point) => point.id),
    (i) => ['map', 'points', i, 'id'],
  );
  points.forEach((point, i) => {
    point.sections.forEach((name, j) => need('section', name, ['map', 'points', i, 'sections', j]));
  });
  const areas = story.map?.areas ?? [];
  unique(
    areas.map((area) => area.id),
    (i) => ['map', 'areas', i, 'id'],
  );
  areas.forEach((area, i) => {
    area.sections.forEach((name, j) => need('section', name, ['map', 'areas', i, 'sections', j]));
  });
  ways.forEach(({ between, closed }, i) => {
    between.forEach((name, j) => need('point', name, ['map', 'ways', i, 'between', j]));
    closed?.seenIn.forEach((name, j) =>
      need('section', name, ['map', 'ways', i, 'closed', 'seenIn', j]),
    );
    if (closed?.while) {
      checkCondition(closed.while, ['map', 'ways', i, 'closed', 'while']);
    }
  });
  for (const [name, stat] of Object.entries(story.stats)) {
    stat.triggers.forEach((trigger, i) => {
      need('section', trigger.to, ['stats', name, 'triggers', i, 'to']);
    });
  }
  if (story.combat) {
    need('stat', story.combat.attackStat, ['combat', 'attackStat']);
    need('stat', story.combat.healthStat, ['combat', 'healthStat']);
  }
  Object.keys(story.keywordNames).forEach((name) => need('keyword', name, ['keywordNames', name]));
  unique(story.keywords, (i) => ['keywords', i]);
  unique(story.moods, (i) => ['moods', i]);
  unique(
    story.groups.map((group) => group.id),
    (i) => ['groups', i, 'id'],
  );
  Object.keys(story.themes).forEach((name) => need('mood', name, ['themes', name]));
  unique(story.calendar?.slots.map((slot) => slot.id) ?? [], (i) => ['calendar', 'slots', i, 'id']);
  const timeTriggers = story.calendar?.triggers ?? [];
  unique(
    timeTriggers.map((trigger) => trigger.id),
    (i) => ['calendar', 'triggers', i, 'id'],
  );
  timeTriggers.forEach(({ atLeast, to }, i) => {
    need('section', to, ['calendar', 'triggers', i, 'to']);
    if (atLeast.slot !== undefined) {
      need('time slot', atLeast.slot, ['calendar', 'triggers', i, 'atLeast', 'slot']);
    }
  });
  for (const [name, section] of Object.entries(story.sections)) {
    checkSection(section, ['sections', name]);
  }
  checkChapters();

  return issues;
}
