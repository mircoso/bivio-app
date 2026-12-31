/** The service of the opinions, at hand for the screens; null in a copy that has none. */
import { createContext, useContext, useSyncExternalStore } from 'react';
import type { Opinions } from '../opinions/client';

export const OpinionsContext = createContext<Opinions | null>(null);
export const useOpinions = () => useContext(OpinionsContext);

const watch = (changed: () => void) => {
  window.addEventListener('online', changed);
  window.addEventListener('offline', changed);
  return () => {
    window.removeEventListener('online', changed);
    window.removeEventListener('offline', changed);
  };
};

/** Whether the browser says there is a network. */
export const useOnline = () => useSyncExternalStore(watch, () => navigator.onLine);
