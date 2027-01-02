/**
 * The address of the privacy page, which the build writes (`build/privacy.ts`) and the app links.
 * As for the pages of the books, the page in the first language bears the name alone.
 */
export const PRIVACY_LANGUAGE = 'it';

export const privacyPath = (language: string) =>
  language === PRIVACY_LANGUAGE ? 'privacy' : `privacy-${language}`;
