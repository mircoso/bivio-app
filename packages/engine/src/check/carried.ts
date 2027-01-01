/**
 * What a chapter asks about and does not have: something changed in a chapter before, left behind
 * on the way, and not given again. It follows the ways of the book, whatever the conditions on them
 * say, with two facts for each thing on arriving in a section:
 *
 * - `kept`: on some way here it was changed, and nothing has put it back since;
 * - `left`: on some way here it was changed and then left behind, and nothing has set it since.
 *
 * Asked where it is left and not kept, it is always as when a game starts: an error. Where it is
 * both, the ways here differ: it may be meant, so it is a warning. Setting it on every way before
 * asking (`setStat`, `addKeyword`, `removeKeyword`, an item given or taken, an answer) says that a
 * new beginning is meant; so does setting it on the first visit of the start of a chapter, which every
 * game makes. Changing a stat by some amount does not, since it depends on what it was.
 * Time cannot be set, so letting it pass is enough. A stat whose steps lower what it starts at has
 * been changed by crossing alone.
 */
import { carriedIn, chaptersOf, remembers, startLowered } from '../chapters';
import { lookup } from '../lookup';
import { localeSchema, type Chapter, type Condition, type Effect, type Story } from '../schema';
import { placeholderNames, STAT_PREFIX } from '../text';
import { finding, type CheckFinding } from './findings';
import { exitsOf, partsOf, rulesOf, type Placed } from './walk';

/** A thing, as `kind name`. */
type Things = ReadonlySet<string>;
interface Facts {
  kept: Things;
  left: Things;
}

const TIME = 'calendar ';
const NOTHING: Facts = { kept: new Set(), left: new Set() };

const joined = (one: Things, other: Things) => new Set([...one, ...other]);
const without = (from: Things, thing: string) => new Set([...from].filter((it) => it !== thing));

/** The thing an effect changes, if it is one a chapter can leave behind; and whether it sets it. */
function changeOf(effect: Effect): { thing: string; gives: boolean; sets: boolean } | null {
  switch (effect.type) {
    case 'changeStat':
      return { thing: `stat ${effect.stat}`, gives: true, sets: false };
    case 'setStat':
      return { thing: `stat ${effect.stat}`, gives: true, sets: true };
    case 'addItem':
      return { thing: `item ${effect.item}`, gives: true, sets: true };
    case 'removeItem':
      return { thing: `item ${effect.item}`, gives: false, sets: true };
    case 'addKeyword':
      return { thing: `keyword ${effect.keyword}`, gives: true, sets: true };
    case 'removeKeyword':
      return { thing: `keyword ${effect.keyword}`, gives: false, sets: true };
    case 'advanceTime':
    case 'advanceTo':
      return { thing: TIME, gives: true, sets: true };
    case 'discoverSecret':
      return null;
  }
}

function change({ kept, left }: Facts, thing: string, gives: boolean, sets: boolean): Facts {
  return {
    kept: gives ? joined(kept, new Set([thing])) : kept,
    left: sets ? without(left, thing) : left,
  };
}

const after = (facts: Facts, effects: readonly Effect[]): Facts =>
  effects.reduce((now, effect) => {
    const changed = changeOf(effect);
    return changed ? change(now, changed.thing, changed.gives, changed.sets && !effect.when) : now;
  }, facts);

function crossing(story: Story, { kept, left }: Facts, { carries }: Chapter): Facts {
  const moved = new Set(
    [...carriedIn(carries.stats)].flatMap(([name, steps]) => {
      const stat = lookup(story.stats, name);
      return startLowered(stat, steps) === stat.initial ? [] : [`stat ${name}`];
    }),
  );
  const carried = new Set([
    ...[...carriedIn(carries.stats).keys()].map((name) => `stat ${name}`),
    ...[...carriedIn(carries.items).keys()].map((name) => `item ${name}`),
    ...carries.keywords.map((name) => `keyword ${name}`),
    ...carries.variables.map((name) => `variable ${name}`),
    ...(carries.calendar ? [TIME] : []),
  ]);
  return {
    kept: joined(new Set([...kept].filter((thing) => carried.has(thing))), moved),
    left: joined(left, new Set([...kept].filter((thing) => !carried.has(thing)))),
  };
}

/** The thing a condition asks about, of those a chapter can leave behind. */
function askedBy(condition: Condition): string | null {
  switch (condition.type) {
    case 'stat':
      return `stat ${condition.stat}`;
    case 'item':
      return `item ${condition.item}`;
    case 'keyword':
      return `keyword ${condition.keyword}`;
    case 'day':
    case 'timeSlot':
      return TIME;
    default:
      return null;
  }
}

export function carriedFindings(
  story: Story,
  locales: Readonly<Record<string, unknown>>,
): CheckFinding[] {
  if (story.chapters.length === 0) {
    return [];
  }
  const chapters = chaptersOf(story);
  const targets = [
    ...Object.values(story.stats).flatMap(({ triggers }) => triggers),
    ...(story.calendar?.triggers ?? []),
  ].map((trigger) => trigger.to);

  /** On arriving in each section that can be reached; and once its `onEnter` has been applied. */
  const arriving = new Map<string, Facts>([[story.start, NOTHING]]);
  const inside = (name: string): Facts => {
    const section = story.sections[name];
    // What comes back to the start of a chapter has gone through it: only new arrivals bring news.
    const effects = (section?.onEnter ?? []).map((effect) =>
      effect.when?.type === 'firstVisit' && chapters.openedBy(name)
        ? { ...effect, when: undefined }
        : effect,
    );
    const facts = after(arriving.get(name) ?? NOTHING, effects);
    return section?.type === 'combat' && story.combat
      ? change(facts, `stat ${story.combat.healthStat}`, true, false)
      : facts;
  };
  const queue = [story.start];
  for (let name = queue.pop(); name !== undefined; name = queue.pop()) {
    const here = name;
    const section = story.sections[here];
    if (!section) {
      continue;
    }
    const now = inside(here);
    const answered =
      section.type === 'input' ? change(now, `variable ${section.variable}`, true, true) : now;
    const ways = [
      ...exitsOf(here, section).map(({ to, effects }) => ({ to, facts: after(answered, effects) })),
      ...targets.filter((to) => chapters.works(to, here)).map((to) => ({ to, facts: now })),
    ];
    for (const { to, facts } of ways) {
      const begun = chapters.begun(here, to);
      const { kept, left } = begun ? crossing(story, facts, begun) : facts;
      const known = arriving.get(to);
      const next = {
        kept: joined(known?.kept ?? kept, kept),
        left: joined(known?.left ?? left, left),
      };
      if (!known || next.kept.size > known.kept.size || next.left.size > known.left.size) {
        arriving.set(to, next);
        queue.push(to);
      }
    }
  }

  const findings: CheckFinding[] = [];
  const chapterOf = (section: string) => (story.chapters[chapters.indexOf(section)] as Chapter).id;
  const tell = (
    code: 'not-carried' | 'may-not-be-carried',
    path: string,
    what: string,
    at: string,
  ) => {
    const [kind = '', name = ''] = what.split(' ');
    findings.push(finding(code, path, { kind, name, chapter: chapterOf(at) }));
  };
  const ask = ({ kept, left }: Facts, thing: string, path: string, at: string) => {
    if (left.has(thing)) {
      tell(kept.has(thing) ? 'may-not-be-carried' : 'not-carried', path, thing, at);
    }
  };
  const read = (facts: Facts, placed: Placed, at: string) => {
    for (const { condition, path } of partsOf(placed)) {
      const thing = askedBy(condition);
      if (thing !== null) {
        ask(facts, thing, path, at);
      } else if (condition.type === 'visited' && !remembers(story, condition.section, at)) {
        tell('not-carried', path, `section ${condition.section}`, at);
      }
    }
  };
  /**
   * Taking an item that has been left behind does nothing: the reader gives what they have not.
   * Removing a keyword is a way to be sure of it, so nothing is said of that.
   */
  const take = (facts: Facts, effects: readonly Effect[], path: string, at: string) => {
    effects.reduce((now, effect, i) => {
      const thing = effect.type === 'removeItem' ? `item ${effect.item}` : null;
      if (thing !== null && now.left.has(thing) && !now.kept.has(thing)) {
        tell('may-not-be-carried', `${path}.${i}`, thing, at);
      }
      return after(now, [effect]);
    }, facts);
  };

  const texts = Object.values(locales).flatMap((document) => {
    const parsed = localeSchema.safeParse(document);
    return parsed.success ? [parsed.data] : [];
  });
  /** The answers and the stats the texts of a key say. */
  const saidIn = (key: string | undefined): string[] =>
    key === undefined
      ? []
      : [
          ...new Set(
            texts.flatMap((all) =>
              placeholderNames(Object.hasOwn(all, key) ? (all[key] ?? '') : ''),
            ),
          ),
        ].flatMap((name) => {
          const stat = name.startsWith(STAT_PREFIX) ? name.slice(STAT_PREFIX.length) : null;
          if (stat !== null) {
            return Object.hasOwn(story.stats, stat) ? [`stat ${stat}`] : [];
          }
          return Object.hasOwn(story.variables, name) ? [`variable ${name}`] : [];
        });

  /** Whether a thing changed by then may have been left behind in some chapter after a section. */
  const lostAfter = (section: string, thing: string): string | undefined =>
    [...arriving.keys()].find(
      (name) => chapters.indexOf(name) > chapters.indexOf(section) && inside(name).left.has(thing),
    );

  // The title of a chapter is said as it begins, and then on the page of the book and in the saves.
  story.chapters.forEach(({ start, titleKey }, i) => {
    if (arriving.has(start)) {
      saidIn(titleKey).forEach((thing) =>
        ask(inside(start), thing, `chapters.${i}.titleKey`, start),
      );
    }
  });

  const headings = new Map(story.groups.map(({ id, titleKey }) => [id, titleKey]));

  for (const [name, section] of Object.entries(story.sections)) {
    const facts = arriving.get(name);
    if (!facts) {
      continue;
    }
    const at = `sections.${name}`;
    const now = inside(name);
    for (const rule of rulesOf(name, section)) {
      read(rule.path.startsWith(`${at}.onEnter.`) ? facts : now, rule, name);
    }
    section.body?.forEach((fragment, i) => {
      if (fragment.when) {
        read(now, { condition: fragment.when, path: `${at}.body.${i}.when` }, name);
      }
    });
    take(facts, section.onEnter, `${at}.onEnter`, name);
    exitsOf(name, section).forEach(({ path, effects }) =>
      take(now, effects, `${path}.effects`, name),
    );
    if (section.type === 'check' && section.check.stat !== undefined) {
      ask(now, `stat ${section.check.stat}`, `${at}.check.stat`, name);
    } else if (section.type === 'combat' && story.combat) {
      // As the fight begins: what it does itself comes later.
      const before = after(facts, section.onEnter);
      ask(before, `stat ${story.combat.attackStat}`, `${at}.enemy`, name);
      ask(before, `stat ${story.combat.healthStat}`, `${at}.enemy`, name);
    }
    const shown: [string | undefined, string][] = [
      [section.titleKey, 'titleKey'],
      [section.image?.altKey, 'image.altKey'],
      [section.textKey, 'textKey'],
      ...(section.body ?? []).map(({ textKey }, i): [string, string] => [
        textKey,
        `body.${i}.textKey`,
      ]),
      ...(section.type === 'choices'
        ? section.choices.flatMap((choice, i, all): [string | undefined, string][] => [
            [choice.textKey, `choices.${i}.textKey`],
            [choice.lockedTextKey, `choices.${i}.lockedTextKey`],
            // A heading is shown once, whatever the choices under it.
            ...(all.findIndex(({ group }) => group === choice.group) === i
              ? [
                  [headings.get(choice.group ?? ''), `choices.${i}.group`] as [
                    string | undefined,
                    string,
                  ],
                ]
              : []),
          ])
        : []),
    ];
    for (const [key, path] of shown) {
      saidIn(key).forEach((thing) => ask(now, thing, `${at}.${path}`, name));
    }
    // The map goes on naming the places of the chapters before.
    for (const thing of saidIn(section.titleKey)) {
      const later = lostAfter(name, thing);
      if (later !== undefined) {
        tell('may-not-be-carried', `${at}.titleKey`, thing, later);
      }
    }
  }

  // The map is at hand everywhere, with its names.
  const mapTexts: [string | undefined, string][] = story.map
    ? [
        [story.map.image.altKey, 'map.image.altKey'],
        ...story.map.points.map(({ nameKey }, i): [string, string] => [
          nameKey,
          `map.points.${i}.nameKey`,
        ]),
        ...(story.map.areas ?? []).map(({ nameKey }, i): [string | undefined, string] => [
          nameKey,
          `map.areas.${i}.nameKey`,
        ]),
      ]
    : [];
  for (const [key, path] of mapTexts) {
    for (const thing of saidIn(key)) {
      const where = [...arriving.keys()].find((name) => inside(name).left.has(thing));
      if (where !== undefined) {
        tell('may-not-be-carried', path, thing, where);
      }
    }
  }

  story.map?.ways.forEach(({ closed }, i) => {
    if (!closed?.while) {
      return;
    }
    const placed = { condition: closed.while, path: `map.ways.${i}.closed.while` };
    for (const { condition, path } of partsOf(placed)) {
      const thing = askedBy(condition);
      const later =
        thing === null
          ? undefined
          : closed.seenIn.map((from) => lostAfter(from, thing)).find(Boolean);
      if (thing !== null && later !== undefined) {
        tell('may-not-be-carried', path, thing, later);
      } else if (condition.type === 'visited') {
        const { section } = condition;
        const beyond = [...arriving.keys()].find(
          (name) =>
            chapters.indexOf(name) > chapters.indexOf(section) && !remembers(story, section, name),
        );
        if (beyond !== undefined) {
          tell('may-not-be-carried', path, `section ${section}`, beyond);
        }
      }
    }
  });

  // A threshold on a stat that starts afresh in its chapter, where nothing ever changes it.
  for (const [stat, { triggers }] of Object.entries(story.stats)) {
    triggers.forEach(({ to }, i) => {
      const index = chapters.indexOf(to);
      const { start } = story.chapters[index] as Chapter;
      const thing = `stat ${stat}`;
      const there = [...arriving.keys()].filter((name) => chapters.indexOf(name) === index);
      if (
        !chapters.openedBy(to) &&
        arriving.get(start)?.left.has(thing) &&
        !there.some((name) => inside(name).kept.has(thing))
      ) {
        tell('not-carried', `stats.${stat}.triggers.${i}`, thing, start);
      }
    });
  }
  return findings;
}

/** Steps no value of the stat or of the item can be lowered to. */
export function stepFindings(story: Story): CheckFinding[] {
  return story.chapters.flatMap(({ carries }, i) => {
    const check = (
      list: Chapter['carries']['stats'] | Chapter['carries']['items'],
      kind: 'stat' | 'item',
      bounds: (name: string) => { min?: number; max?: number | undefined },
    ) =>
      list.flatMap((carried, j) =>
        [...carriedIn([carried])].flatMap(([name, steps]) => {
          const { min = 0, max = Infinity } = bounds(name);
          return (steps ?? []).flatMap((step, k) =>
            step < min || step > max
              ? [
                  finding('impossible-step', `chapters.${i}.carries.${kind}s.${j}.steps.${k}`, {
                    kind,
                    name,
                    step: String(step),
                  }),
                ]
              : [],
          );
        }),
      );
    return [
      ...check(carries.stats, 'stat', (name) => ({
        min: story.stats[name]?.min ?? 0,
        max: story.stats[name]?.max,
      })),
      ...check(carries.items, 'item', (name) => ({ max: story.items[name]?.max })),
    ];
  });
}
