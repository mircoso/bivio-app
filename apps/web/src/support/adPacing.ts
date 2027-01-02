/** How often a page that is read has an advert in it: kept for the visit, never on the device. */

export interface Pacing {
  /**
   * Where the advert of a page goes, or null for none. `page` is the same object for as long as
   * the page is the same drawing of it: it is decided once, and asking again changes nothing.
   * `find` says where one could go, if anywhere.
   */
  place: (page: object, id: string, find: () => number | null) => number | null;
  /** Back to how a visit begins: for the tests. */
  reset: () => void;
}

/** At most one page in `every()`, whichever page one starts to count from. */
export function createPacing(every: () => number): Pacing {
  /** The pages read since the last advert, or since the visit began. */
  let since = 0;
  let last: { page: object; id: string; at: number | null } | null = null;

  return {
    place(page, id, find) {
      if (last?.page === page) {
        return last.at;
      }
      let at: number | null = null;
      if (last?.id !== id) {
        since += 1;
        at = since >= every() ? find() : null;
        if (at !== null) {
          since = 0;
        }
      }
      last = { page, id, at };
      return at;
    },
    reset() {
      since = 0;
      last = null;
    },
  };
}
