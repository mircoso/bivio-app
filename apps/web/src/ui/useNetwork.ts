/** What the network is to the place of an advert. */
import { useState, useSyncExternalStore } from 'react';

const subscribe = (changed: () => void) => {
  window.addEventListener('online', changed);
  window.addEventListener('offline', changed);
  return () => {
    window.removeEventListener('online', changed);
    window.removeEventListener('offline', changed);
  };
};

export const useOnline = () => useSyncExternalStore(subscribe, () => navigator.onLine);

/**
 * A screen shown with no network has no place for an advert. One that loses it keeps the room, so
 * that nothing moves under the reader's eyes, and shows nothing in it until it is drawn anew.
 */
export function useNetwork() {
  const online = useOnline();
  const [arrived] = useState(online);
  const [lost, setLost] = useState(false);
  if (!online && !lost) {
    setLost(true);
  }
  return { arrived, lost };
}
