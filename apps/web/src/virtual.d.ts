/** False in a build whose configuration switches adverts off: nothing of them is then in it. */
declare const __WITH_ADS__: boolean;
/** Adverts switched on for a whole run of development or tests; null in a published build. */
declare const __ADS_OF_RUN__: 'house' | 'adsense' | null;

/** The cards of the books, written by the build: see `build/library.ts`. */
declare module 'virtual:bivio/library' {
  const library: import('./books/library').LibraryData;
  export default library;
}
