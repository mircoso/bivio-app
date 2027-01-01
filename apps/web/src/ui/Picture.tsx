/** A picture of a book: its cover, or the scene the protagonist has in front of them. */
import type { Picture as Declared } from '@bivio/engine';
import type { BookText, Listing } from '../books/listing';
import { useBookWords } from './words';

/** The size each kind of picture is drawn for. Its room is kept before it arrives. */
const SIZES = { cover: [400, 600], scene: [1280, 720] } as const;

export interface PictureProps {
  book: Pick<Listing, 'images'>;
  picture: Declared | undefined;
  kind: keyof typeof SIZES;
  text: BookText;
  /** What its words are filled with. */
  values?: Readonly<Record<string, string>>;
}

export function Picture({ book, picture, kind, text, values }: PictureProps) {
  const { marks } = useBookWords(text);
  const address = picture && book.images.get(picture.src);
  if (!picture || address === undefined) {
    return null;
  }
  const [width, height] = SIZES[kind];
  return (
    <img
      // A new node for a new picture: the one before is never left in its place.
      key={address}
      className={`picture ${kind}`}
      src={address}
      alt={text(picture.altKey, values)}
      {...marks}
      width={width}
      height={height}
      loading="lazy"
      decoding="async"
    />
  );
}
