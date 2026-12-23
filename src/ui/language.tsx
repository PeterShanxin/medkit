import { createContext, useContext } from 'react';
import { english, type Localizer } from '../i18n';

const Context = createContext<Localizer>(english);

/** Text and formats in the chosen language. Components get all visible text here. */
export function useI18n(): Localizer {
  return useContext(Context);
}
