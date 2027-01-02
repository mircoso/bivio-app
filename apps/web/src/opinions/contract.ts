/**
 * What the app and the service of the opinions say to each other. Imported by both: it holds no
 * code of either.
 */

/** The longest text and name, as `maxlength` counts them. */
export const LIMITS = { text: 1000, name: 40 } as const;

/** A review has stars; a post opens a discussion; a reply answers a post. */
export type Kind = 'review' | 'post' | 'reply';

/** What a reader sends: it is read before anyone else sees it. */
export interface Submission {
  kind: Kind;
  text: string;
  name: string;
  /** The language of the interface of who wrote it. */
  language: string;
  /** It gives away the story. */
  spoiler: boolean;
  /** From one to five, of a review only. */
  stars?: number;
  /** The post a reply answers. */
  parent?: number;
  /**
   * The writer says to be eighteen or more. The server takes nothing without it, and does not keep
   * it.
   */
  adult?: boolean | undefined;
  /** A field no reader sees: what fills it is not a reader. */
  extra?: string;
}

/** A contribution as it is shown. */
export interface Opinion {
  id: number;
  name: string;
  text: string;
  language: string;
  spoiler: boolean;
  /** The day it was sent, as `2026-12-30`. */
  date: string;
}

export interface Review extends Opinion {
  stars: number;
}

export interface Post extends Opinion {
  replies: Opinion[];
}

/** The stars of the reviews of a book. */
export interface Rating {
  average: number;
  count: number;
}

export interface ReviewsPage {
  rating: Rating | null;
  items: Review[];
  /** What to ask for the older ones with; null when there are none. */
  next: number | null;
  /** Writing is not open: a page from a server that does not say is taken as open. */
  paused?: boolean;
}

export interface PostsPage {
  items: Post[];
  next: number | null;
  /** Writing is not open: a page from a server that does not say is taken as open. */
  paused?: boolean;
}

export interface Ratings {
  ratings: Record<string, Rating>;
}

/** Why the service did not take what was sent. */
export type ErrorCode =
  | 'method'
  | 'origin'
  | 'type'
  | 'large'
  | 'invalid'
  | 'unknown'
  | 'parent'
  | 'limited'
  | 'busy'
  | 'paused'
  | 'closed'
  | 'adult'
  | 'letters'
  | 'name'
  | 'failed';
