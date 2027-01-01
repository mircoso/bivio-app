/**
 * The words for what a locked way asks for. Only conditions the engine has found safe to show to
 * the reader may be given here (`ChoiceView.requirement`).
 */
import type { Condition, Story } from '@bivio/engine';
import type { i18n as I18n } from 'i18next';

export function requirementText(
  story: Story,
  condition: Condition,
  i18n: I18n,
  text: (key: string) => string,
  /** What the book calls a day; null when it only counts them. */
  dayName: (day: number) => string | null = () => null,
): string {
  const words = (key: string, values: Record<string, string | number> = {}) =>
    i18n.t(`locked.${key}`, values) as string;
  const named = (entry: { nameKey: string } | undefined) => text(entry?.nameKey ?? '');
  const titled = (entry: { titleKey: string } | undefined) => ({
    title: text(entry?.titleKey ?? ''),
  });
  const bounds = (
    key: 'stat' | 'day' | 'dayNamed',
    { atLeast, atMost }: { atLeast?: number | undefined; atMost?: number | undefined },
    values: Record<string, string> = {},
    shown: (value: number) => number | string = (value) => value,
  ) => {
    if (atLeast !== undefined && atMost !== undefined) {
      return words(`${key}Between`, { ...values, min: shown(atLeast), max: shown(atMost) });
    }
    return atLeast !== undefined
      ? words(`${key}AtLeast`, { ...values, value: shown(atLeast) })
      : words(`${key}AtMost`, { ...values, value: shown(atMost ?? 0) });
  };

  const read = (part: Condition): string => {
    switch (part.type) {
      case 'all':
      case 'any':
        return new Intl.ListFormat(i18n.resolvedLanguage, {
          type: part.type === 'all' ? 'conjunction' : 'disjunction',
        }).format(part.of.map(read));
      case 'not':
        // Said in words of their own: the plain negation of a first visit reads badly.
        if (part.condition.type === 'firstVisit') {
          return words('returning');
        }
        if (part.condition.type === 'firstVisitEver') {
          return words('returningEver');
        }
        return words('not', { need: read(part.condition) });
      case 'stat':
        return bounds('stat', part, { name: named(story.stats[part.stat]) });
      case 'item': {
        const name = named(story.items[part.item]);
        return part.atLeast === 1
          ? words('item', { name })
          : words('items', { name, count: part.atLeast });
      }
      case 'keyword':
        // Never safe to show: the engine does not offer it.
        return words('generic');
      case 'visited':
        return words('visited');
      case 'firstVisit':
        return words('firstVisit');
      case 'firstVisitEver':
        return words('firstVisitEver');
      case 'endingReached':
        return words('endingReached', titled(story.endings[part.ending]));
      case 'lastEnding':
        return words('lastEnding', titled(story.endings[part.ending]));
      case 'endingsReached':
        return words('endingsReached', { count: part.atLeast });
      case 'secretDiscovered':
        return words('secret', titled(story.secrets[part.secret]));
      case 'day':
        return dayName(1) === null
          ? bounds('day', part)
          : bounds('dayNamed', part, {}, (day) => dayName(day) ?? day);
      case 'timeSlot': {
        const slot = story.calendar?.slots.find(({ id }) => id === part.slot);
        return words('time', { slot: named(slot) });
      }
    }
  };
  return read(condition);
}
