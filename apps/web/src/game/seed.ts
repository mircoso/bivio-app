/**
 * Where the seed of a new game comes from. It is random, except in builds made for automated
 * tests, where `?seed=` in the address fixes it so that the dice fall the same way each time.
 */
export function seedSource(search: string, mayFix: boolean): () => number {
  const given = new URLSearchParams(search).get('seed');
  if (mayFix && given !== null && /^\d+$/.test(given)) {
    const seed = Number(given);
    return () => seed;
  }
  return () => crypto.getRandomValues(new Uint32Array(1))[0] as number;
}
