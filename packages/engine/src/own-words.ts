/**
 * The words of the app a book may say in its own way, in its locales, with the gaps each one may
 * leave. A book that says nothing keeps those of the app.
 */
export const OWN_WORDS: Readonly<Record<string, readonly string[]>> = {
  'ui.sheet.open': [],
  'ui.sheet.close': [],
  'ui.sheet.title': [],
  'ui.sheet.stats': [],
  'ui.sheet.items': [],
  'ui.sheet.noItems': [],
  'ui.sheet.notes': [],
  'ui.changes.gained': ['name'],
  'ui.changes.lost': ['name'],
  'ui.changes.noteAdded': ['note'],
  'ui.changes.noteRemoved': ['note'],
  'ui.map.open': [],
  'ui.map.title': [],
  'ui.chapter.end': [],
  'ui.chapter.goOn': [],
  'ui.chapter.stop': [],
};
