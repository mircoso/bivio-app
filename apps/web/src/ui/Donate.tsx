/** The ways to support the app: a link, and an invitation when a book has been read to an ending. */
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Donation } from '../support/donation';
import { DONATE_URL, OUTSIDE } from '../support/links';
import { useCounter } from './counting';

export function DonateLink() {
  const { t } = useTranslation();
  const counter = useCounter();
  return (
    <a
      className="donate"
      href={DONATE_URL}
      {...OUTSIDE}
      onClick={counter.donate}
      // The middle button opens the link too, and says so apart.
      onAuxClick={(event) => event.button === 1 && counter.donate()}
    >
      {t('support.link')}
    </a>
  );
}

export function DonateInvite({ donation }: { donation: Donation }) {
  const { t } = useTranslation();
  const titleId = useId();
  // Decided once, as the ending is reached: it stays until the reader leaves it or closes it.
  const [open, setOpen] = useState(donation.due);
  useEffect(() => {
    if (open) {
      donation.shown();
    }
  }, [open, donation]);

  if (!open) {
    return null;
  }
  const close = () => {
    setOpen(false);
    // The control that had the focus is going: the page of the ending takes it.
    document.querySelector<HTMLElement>('.page')?.focus({ preventScroll: true });
  };

  return (
    <section className="notice support" aria-labelledby={titleId}>
      <h2 id={titleId}>{t('support.title')}</h2>
      <p>{t('support.invite')}</p>
      <div className="row">
        <DonateLink />
        <button type="button" className="quiet" onClick={close}>
          {t('support.later')}
        </button>
        <button
          type="button"
          className="quiet"
          onClick={() => {
            donation.never();
            close();
          }}
        >
          {t('support.never')}
        </button>
      </div>
    </section>
  );
}
