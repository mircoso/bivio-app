/**
 * The title of the page of a book, the same in the static page and in the app.
 *
 * Imports nothing: the configuration of the build reads this file too.
 */
export const bookPageTitle = (title: string, language: string) =>
  `${title} — ${language.split('-')[0] === 'it' ? 'libro gioco' : 'gamebook'} | Bivio`;
