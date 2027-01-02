/** The texts of the adverts, added to those of the interface only where there is an advert. */
import { useTranslation } from 'react-i18next';
import { adTexts } from '../support/adTexts';

const NAMESPACE = 'adverts';

export function useAdTexts() {
  const { i18n } = useTranslation();
  if (!i18n.hasResourceBundle('en', NAMESPACE)) {
    for (const [language, texts] of Object.entries(adTexts())) {
      i18n.addResourceBundle(language, NAMESPACE, texts);
    }
  }
  return i18n.getFixedT(null, NAMESPACE);
}
