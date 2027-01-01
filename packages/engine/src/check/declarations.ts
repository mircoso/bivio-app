/** What the story declares and never uses: `shown` are the stats its texts say the value of. */
import type { Story } from '../schema';
import { finding, type CheckFinding } from './findings';
import { conditionsOf, effectsOf } from './walk';

export function declarationFindings(
  story: Story,
  shown: ReadonlySet<string> = new Set(),
): CheckFinding[] {
  const sections = Object.values(story.sections);
  const stats = new Set<string>(shown);
  const items = new Set<string>();
  const keywords = new Set<string>();
  const endings = new Set<string>();
  const secrets = new Set<string>();
  const groups = new Set<string>();
  const asked = new Set<string>();

  for (const { condition } of conditionsOf(story)) {
    if (condition.type === 'stat') {
      stats.add(condition.stat);
    } else if (condition.type === 'item') {
      items.add(condition.item);
    } else if (condition.type === 'keyword') {
      keywords.add(condition.keyword);
    } else if (condition.type === 'secretDiscovered') {
      secrets.add(condition.secret);
    }
  }
  for (const effect of effectsOf(story)) {
    if (effect.type === 'changeStat' || effect.type === 'setStat') {
      stats.add(effect.stat);
    } else if (effect.type === 'addItem' || effect.type === 'removeItem') {
      items.add(effect.item);
    } else if (effect.type === 'addKeyword' || effect.type === 'removeKeyword') {
      keywords.add(effect.keyword);
    } else if (effect.type === 'discoverSecret') {
      secrets.add(effect.secret);
    }
  }
  for (const section of sections) {
    if (section.type === 'choices') {
      section.choices.forEach((choice) => choice.group !== undefined && groups.add(choice.group));
    }
    if (section.type === 'ending') {
      endings.add(section.ending);
    } else if (section.type === 'input') {
      asked.add(section.variable);
    } else if (section.type === 'check' && section.check.stat !== undefined) {
      stats.add(section.check.stat);
    }
  }
  if (story.combat) {
    stats.add(story.combat.attackStat).add(story.combat.healthStat);
  }
  for (const [name, stat] of Object.entries(story.stats)) {
    if (stat.triggers.length > 0) {
      stats.add(name);
    }
  }

  const unused = (kind: string, path: string, declared: string[], used: Set<string>) =>
    declared
      .filter((name) => !used.has(name))
      .map((name) => finding('unused-declaration', `${path}.${name}`, { kind, name }));

  return [
    ...Object.keys(story.variables)
      .filter((name) => !asked.has(name))
      .map((name) => finding('variable-never-set', `variables.${name}`, { name })),
    ...unused('stat', 'stats', Object.keys(story.stats), stats),
    ...unused('item', 'items', Object.keys(story.items), items),
    ...unused('keyword', 'keywords', story.keywords, keywords),
    ...unused('ending', 'endings', Object.keys(story.endings), endings),
    ...unused('secret', 'secrets', Object.keys(story.secrets), secrets),
    ...unused(
      'group',
      'groups',
      story.groups.map((group) => group.id),
      groups,
    ),
  ];
}
