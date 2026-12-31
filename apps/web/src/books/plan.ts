/**
 * What a map declares of its areas and of the shape of its ways. The file of a book keeps it apart
 * from the story, as it does with what the book says of itself, so that an app installed before it
 * existed, which refuses a map with a key it does not know, can still read the book: it shows the
 * picture whole, and every way as a straight line.
 *
 * Imports nothing that runs: the configuration of the build reads this file too.
 */

export interface MapPlan {
  areas?: unknown;
  /** By the position of each way in the list of the story; null for a straight one. */
  via?: unknown[];
}

interface Mapped {
  map?: { areas?: unknown; ways?: { via?: unknown }[] };
}

/** A way as an app installed before them knows it. */
function straight(way: { via?: unknown }): object {
  const known = { ...way };
  delete known.via;
  return known;
}

/** The story as the file of a book writes it, and what was taken from its map. */
export function takePlan(story: unknown): { story: unknown; plan?: MapPlan } {
  const { map } = story as Mapped;
  const drawn = map?.ways?.some((way) => way.via !== undefined) ?? false;
  if (!map || (map.areas === undefined && !drawn)) {
    return { story };
  }
  const { areas, ways, ...rest } = map;
  return {
    story: {
      ...(story as object),
      map: { ...rest, ...(ways && { ways: ways.map(straight) }) },
    },
    plan: {
      ...(areas !== undefined && { areas }),
      ...(drawn && { via: (ways ?? []).map((way) => way.via ?? null) }),
    },
  };
}

/** The story again with what was kept apart; a file with no plan is read as it is. */
export function withPlan(story: unknown, plan: unknown): unknown {
  const { map } = story as Mapped;
  if (!map || typeof plan !== 'object' || plan === null) {
    return story;
  }
  const { areas, via } = plan as MapPlan;
  return {
    ...(story as object),
    map: {
      ...map,
      ...(areas !== undefined && { areas }),
      ...(via &&
        map.ways && {
          ways: map.ways.map((way, i) => (via[i] ? { ...way, via: via[i] } : way)),
        }),
    },
  };
}
