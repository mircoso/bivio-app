/** The counter of visits, at hand for the screens that have something to tell it. */
import { createContext, useContext } from 'react';
import { NO_COUNTER } from '../counter/deferred';

export const CounterContext = createContext(NO_COUNTER);
export const useCounter = () => useContext(CounterContext);
