/** A book from the content of its file. */
import { readBook, type Book } from './catalogue';
import type { BookPackage } from './library';

/** Throws when the content is not the file of the book asked for. */
export function bookFromPackage(content: unknown, id: string): Book {
  const { story, locales, pictures } = content as BookPackage;
  const images = Object.fromEntries(
    Object.entries(pictures).map(([src, address]) => [`/stories/${id}/${src}`, address]),
  );
  const book = readBook(id, story, new Map(Object.entries(locales)), images);
  if (book.id !== id) {
    throw new Error(`The file of "${id}" holds the book "${book.id}"`);
  }
  return book;
}
