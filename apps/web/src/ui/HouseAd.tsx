/** An advert of the house. Brought only where one is shown. */
import { useEffect, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { bookText, type Listing } from '../books/listing';
import { advertHooks, type AdSlotName } from '../support/ads';
import { linkAttributes, type Chosen } from '../support/adRules';
import { adTexts } from '../support/adTexts';
import { bookLink } from './route';

const NAMESPACE = 'adverts';

export interface HouseAdProps {
  chosen: Chosen<Listing>;
  slot: AdSlotName;
}

export function HouseAd({ chosen, slot }: HouseAdProps) {
  const { i18n } = useTranslation();
  const labelId = useId();
  const textId = useId();
  if (!i18n.hasResourceBundle('en', NAMESPACE)) {
    for (const [language, texts] of Object.entries(adTexts())) {
      i18n.addResourceBundle(language, NAMESPACE, texts);
    }
  }
  const t = i18n.getFixedT(null, NAMESPACE);

  const { id, kind } = chosen;
  useEffect(() => advertHooks.onAdvertShown({ id, slot }), [id, slot]);

  // A book is told with its own title and cover; the rest with what the configuration says.
  let title: string;
  let text: string;
  let href: string;
  let picture: string | undefined;
  /** The language of the title, when it is a book's own. */
  let written: string | undefined;
  if (chosen.kind === 'book') {
    const { book } = chosen;
    const words = bookText(book, i18n.language);
    const { cover } = book.story;
    title = words(book.story.titleKey);
    written = words.language;
    text = t('book.text');
    href = bookLink(id);
    picture = cover && book.images.get(cover.src);
  } else {
    const { ad } = chosen;
    title = t(ad.titleKey);
    text = t(ad.textKey);
    href = ad.href;
    picture = ad.image;
  }

  return (
    <section className="ad" aria-labelledby={labelId}>
      <p className="ad-label" id={labelId}>
        {t('label')}
      </p>
      <div className="ad-body">
        {picture !== undefined && (
          // Said by the title beside it.
          <img src={picture} alt="" width={400} height={600} decoding="async" />
        )}
        <div>
          <a
            href={href}
            {...linkAttributes(kind)}
            aria-label={t('name', { title })}
            aria-describedby={textId}
            onClick={() => advertHooks.onAdvertFollowed({ id, slot })}
          >
            <span lang={written} dir={written && i18n.dir(written)}>
              {title}
            </span>
          </a>
          <p id={textId}>{text}</p>
        </div>
      </div>
    </section>
  );
}
