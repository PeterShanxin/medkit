import type { Localizer } from '../../src/i18n';
import type { OAuth } from './oauth';

const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        char
      ]!,
  );

function page(
  { language }: Localizer,
  title: string,
  heading: string,
  body: string,
) {
  return `<!doctype html><html lang="${language}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title><style>body{font:17px system-ui;background:#f6f5ef;color:#18392c;margin:0;padding:24px;text-wrap:pretty}main{max-width:520px;margin:9vh auto}h1{font:36px Georgia}:lang(zh) h1{font-family:system-ui}p{line-height:1.6}label{display:block;margin:24px 0}input[type=password]{display:block;box-sizing:border-box;width:100%;padding:14px;margin-top:10px;border:1px solid #68766e;border-radius:8px;font:inherit}button{padding:14px 22px;font:inherit;border:1px solid #315d4a;border-radius:8px;cursor:pointer;background:#315d4a;color:white;margin:10px 12px 0 0}button[value=deny]{background:transparent;color:#315d4a}small{display:block;line-height:1.5}</style><main><p>medkit</p><h1>${escape(heading)}</h1>${body}</main></html>`;
}

export async function consentPage(
  oauth: OAuth,
  request: string,
  signedIn: boolean,
  githubLogin: boolean,
  subject: string | undefined,
  i18n: Localizer,
) {
  const { tr } = i18n;
  const pending = await oauth.pending(request);
  const scopes = pending.scopes
    .filter((scope) => scope !== 'records:write')
    .map((scope) => `<li>${escape(tr(`consent.scope_${scope}`))}</li>`)
    .join('');
  const github =
    !signedIn && githubLogin
      ? `<form method="post" action="/api/login/github"><input type="hidden" name="returnTo" value="${escape('/connect/consent?request=' + request)}"><input type="hidden" name="redirect" value="yes"><button>${escape(tr('common.signInWithGitHub'))}</button><p>${escape(tr('consent.signInFirst'))}</p></form>`
      : '';
  const key = signedIn
    ? ''
    : `<label>${escape(tr('consent.accessKey'))}<input type="password" name="key" autocomplete="off" required maxlength="100"></label>`;
  const write = pending.scopes.includes('records:write')
    ? `<label><input type="checkbox" name="allowWrite" value="yes"> ${escape(tr('consent.allowWrite'))}</label><small>${escape(tr('consent.allowWriteDetail'))}</small>`
    : '';
  return page(
    i18n,
    tr('consent.pageTitle'),
    tr('consent.heading', { client: pending.clientName }),
    `<p>${escape(tr('consent.introduction'))}</p><ul>${scopes}</ul>${github}<form method="post" action="/connect/approve"><input type="hidden" name="request" value="${escape(request)}"><input type="hidden" name="expectedSubject" value="${escape(subject ?? 'signed-out')}">${key}${write}<p>${escape(tr('consent.duration'))}</p><button name="decision" value="allow">${escape(tr('consent.connect'))}</button><button name="decision" value="deny" formnovalidate>${escape(tr('consent.deny'))}</button></form>`,
  );
}

/** For a browser that opened a connection page which failed. */
export function consentErrorPage(message: string, i18n: Localizer) {
  return page(
    i18n,
    i18n.tr('consent.pageTitle'),
    i18n.tr('consent.failedTitle'),
    `<p>${escape(message)}</p>`,
  );
}
