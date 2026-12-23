import type { Request } from 'express';
import {
  english,
  languages,
  localizer,
  matchLanguage,
  type Localizer,
} from '../../src/i18n';

/** Set by the Web app when a person chooses a language there. */
const languageCookie = /(?:^|;\s*)medkit_language=([^;]*)/;

function acceptedLanguages(header = ''): string[] {
  return header
    .split(',')
    .map((part) => {
      const [tag = '', ...options] = part.trim().split(';');
      const quality = options
        .map((option) => /^\s*q=([\d.]+)\s*$/.exec(option)?.[1])
        .find(Boolean);
      return { tag, quality: Number(quality ?? 1) };
    })
    .filter(({ tag, quality }) => tag && quality > 0)
    .sort((a, b) => b.quality - a.quality)
    .map(({ tag }) => tag);
}

/** The language for a page or error shown in this browser. */
export function requestLocalizer(req: Request): Localizer {
  const chosen = languageCookie.exec(req.headers.cookie ?? '')?.[1];
  const language =
    languages.find((item) => item === chosen) ??
    matchLanguage(acceptedLanguages(req.headers['accept-language']));
  return language ? localizer(language) : english;
}
