// ─────────────────────────────────────────────────────────────
//  App configuration. This is the only file you normally edit.
//
//  You can also override any value without touching this file by
//  defining window.MAILBOX_CONFIG before js/app.js loads, e.g.
//
//    <script>window.MAILBOX_CONFIG = { useMock: false, apiBase: "https://api.example.com" }</script>
// ─────────────────────────────────────────────────────────────

const defaults = {
  // Name shown in the top-left corner and the browser tab.
  appName: 'Mailbox',

  // Base URL of YOUR backend. Every request goes to `${apiBase}/inboxes/...`.
  // Relative ("/api") works when the frontend and backend share a domain.
  apiBase: '/api',

  // true  = use the built-in fake server in js/mock.js (no backend needed).
  // false = send real HTTP requests to apiBase.
  useMock: true,

  // Restrict which domains visitors can type, e.g. ['mydomain.com'].
  // Empty = accept any domain (your backend still decides with 404).
  allowedDomains: [],

  // Messages per page in the list.
  pageSize: 25,

  // Check for new mail every N seconds while the tab is visible. 0 = off.
  pollSeconds: 15,

  // Block remote images in emails until the reader clicks "Show images".
  // Protects visitors from tracking pixels.
  blockRemoteImages: true,

  // Request timeout in milliseconds.
  timeoutMs: 15000,

  // Sent with fetch(). Use 'include' if your backend relies on cookies
  // from another domain.
  credentials: 'same-origin',

  // Extra headers for every request, e.g. your own app-wide auth.
  // A function so it can read a token at request time.
  extraHeaders: () => ({}),

  // Public base URL shown on the API docs page (#api).
  publicApiBase: 'https://api.yourdomain.com',

};

export const config = Object.freeze({ ...defaults, ...(globalThis.MAILBOX_CONFIG || {}) });
