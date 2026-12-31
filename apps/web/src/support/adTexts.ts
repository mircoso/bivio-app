/** The texts of the adverts: one `ads.<language>.json` for each language of the interface. */
const files = import.meta.glob<{ without: Record<string, unknown> } & Record<string, unknown>>(
  './ads.*.json',
  { eager: true, import: 'default' },
);

/** A function: nothing of them is left in a build without adverts. */
export const adTexts = () =>
  Object.fromEntries(
    Object.entries(files).map(([path, texts]) => [
      path.slice('./ads.'.length, -'.json'.length),
      texts,
    ]),
  );
