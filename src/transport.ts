import { ApiError, legacyAccess } from './access';
import { docmostI18n } from './docmost/i18n';
import { clearSpaceCachedDrafts } from './draftCache';
export { ApiError } from './access';

const REQUEST_DEADLINE = 30_000;
const networkMessage = () => docmostI18n.t('Could not confirm the server response. Your unsaved work remains in this window. Please try again.');
// The cause keeps a deadline expiry (`TimeoutError`) distinguishable from other network failures.
const networkFailure = (message: string, cause: unknown) => Object.assign(new ApiError(message, 'NETWORK'), { cause });

export const onAccessLost = legacyAccess.onAccessLost;
export const clearAccess = legacyAccess.revoke;
export const onAccessRefresh = legacyAccess.onAccessRefresh;
export const refreshAccess = legacyAccess.refresh;
// Sign-out or an expired session ends the identity, so every space's cached drafts go with it.
function revokeIdentity() { clearSpaceCachedDrafts(); clearAccess(); }

let issuing: Promise<string> | undefined;
function token() {
  const cookie = document.cookie.split('; ').find(value => value.startsWith('XSRF-TOKEN='));
  if (cookie) return Promise.resolve(decodeURIComponent(cookie.slice(11)));
  issuing ??= fetch('/api/csrf', { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(REQUEST_DEADLINE) })
    .then(async response => {
      if (response.status === 401) revokeIdentity(); else if (response.status === 403) clearAccess();
      if (!response.ok) throw new ApiError(docmostI18n.t('Could not prepare the secure request. Please try again.'), 'CSRF');
      const data: { token: string } = await response.json();
      return data.token;
    }).catch(error => { if (error instanceof ApiError) throw error; throw networkFailure(docmostI18n.t('Could not connect to the server. Please try again.'), error); }).finally(() => { issuing = undefined; });
  return issuing;
}

export async function request(path: string, init: RequestInit = {}, scope: 'core' | 'extension' = 'core') {
  const method = (init.method ?? 'GET').toUpperCase();
  // KMS official HTTP transport standard (ADR 0012): POST /graphql for all business/control operations,
  // and /api/files for binary upload/download only (no DELETE /api/files/{id} or ad-hoc JSON REST).
  const allowed = (path === '/graphql' && method === 'POST')
    || (path === '/api/files' && method === 'POST')
    || (path.startsWith('/api/files/') && path.length > '/api/files/'.length && (method === 'GET' || method === 'PUT'));
  if (!allowed) throw new ApiError(docmostI18n.t('This request is not allowed.'), 'INVALID_PATH');
  const epoch = legacyAccess.generation;
  const deadline = AbortSignal.timeout(REQUEST_DEADLINE);
  const signal = init.signal ? AbortSignal.any([init.signal, deadline]) : deadline;
  const headers = new Headers(init.headers);
  headers.set('Accept-Language', 'ko-KR');
  if (method !== 'GET') headers.set('X-XSRF-TOKEN', await token());
  if (epoch !== legacyAccess.generation) throw new ApiError(docmostI18n.t('Access permissions have changed.'), 'ACCESS_DENIED');
  let response: Response;
  const send = (keepalive?: boolean) => fetch(path, { ...init, headers, signal, credentials: 'same-origin', cache: 'no-store', ...(keepalive === undefined ? {} : { keepalive }) });
  try {
    // A browser limits what may outlive the page; a refusal for that reason sends the same request once more the usual way.
    response = await send(init.keepalive).catch(error => { if (init.keepalive && !signal.aborted && navigator.onLine !== false) return send(false); throw error; });
  } catch (error) { throw networkFailure(networkMessage(), error); }
  if (response.status === 401 || response.status === 403) {
    if (response.status === 401) revokeIdentity(); else if (scope === 'core') clearAccess();
    throw new ApiError(scope === 'extension' && response.status === 403 ? docmostI18n.t('Check your access to this feature.') : docmostI18n.t('Check your sign-in or access permissions. Open material has been cleared.'), 'ACCESS_DENIED');
  }
  if (epoch !== legacyAccess.generation) throw new ApiError(docmostI18n.t('Access permissions have changed.'), 'ACCESS_DENIED');
  if (!response.ok) {
    const problem = await response.json().catch(() => null) as { detail?: string } | null;
    const code = response.status === 404 ? 'NOT_FOUND' : response.status === 409 ? 'CONFLICT' : 'REQUEST_FAILED';
    throw new ApiError(problem?.detail || (response.status === 409 ? docmostI18n.t('Another change was saved first. Your content is kept; check the latest version.') : docmostI18n.t('The request could not be processed.')), code);
  }
  return response;
}

/** The browser lets requests up to 64 KB finish after their page is closed. */
const KEEPALIVE_LIMIT = 60_000;
export const survivesClosing = (body: string) => new Blob([body]).size <= KEEPALIVE_LIMIT;

export async function graphql<T>(query: string, variables: object = {}, scope: 'core' | 'extension' = 'core', keepalive = false): Promise<T> {
  const epoch = legacyAccess.generation;
  const payload = JSON.stringify({ query, variables });
  const response = await request('/graphql', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, ...(keepalive && survivesClosing(payload) ? { keepalive } : {}) }, scope);
  let body: { data?: T; errors?: { message: string; extensions?: { code?: string; classification?: string; field?: string } }[] };
  try { body = await response.json(); } catch (error) {
    if (epoch !== legacyAccess.generation) throw new ApiError(docmostI18n.t('Access permissions have changed.'), 'ACCESS_DENIED');
    // A malformed JSON response remains a parse failure; an interrupted stream leaves a mutation's outcome uncertain.
    if (error instanceof ApiError || (typeof error === 'object' && error !== null && 'name' in error && error.name === 'SyntaxError')) throw error;
    throw networkFailure(networkMessage(), error);
  }
  if (epoch !== legacyAccess.generation) throw new ApiError(docmostI18n.t('Access permissions have changed.'), 'ACCESS_DENIED');
  if (body.errors?.length) {
    const failure = body.errors[0];
    const code = failure.extensions?.code || failure.extensions?.classification || 'GRAPHQL';
    if (['UNAUTHORIZED', 'UNAUTHENTICATED'].includes(code)) revokeIdentity();
    else if (scope === 'core' && ['FORBIDDEN', 'ACCESS_DENIED'].includes(code)) clearAccess();
    throw new ApiError(failure.message, code, failure.extensions?.field);
  }
  if (!body.data) throw new ApiError(docmostI18n.t('The server response was empty.'), 'EMPTY_RESPONSE');
  return body.data;
}
