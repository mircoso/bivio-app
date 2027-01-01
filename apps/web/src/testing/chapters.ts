/** A small book in two chapters with a calendar that names its days, and an answer to leave out. */
import { loadCatalogue, type Book } from '../books/catalogue';
import { modules } from './book';

const go = (id: string, to: string, extra: Record<string, unknown> = {}) => ({
  id,
  textKey: `way.${id}`,
  to,
  ...extra,
});

export const voyage = {
  formatVersion: 1,
  id: 'voyage',
  baseLanguage: 'it',
  titleKey: 'title',
  start: 'quay',
  stats: {
    money: { nameKey: 'stat.money', initial: 40, max: 500, hideMax: true },
    warmth: { nameKey: 'stat.warmth', initial: 5, max: 5 },
  },
  items: {
    lamp: { nameKey: 'item.lamp' },
    ticket: { nameKey: 'item.ticket' },
    coat: { nameKey: 'item.coat' },
  },
  keywords: ['debt', 'rumour'],
  keywordNames: { debt: 'note.debt', rumour: 'note.rumour' },
  variables: { name: { fallbackKey: 'name.nobody' } },
  calendar: {
    slots: [
      { id: 'day', nameKey: 'slot.day' },
      { id: 'night', nameKey: 'slot.night' },
    ],
    dayNames: ['day.mon', 'day.tue'],
  },
  endings: { home: { titleKey: 'ending.home' } },
  chapters: [
    { id: 'shore', titleKey: 'chapter.shore', start: 'quay' },
    {
      id: 'island',
      titleKey: 'chapter.island',
      start: 'landing',
      carries: { stats: ['money'], items: ['ticket'], variables: ['name'] },
    },
  ],
  sections: {
    quay: {
      type: 'input',
      chapter: 'shore',
      textKey: 'quay.text',
      variable: 'name',
      next: { to: 'pier' },
    },
    pier: {
      type: 'choices',
      chapter: 'shore',
      textKey: 'pier.text',
      choices: [
        go('pack', 'pier', {
          effects: [
            { type: 'addItem', item: 'lamp' },
            { type: 'addItem', item: 'ticket' },
            { type: 'addKeyword', keyword: 'debt' },
            { type: 'changeStat', stat: 'warmth', by: -2 },
            { type: 'advanceTo', day: 3, slot: 'night' },
          ],
        }),
        go('train', 'pier', {
          showWhen: { type: 'day', atLeast: 3 },
          when: { type: 'stat', stat: 'money', atLeast: 100 },
        }),
        go('late', 'pier', { when: { type: 'day', atLeast: 2 } }),
        go('board', 'landing', { effects: [{ type: 'changeStat', stat: 'money', by: -7 }] }),
        go('home', 'home'),
      ],
    },
    landing: {
      type: 'choices',
      chapter: 'island',
      textKey: 'landing.text',
      onEnter: [
        { type: 'addItem', item: 'coat', when: { type: 'firstVisit' } },
        { type: 'addKeyword', keyword: 'rumour' },
      ],
      choices: [go('walk', 'inn'), go('stay', 'landing')],
    },
    inn: {
      type: 'choices',
      chapter: 'island',
      textKey: 'inn.text',
      choices: [go('back', 'landing'), go('sleep', 'bed')],
    },
    bed: { type: 'ending', chapter: 'island', textKey: 'bed.text', ending: 'home' },
    home: { type: 'ending', chapter: 'shore', textKey: 'bed.text', ending: 'home' },
  },
};

export const voyageTexts: Record<string, string> = {
  title: 'La traversata',
  'stat.money': 'Soldi',
  'stat.warmth': 'Calore',
  'item.lamp': 'una lanterna',
  'item.ticket': 'un biglietto',
  'item.coat': 'un cappotto',
  'note.debt': 'Hai un debito',
  'note.rumour': 'Si parla di te',
  'name.nobody': 'straniero',
  'slot.day': 'mattina',
  'slot.night': 'sera',
  'day.mon': 'Lunedì',
  'day.tue': 'Martedì',
  'ending.home': 'A casa',
  'chapter.shore': 'La riva',
  'chapter.island': 'L’isola',
  'quay.text': 'Come ti chiami?',
  'pier.text': 'Il traghetto aspetta, {name}. Hai {stat:money} lire.',
  'landing.text': 'L’isola è buia, {name}.',
  'inn.text': 'Una locanda.',
  'bed.text': 'Dormi.',
  'way.pack': 'Prepara la valigia',
  'way.train': 'Prendi il treno',
  'way.late': 'Aspetta qualcuno',
  'way.board': 'Sali, per 7 delle tue {stat:money} lire',
  'way.home': 'Torna a casa',
  'way.walk': 'Cammina',
  'way.stay': 'Resta qui',
  'way.back': 'Torna al molo',
  'way.sleep': 'Dormi',
};

export function voyageBook(
  changes: Record<string, unknown> = {},
  texts: Record<string, string> = {},
): Book {
  const found = modules('voyage', { ...voyage, ...changes }, { it: { ...voyageTexts, ...texts } });
  const [book] = loadCatalogue(found.stories, found.locales).books;
  if (!book) {
    throw new Error('The book in chapters does not load');
  }
  return book;
}
