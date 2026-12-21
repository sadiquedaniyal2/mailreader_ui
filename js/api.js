// ─────────────────────────────────────────────────────────────
//  API client — the ONE place the UI talks to the backend.
//
//  Every function here maps to one endpoint in docs/API.md.
//  With config.useMock = true the same requests are answered by
//  js/mock.js, so the UI behaves exactly as it will against your
//  real server. To go live: set useMock:false and apiBase in config.js.
// ─────────────────────────────────────────────────────────────

import { config } from './config.js';
import { mockFetch } from './mock.js';

/** Error thrown for every failed call. `status` 0 means network failure. */
export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message || code || 'Request failed');
    this.name = 'ApiError';
    this.status = status;
    this.code = code || 'error';
    this.details = details;
  }
}

const enc = (s) => encodeURIComponent(s);
const inboxPath = (address) => `/inboxes/${enc(address.trim().toLowerCase())}`;

async function request(method, path, opts = {}) {
  const { query, body, token, signal, expect = 'json', retry = method === 'GET' ? 1 : 0 } = opts;

  const base = config.useMock ? 'https://mock.local/api' : config.apiBase.replace(/\/+$/, '');
  const url = new URL(base + path, globalThis.location?.href || 'https://mock.local/');
  for (const [k, v] of Object.entries(query || {})) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }

  const headers = { Accept: expect === 'json' ? 'application/json' : '*/*', ...config.extraHeaders() };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  // Timeout + caller cancellation share one controller.
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new DOMException('Timed out', 'TimeoutError')), config.timeoutMs);
  const onAbort = () => ctrl.abort(signal.reason);
  if (signal) {
    if (signal.aborted) ctrl.abort(signal.reason);
    else signal.addEventListener('abort', onAbort, { once: true });
  }

  const init = {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: ctrl.signal,
    credentials: config.credentials,
  };

  let res;
  try {
    res = config.useMock ? await mockFetch(url, init) : await fetch(url, init);
  } catch (err) {
    if (signal?.aborted) throw err; // caller cancelled: let them ignore it
    if (retry > 0) {
      await new Promise((r) => setTimeout(r, 600));
      return request(method, path, { ...opts, retry: retry - 1 });
    }
    const timedOut = err?.name === 'TimeoutError' || ctrl.signal.reason?.name === 'TimeoutError';
    throw new ApiError(0, timedOut ? 'timeout' : 'network', timedOut ? 'The server took too long to answer.' : "Can't reach the server.");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }

  if (!res.ok) {
    if (res.status >= 500 && retry > 0) {
      await new Promise((r) => setTimeout(r, 600));
      return request(method, path, { ...opts, retry: retry - 1 });
    }
    let payload = null;
    try { payload = await res.json(); } catch { /* not JSON */ }
    const e = payload?.error || {};
    throw new ApiError(res.status, e.code || `http_${res.status}`, e.message || res.statusText, e.details);
  }

  if (res.status === 204 || expect === 'none') return null;
  if (expect === 'blob') return res.blob();
  return res.json();
}

// ── Public API ───────────────────────────────────────────────
//  Sign-in: POST /auth/login with { address, password } returns a token.
//  Every other inbox call sends that token as  Authorization: Bearer <token>.
//  The password itself is never stored by the frontend.

export const api = {
  /** POST /auth/login { address, password } → { address, token, expiresAt? }. 401 invalid_credentials. */
  login: (address, password, { signal } = {}) =>
    request('POST', '/auth/login', { body: { address: address.trim().toLowerCase(), password }, signal, retry: 0 }),

  /** POST /auth/logout → 204. Called when someone removes an address. */
  logout: (token) => request('POST', '/auth/logout', { token, body: {}, expect: 'none', retry: 0 }),

  /** GET /domains → { domains: string[] } — which domains you serve (optional). */
  listDomains: ({ signal } = {}) => request('GET', '/domains', { signal }),

  /** GET /inboxes/:address → { address, total, unreadCount } */
  getInbox: (address, { token, signal } = {}) => request('GET', inboxPath(address), { token, signal }),

  /** POST /inboxes/summary { inboxes: [{ address, token }] } → counts for many inboxes in one call. */
  summary: (entries, { signal } = {}) =>
    request('POST', '/inboxes/summary', { body: { inboxes: entries.map(({ address, token }) => ({ address, token })) }, signal, retry: 0 }),

  /** GET /inboxes/:address/messages?limit&cursor&q → MessagePage */
  listMessages: (address, { token, cursor, q, limit = config.pageSize, signal } = {}) =>
    request('GET', `${inboxPath(address)}/messages`, { token, signal, query: { limit, cursor, q } }),

  /** GET /inboxes/:address/messages/:id → Message (bodies, headers, attachments) */
  getMessage: (address, id, { token, signal } = {}) =>
    request('GET', `${inboxPath(address)}/messages/${enc(id)}`, { token, signal }),

  /** PATCH /inboxes/:address/messages/:id { read } → MessageSummary */
  setRead: (address, id, read, { token } = {}) =>
    request('PATCH', `${inboxPath(address)}/messages/${enc(id)}`, { token, body: { read: !!read } }),

  /** DELETE /inboxes/:address/messages/:id → 204 */
  deleteMessage: (address, id, { token } = {}) =>
    request('DELETE', `${inboxPath(address)}/messages/${enc(id)}`, { token, expect: 'none' }),

  /** GET /inboxes/:address/messages/:id/attachments/:attachmentId → file bytes */
  downloadAttachment: (address, id, attachmentId, { token, signal } = {}) =>
    request('GET', `${inboxPath(address)}/messages/${enc(id)}/attachments/${enc(attachmentId)}`, { token, signal, expect: 'blob' }),
};

/** Turn any error into one short sentence for people. */
export function describeError(err) {
  if (!(err instanceof ApiError)) return 'Something went wrong. Please try again.';
  switch (err.code) {
    case 'network': return "Can't reach the mail server. Check your connection and try again.";
    case 'timeout': return 'The mail server is taking too long. Try again in a moment.';
    case 'inbox_not_found': return "This address isn't one of ours. Check the spelling.";
    case 'invalid_credentials': return 'Wrong email or password.';
    case 'unauthorized': return 'You were signed out of this inbox. Sign in again.';
    case 'message_not_found': return 'This email was deleted or has expired.';
    case 'rate_limited': return 'Too many requests. Wait a few seconds and try again.';
  }
  if (err.status === 401) return 'You were signed out of this inbox. Sign in again.';
  if (err.status === 403) return "You don't have access to this inbox.";
  if (err.status === 404) return 'Not found.';
  if (err.status === 429) return 'Too many requests. Wait a few seconds and try again.';
  if (err.status >= 500) return 'The mail server had a problem. Try again in a moment.';
  return err.message || 'Something went wrong.';
}
