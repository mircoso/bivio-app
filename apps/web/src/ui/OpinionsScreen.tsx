/**
 * The opinions of a book: its reviews, and a discussion with one level of replies. They are read
 * and written with a network only; the book needs none of them. What readers wrote is shown as
 * text, never as markup nor as a link.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { forChildren } from '../books/audience';
import { bookText, type Listing } from '../books/listing';
import type { Opinions } from '../opinions/client';
import type { Kind, Opinion, Submission } from '../opinions/contract';
import { useArrival } from './arrival';
import { Average } from './BookRating';
import { AdultQuestion } from './AdultQuestion';
import { OpinionForm } from './OpinionForm';
import { useOnline, useOpinions } from './opinions-context';
import { bookLink } from './route';
import { useBookWords } from './words';

/** A list brought a page at a time, the newest first. */
function useList<Item, Page extends { items: Item[]; next: number | null }>(
  load: (before?: number) => Promise<Page>,
  online: boolean,
) {
  const [page, setPage] = useState<Page | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [bringing, setBringing] = useState(false);

  useEffect(() => {
    if (page || !online) {
      return;
    }
    let current = true;
    load().then(
      (had) => {
        if (current) {
          setPage(had);
          setFailed(false);
        }
      },
      (error: unknown) => {
        console.warn('The opinions cannot be had now', error);
        if (current) {
          setFailed(true);
        }
      },
    );
    return () => {
      current = false;
    };
  }, [load, online, page, attempt]);

  const older = async () => {
    if (!page || page.next === null) {
      return;
    }
    setBringing(true);
    setFailed(false);
    try {
      const had = await load(page.next);
      setPage({ ...had, items: [...page.items, ...had.items] });
    } catch (error) {
      console.warn('The older opinions cannot be had now', error);
      setFailed(true);
    }
    setBringing(false);
  };
  const retry = () => {
    setFailed(false);
    setAttempt((count) => count + 1);
  };
  return { page, failed, bringing, older, retry };
}

/** What a reader wrote; what gives the story away stays closed until it is opened. */
function Said({ one }: { one: Opinion }) {
  const { t } = useTranslation();
  const text = (
    <p className="said" lang={one.language} dir="auto">
      {one.text}
    </p>
  );
  return one.spoiler ? (
    <details>
      <summary>{t('opinions.spoilerShow')}</summary>
      {text}
    </details>
  ) : (
    text
  );
}

function Signed({ one, children }: { one: Opinion; children?: ReactNode }) {
  const { i18n } = useTranslation();
  const day = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeZone: 'UTC' });
  return (
    <>
      <p className="who">
        <bdi>{one.name}</bdi> {children}{' '}
        <time className="aside" dateTime={one.date}>
          {day.format(new Date(one.date))}
        </time>
      </p>
      <Said one={one} />
    </>
  );
}

/** A list that is still on its way. */
function Loading({ list, online }: { list: ReturnType<typeof useList>; online: boolean }) {
  const { t } = useTranslation();
  return !list.page && !list.failed && online ? <p>{t('opinions.loading')}</p> : null;
}

/** The way to the older ones, and what is said when they cannot be had. */
function Older({ list }: { list: ReturnType<typeof useList> }) {
  const { t } = useTranslation();
  if (!list.page || list.page.next === null) {
    return null;
  }
  return (
    <>
      {list.failed && <p role="alert">{t('opinions.unreachable')}</p>}
      <button
        type="button"
        className="quiet"
        disabled={list.bringing}
        onClick={() => void list.older()}
      >
        {t('opinions.older')}
      </button>
    </>
  );
}

/** What is being written: one form at a time. */
interface Writing {
  kind: Kind;
  parent?: number;
}

const REVIEW: Writing = { kind: 'review' };
const POST: Writing = { kind: 'post' };
const replyTo = (parent: number): Writing => ({ kind: 'reply', parent });

function Lists({
  book,
  opinions,
  language,
  readOnly,
}: {
  book: string;
  opinions: Opinions;
  language: string;
  readOnly: boolean;
}) {
  const { t, i18n } = useTranslation();
  const online = useOnline();
  const ids = useId();
  const reviews = useList(
    useCallback((before?: number) => opinions.reviews(book, before), [opinions, book]),
    online,
  );
  const posts = useList(
    useCallback((before?: number) => opinions.posts(book, before), [opinions, book]),
    online,
  );

  const [writing, setWriting] = useState<Writing | null>(null);
  const [adult, setAdult] = useState(opinions.isAdult);
  /** How many times a button to write has been pressed: each time the question is asked anew. */
  const [presses, setPresses] = useState(0);
  const [received, setReceived] = useState(false);
  /** The button the form was opened with, to go back to when it is given up. */
  const opener = useRef<HTMLButtonElement | null>(null);
  const status = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (received) {
      status.current?.focus();
    }
  }, [received]);

  const loaded = reviews.page !== null || posts.page !== null;
  /** The author has not opened writing, or has closed it: the lists say so. */
  const paused = Boolean(reviews.page?.paused || posts.page?.paused);
  /** No form is shown before it is known that what it takes can be sent. */
  const writable = !readOnly && loaded && !paused;
  if (!online && !loaded) {
    return <p className="notice">{t('opinions.offline')}</p>;
  }

  const giveUp = () => {
    setWriting(null);
    opener.current?.focus();
  };

  /** The button that opens a form, and the form under it. */
  const write = (label: string, what: Writing, name?: string) => {
    if (!writable) {
      return null;
    }
    const open = writing?.kind === what.kind && writing.parent === what.parent;
    return (
      <>
        <button
          type="button"
          className={what.parent === undefined ? undefined : 'quiet'}
          aria-expanded={open}
          aria-label={name}
          onClick={(event) => {
            opener.current = event.currentTarget;
            setReceived(false);
            setWriting(what);
            setPresses((before) => before + 1);
          }}
        >
          {label}
        </button>
        {open && !adult && (
          <AdultQuestion
            // A no is not kept, not even for the same button.
            key={presses}
            back={bookLink(book)}
            onYes={() => {
              opinions.declareAdult();
              setAdult(true);
            }}
            onClose={giveUp}
          />
        )}
        {open && adult && (
          <OpinionForm
            {...what}
            language={i18n.language}
            send={(submission: Submission) => opinions.send(book, submission)}
            onSent={() => {
              setWriting(null);
              setReceived(true);
            }}
            onCancel={giveUp}
          />
        )}
      </>
    );
  };

  const rating = reviews.page?.rating;
  // Said once, with one way to try again, whichever of the lists it is.
  const unreachable = [reviews, posts].filter((list) => list.failed && !list.page);

  return (
    <div lang={language}>
      {/* Always here, so that what appears in it is announced. */}
      <p role="status" ref={status} tabIndex={-1} className="received">
        {received && t('opinions.received')}
      </p>

      {unreachable.length > 0 && (
        <div className="notice">
          <p role="alert">{t('opinions.unreachable')}</p>
          <button type="button" onClick={() => unreachable.forEach((list) => list.retry())}>
            {t('opinions.retry')}
          </button>
        </div>
      )}

      {paused && !readOnly && <p className="notice">{t('opinions.notOpen')}</p>}

      <h2 id={`${ids}-reviews`}>{t('opinions.reviews')}</h2>
      {rating && (
        <p>
          <Average rating={rating} />
        </p>
      )}
      {write(t('opinions.writeReview'), REVIEW)}
      <Loading list={reviews} online={online} />
      {reviews.page && reviews.page.items.length === 0 && (
        <p>{t(readOnly || paused ? 'opinions.noneReviews' : 'opinions.noReviews')}</p>
      )}
      {reviews.page && reviews.page.items.length > 0 && (
        <ul className="opinions" aria-labelledby={`${ids}-reviews`}>
          {reviews.page.items.map((review) => (
            <li key={review.id}>
              <Signed one={review}>
                <span className="score">{t('opinions.score', { stars: review.stars })}</span>
              </Signed>
            </li>
          ))}
        </ul>
      )}
      <Older list={reviews} />

      <h2 id={`${ids}-posts`}>{t('opinions.discussion')}</h2>
      {write(t('opinions.writePost'), POST)}
      <Loading list={posts} online={online} />
      {posts.page && posts.page.items.length === 0 && (
        <p>{t(readOnly || paused ? 'opinions.nonePosts' : 'opinions.noPosts')}</p>
      )}
      {posts.page && posts.page.items.length > 0 && (
        <ul className="opinions" aria-labelledby={`${ids}-posts`}>
          {posts.page.items.map((post) => (
            <li key={post.id}>
              <Signed one={post} />
              {post.replies.length > 0 && (
                <ul
                  className="opinions replies"
                  aria-label={t('opinions.repliesTo', { name: post.name })}
                >
                  {post.replies.map((reply) => (
                    <li key={reply.id}>
                      <Signed one={reply} />
                    </li>
                  ))}
                </ul>
              )}
              {write(
                t('opinions.reply'),
                replyTo(post.id),
                t('opinions.replyTo', { name: post.name }),
              )}
            </li>
          ))}
        </ul>
      )}
      <Older list={posts} />
    </div>
  );
}

export interface OpinionsScreenProps {
  book: Listing;
  language: string;
  arrived: boolean;
}

export function OpinionsScreen({ book, language, arrived }: OpinionsScreenProps) {
  const { t, i18n } = useTranslation();
  const opinions = useOpinions();
  const heading = useArrival(arrived);
  const text = bookText(book, language);
  const { marks } = useBookWords(text);
  const title = text(book.story.titleKey);
  const readOnly = forChildren(book.story.audience);

  useEffect(() => {
    document.title = t('opinions.pageTitle', { title });
  });

  return (
    <div className="opinions-page">
      <h1 ref={heading} tabIndex={-1}>
        {t('opinions.title')}
      </h1>
      <p className="tagline" {...marks}>
        {title}
      </p>
      <p>
        <a href={bookLink(book.id)}>{t('opinions.back')}</a>
      </p>
      {readOnly && (
        <>
          <h2>{t('opinions.parents')}</h2>
          <p>{t('opinions.readOnly')}</p>
        </>
      )}
      {opinions ? (
        // A list of one book is not kept for another.
        <Lists
          key={book.id}
          book={book.id}
          opinions={opinions}
          language={i18n.language}
          readOnly={readOnly}
        />
      ) : (
        <p className="notice">{t('opinions.unavailable')}</p>
      )}
    </div>
  );
}
