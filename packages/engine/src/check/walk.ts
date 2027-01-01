/** Walks over the parts of a story, keeping the path of each. */
import type { Choice, Condition, Effect, Section, Story } from '../schema';

/** A way out of a section, with the effects applied on the way. */
export interface Exit {
  path: string;
  to: string;
  effects: Effect[];
}

export function exitsOf(name: string, section: Section): Exit[] {
  const at = `sections.${name}`;
  const exit = (path: string, outcome: { to: string; effects: Effect[] }) => ({
    path: `${at}.${path}`,
    to: outcome.to,
    effects: outcome.effects,
  });
  switch (section.type) {
    case 'choices':
      return section.choices.map((choice, i) => exit(`choices.${i}`, choice));
    case 'check':
      return [exit('success', section.success), exit('failure', section.failure)];
    case 'combat':
      return [
        exit('victory', section.victory),
        exit('defeat', section.defeat),
        ...(section.flee ? [exit('flee', section.flee)] : []),
      ];
    case 'input':
      return [exit('next', section.next)];
    case 'ending':
      return [];
  }
}

/** What makes a choice be seen and be open: both must hold. */
const CHOICE_FIELDS = ['showWhen', 'when'] as const;

/** The conditions a choice depends on. */
export const conditionsOfChoice = (choice: Choice): Condition[] =>
  CHOICE_FIELDS.flatMap((field) => choice[field] ?? []);

/** A condition as written in a story, with where it is. */
export interface Placed {
  condition: Condition;
  path: string;
}

/**
 * The conditions that decide what can happen in a section: those of its choices, and those of the
 * effects applied on entering it or leaving it. Those of its text are not among them.
 */
export function rulesOf(name: string, section: Section): Placed[] {
  const choices =
    section.type === 'choices'
      ? section.choices.flatMap((choice, i) =>
          CHOICE_FIELDS.flatMap((field) => {
            const condition = choice[field];
            return condition ? [{ condition, path: `sections.${name}.choices.${i}.${field}` }] : [];
          }),
        )
      : [];
  const lists = [
    { path: `sections.${name}.onEnter`, effects: section.onEnter },
    ...exitsOf(name, section).map(({ path, effects }) => ({ path: `${path}.effects`, effects })),
  ];
  return [
    ...choices,
    ...lists.flatMap(({ path, effects }) =>
      effects.flatMap((effect, i) =>
        effect.when ? [{ condition: effect.when, path: `${path}.${i}.when` }] : [],
      ),
    ),
  ];
}

/** A condition and those inside it. */
export function partsOf({ condition, path }: Placed): Placed[] {
  const inner =
    condition.type === 'all' || condition.type === 'any'
      ? condition.of.flatMap((part, i) => partsOf({ condition: part, path: `${path}.of.${i}` }))
      : condition.type === 'not'
        ? partsOf({ condition: condition.condition, path: `${path}.condition` })
        : [];
  return [{ condition, path }, ...inner];
}

/** Every condition of the story, the ones inside other conditions included. */
export function conditionsOf(story: Story): Placed[] {
  const found: Placed[] = [];
  const add = (placed: Placed) => {
    found.push(...partsOf(placed));
  };
  for (const [name, section] of Object.entries(story.sections)) {
    section.body?.forEach((fragment, i) => {
      if (fragment.when) {
        add({ condition: fragment.when, path: `sections.${name}.body.${i}.when` });
      }
    });
    rulesOf(name, section).forEach(add);
  }
  story.map?.ways.forEach((way, i) => {
    if (way.closed?.while) {
      add({ condition: way.closed.while, path: `map.ways.${i}.closed.while` });
    }
  });
  return found;
}

export function effectsOf(story: Story): Effect[] {
  return Object.entries(story.sections).flatMap(([name, section]) => [
    ...section.onEnter,
    ...exitsOf(name, section).flatMap((exit) => exit.effects),
  ]);
}
