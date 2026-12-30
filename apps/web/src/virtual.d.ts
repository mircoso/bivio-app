/** The cards of the books, written by the build: see `build/library.ts`. */
declare module 'virtual:bivio/library' {
  const library: import('./books/library').LibraryData;
  export default library;
}
