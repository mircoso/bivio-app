/** A small book that shows everything the reader screen has to deal with. */
import { loadCatalogue, type Book, type WholeCatalogue } from '../books/catalogue';

export const story = {
  formatVersion: 1,
  id: 'sample',
  baseLanguage: 'it',
  titleKey: 'title',
  descriptionKey: 'description',
  start: 'start',
  stats: {
    health: { nameKey: 'stat.health', initial: 6, max: 10 },
    skill: { nameKey: 'stat.skill', initial: 7 },
    luck: { nameKey: 'stat.luck', initial: 3, hidden: true },
  },
  items: { lamp: { nameKey: 'item.lamp' }, coin: { nameKey: 'item.coin' } },
  keywords: ['warned', 'quiet'],
  keywordNames: { warned: 'note.warned' },
  variables: { name: { maxLength: 12 } },
  moods: ['calm'],
  endings: { home: { titleKey: 'ending.home' }, lost: { titleKey: 'ending.lost' } },
  secrets: { well: { titleKey: 'secret.well' } },
  calendar: {
    slots: [
      { id: 'day', nameKey: 'slot.day' },
      { id: 'night', nameKey: 'slot.night' },
    ],
  },
  combat: {
    attackStat: 'skill',
    healthStat: 'health',
    dice: { count: 2, sides: 6 },
    damageToEnemy: 2,
    damageToPlayer: 2,
  },
  sections: {
    start: {
      type: 'input',
      mood: 'calm',
      textKey: 'start.text',
      variable: 'name',
      next: { to: 'hall' },
    },
    hall: {
      type: 'choices',
      body: [
        { textKey: 'hall.text' },
        { textKey: 'hall.lamp', when: { type: 'item', item: 'lamp' } },
      ],
      choices: [
        {
          id: 'take',
          textKey: 'hall.take',
          to: 'hall',
          when: { type: 'not', condition: { type: 'item', item: 'lamp' } },
          ifLocked: 'hide',
          effects: [
            { type: 'addItem', item: 'lamp' },
            { type: 'addItem', item: 'coin', quantity: 3 },
            { type: 'changeStat', stat: 'health', by: -1 },
            { type: 'changeStat', stat: 'luck', by: 1 },
            { type: 'addKeyword', keyword: 'warned' },
            { type: 'addKeyword', keyword: 'quiet' },
          ],
        },
        { id: 'wait', textKey: 'hall.wait', to: 'hall', effects: [{ type: 'advanceTime' }] },
        {
          id: 'hum',
          textKey: 'hall.hum',
          to: 'hall',
          effects: [{ type: 'changeStat', stat: 'luck', by: 1 }],
        },
        {
          id: 'strong',
          textKey: 'hall.strong',
          to: 'home',
          when: { type: 'stat', stat: 'health', atLeast: 9 },
        },
        {
          id: 'lucky',
          textKey: 'hall.lucky',
          to: 'home',
          when: { type: 'stat', stat: 'luck', atLeast: 9 },
        },
        {
          id: 'told',
          textKey: 'hall.told',
          to: 'home',
          when: { type: 'secretDiscovered', secret: 'well' },
          lockedTextKey: 'hall.locked',
        },
        { id: 'jump', textKey: 'hall.jump', to: 'ledge' },
        { id: 'guess', textKey: 'hall.guess', to: 'hunch' },
        { id: 'fight', textKey: 'hall.fight', to: 'dog' },
        { id: 'leave', textKey: 'hall.leave', to: 'home' },
        {
          id: 'drop',
          textKey: 'hall.drop',
          to: 'lost',
          effects: [{ type: 'discoverSecret', secret: 'well' }],
        },
      ],
    },
    ledge: {
      type: 'check',
      textKey: 'ledge.text',
      check: { rule: 'roll-under', dice: { count: 2, sides: 6 }, stat: 'skill', modifier: 1 },
      success: { to: 'hall' },
      failure: { to: 'lost' },
    },
    hunch: {
      type: 'check',
      textKey: 'hunch.text',
      check: { rule: 'roll-over', dice: { count: 1, sides: 6 }, difficulty: 5, stat: 'luck' },
      success: { to: 'hall' },
      failure: { to: 'hall' },
    },
    dog: {
      type: 'combat',
      textKey: 'dog.text',
      enemy: { nameKey: 'enemy.dog', attack: 4, health: 4 },
      victory: { to: 'hall' },
      defeat: { to: 'lost' },
      flee: { to: 'hall' },
    },
    home: { type: 'ending', textKey: 'home.text', ending: 'home' },
    lost: { type: 'ending', textKey: 'lost.text', ending: 'lost' },
  },
};

export const italian: Record<string, string> = {
  title: 'Il libro di prova',
  description: 'Una casa, un cane, un pozzo.',
  'stat.health': 'Salute',
  'stat.skill': 'Destrezza',
  'stat.luck': 'Fortuna',
  'item.lamp': 'Lampada',
  'item.coin': 'Moneta',
  'note.warned': 'Sei stato avvisato',
  'ending.home': 'A casa',
  'ending.lost': 'Perso',
  'secret.well': 'Il pozzo',
  'slot.day': 'Giorno',
  'slot.night': 'Notte',
  'enemy.dog': 'Il cane',
  'start.text': 'Come ti chiami?',
  'hall.text': 'Ciao {name}, sei nell’atrio.',
  'hall.lamp': 'La lampada fa luce.',
  'hall.take': 'Prendi la lampada',
  'hall.wait': 'Aspetta',
  'hall.hum': 'Canticchia',
  'hall.strong': 'Sfonda la porta',
  'hall.lucky': 'Trova la chiave',
  'hall.told': 'Chiama nel pozzo',
  'hall.locked': 'Non sai che cosa gridare.',
  'hall.jump': 'Salta il fosso',
  'hall.guess': 'Tira a indovinare',
  'hall.fight': 'Affronta il cane',
  'hall.leave': 'Esci',
  'hall.drop': 'Scendi nel pozzo',
  'ledge.text': 'Il fosso è largo.',
  'hunch.text': 'Quale porta?',
  'dog.text': 'Il cane ringhia.',
  'home.text': 'Sei a casa, {name}.',
  'lost.text': 'Ti sei perso.',
};

export const english: Record<string, string> = {
  ...Object.fromEntries(Object.entries(italian).map(([key, value]) => [key, `EN ${value}`])),
  title: 'The test book',
  'hall.text': 'Hello {name}, you are in the hall.',
  'hall.take': 'Take the lamp',
  'stat.health': 'Health',
};

/** The modules a build finds under `stories/`, for one book folder. */
export function modules(
  folder: string,
  document: unknown,
  locales: Record<string, unknown>,
): { stories: Record<string, unknown>; locales: Record<string, unknown> } {
  return {
    stories: { [`../../../stories/${folder}/story.json`]: document },
    locales: Object.fromEntries(
      Object.entries(locales).map(([language, texts]) => [
        `../../../stories/${folder}/locales/${language}.json`,
        texts,
      ]),
    ),
  };
}

export function sampleBook(): Book {
  const found = modules('sample', story, { it: italian, en: english });
  const [book] = loadCatalogue(found.stories, found.locales).books;
  if (!book) {
    throw new Error('The sample book does not load');
  }
  return book;
}

/** A catalogue of books all at hand. */
export function catalogueOf(...books: Book[]): WholeCatalogue {
  const opened = (id: string) => {
    const book = books.find((one) => one.id === id);
    return book && { book, kept: Promise.resolve(null) };
  };
  return {
    ...loadCatalogue({}, {}),
    books,
    peek: opened,
    open: async (id) => opened(id) ?? Promise.reject(new Error(`There is no book "${id}"`)),
  };
}
