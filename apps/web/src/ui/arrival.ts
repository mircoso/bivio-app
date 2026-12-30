/**
 * A screen reached from another one takes the focus on its title, so that it is not left on a
 * control that is gone. The first screen of a visit is left to the browser.
 */
import { useEffect, useRef, useState } from 'react';

export function useArrival(arrived: boolean) {
  const title = useRef<HTMLHeadingElement>(null);
  // Only the arrival counts: what happens on the screen later moves the focus by itself.
  const [onMount] = useState(arrived);
  useEffect(() => {
    if (onMount) {
      title.current?.focus();
    }
  }, [onMount]);
  return title;
}
