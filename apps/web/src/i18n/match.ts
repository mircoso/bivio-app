/** Choosing among the languages there are. */

const primary = (tag: string) => tag.toLowerCase().split('-')[0];

/** The language of `available` that is `wanted`, or shares its main part. */
export function matchLanguage(wanted: string, available: readonly string[]): string | undefined {
  const exact = available.find((tag) => tag.toLowerCase() === wanted.toLowerCase());
  return exact ?? available.find((tag) => primary(tag) === primary(wanted));
}

/** The first of the languages the reader prefers that is available, or the fallback. */
export function preferredLanguage(
  preferred: readonly string[],
  available: readonly string[],
  fallback: string,
): string {
  for (const wanted of preferred) {
    const found = matchLanguage(wanted, available);
    if (found !== undefined) {
      return found;
    }
  }
  return fallback;
}
