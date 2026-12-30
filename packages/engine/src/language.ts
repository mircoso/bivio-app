/**
 * Language tags as BCP 47 writes them, without extensions or private parts: `it`, `pt-BR`,
 * `zh-Hant-TW`. A name that passes can be given to the platform to name or format the language.
 */
const TAG =
  /^[a-z]{2,3}(-[A-Za-z]{4})?(-(?:[A-Za-z]{2}|\d{3}))?((?:-(?:[A-Za-z0-9]{5,8}|\d[A-Za-z0-9]{3}))*)$/;

export function isLanguageTag(tag: string): boolean {
  const variants = TAG.exec(tag)?.[3]?.toLowerCase().split('-').slice(1);
  // The same variant cannot be given twice.
  return variants !== undefined && new Set(variants).size === variants.length;
}
