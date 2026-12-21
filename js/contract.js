// The API contract, as data. The in-app docs page (#api) is drawn from
// this list, and docs/API.md says the same thing in prose.

const summaryExample = {
  id: 'm_8f2k1', from: { name: 'Northwind Cloud', address: 'no-reply@northwind.example' },
  to: [{ name: '', address: 'hello@yourdomain.com' }], subject: 'Confirm your Northwind account',
  snippet: 'Use this code to finish signing in: 482913…', receivedAt: '2026-12-21T05:20:11Z',
  read: false, hasAttachments: false, size: 4210, code: '482913',
};

const messageExample = {
  ...summaryExample,
  html: '<p>Use this code to finish signing in: <b>482913</b></p><p><a href="https://northwind.example/verify?t=abc">Verify email</a></p>',
  text: 'Use this code to finish signing in: 482913\n\nVerify email: https://northwind.example/verify?t=abc',
  links: [
    { text: 'Verify email', url: 'https://northwind.example/verify?t=abc', kind: 'button' },
    { text: 'Help center', url: 'https://northwind.example/help', kind: 'link' },
  ],
  headers: [{ name: 'Message-ID', value: '<abc@northwind.example>' }],
  attachments: [],
};

export const endpoints = [
  {
    id: 'login', method: 'POST', path: '/auth/login',
    title: 'Sign in',
    about: 'Exchange an address and its password for a token. Use the token on every other request for that address. The web inbox never stores the password, only the token.',
    body: { address: 'hello@yourdomain.com', password: '••••••••' },
    response: { address: 'hello@yourdomain.com', token: 'tok_3f9a1c…', expiresAt: '2027-01-20T05:00:00Z' },
    errors: ['401 invalid_credentials', '429 rate_limited'],
  },
  {
    id: 'logout', method: 'POST', path: '/auth/logout',
    title: 'Sign out',
    about: 'Ends the session for the token in the Authorization header. Returns 204.',
  },
  {
    id: 'get-inbox', method: 'GET', path: '/inboxes/{address}',
    title: 'Check an inbox',
    about: 'Total and unread counts for one inbox.',
    response: { address: 'hello@yourdomain.com', createdAt: '2026-11-21T09:00:00Z', total: 12, unreadCount: 3 },
    errors: ['401 unauthorized', '404 inbox_not_found'],
  },
  {
    id: 'list-messages', method: 'GET', path: '/inboxes/{address}/messages',
    title: 'List messages',
    about: 'Newest first. All filters are optional and combine with AND. Pass nextCursor back as cursor to get the next page; null means there are no more.',
    params: [
      ['from', 'string', 'Only mail from this sender. A full address (no-reply@northwind.example) matches exactly; a domain (northwind.example or @northwind.example) matches any sender there.'],
      ['subject', 'string', 'Only mail whose subject contains this text. Case-insensitive.'],
      ['since', 'string', 'Only mail received at or after this time (ISO 8601).'],
      ['unread', 'boolean', 'true returns unread mail only.'],
      ['q', 'string', 'Free-text search across subject, sender and body.'],
      ['limit', 'number', 'Page size, 1 to 100. Default 25.'],
      ['cursor', 'string', 'Opaque value from the previous page.'],
    ],
    example: '?from=no-reply%40northwind.example&limit=10',
    response: { address: 'hello@yourdomain.com', messages: [summaryExample], nextCursor: null, total: 1, unreadCount: 1 },
  },
  {
    id: 'latest-message', method: 'GET', path: '/inboxes/{address}/messages/latest',
    title: 'Get the latest message',
    about: 'The newest message that matches the filters, in full: bodies, links and code included. Takes the same from, subject, since and unread filters as List messages. Add wait (seconds, up to 60) to hold the request open until a matching email arrives; useful right after you trigger a sign-up or a password reset.',
    params: [
      ['from', 'string', 'Sender address or domain, as in List messages.'],
      ['subject', 'string', 'Text the subject must contain.'],
      ['since', 'string', 'Ignore mail received before this time (ISO 8601).'],
      ['wait', 'number', 'Seconds to wait for a match, 0 to 60. Default 0 (answer at once).'],
    ],
    example: '?from=northwind.example&wait=30',
    response: messageExample,
    errors: ['404 no_matching_message (nothing matched, or wait ran out)'],
  },
  {
    id: 'get-message', method: 'GET', path: '/inboxes/{address}/messages/{id}',
    title: 'Read one message',
    about: 'Everything in a list item, plus the bodies, every link, headers and attachments. html may be null for plain-text mail.',
    response: messageExample,
    errors: ['404 message_not_found'],
  },
  {
    id: 'get-links', method: 'GET', path: '/inboxes/{address}/messages/{id}/links',
    title: 'Get the links in a message',
    about: 'Every link in the email, in reading order, with its visible text. kind is button when the link is styled as a button (a filled or bordered link), otherwise link. Filter with text (the visible text contains this, case-insensitive) or host (the URL is on this domain).',
    params: [
      ['text', 'string', 'Only links whose visible text contains this, e.g. Verify.'],
      ['host', 'string', 'Only links to this domain, e.g. northwind.example.'],
    ],
    example: '?text=verify',
    response: { links: [messageExample.links[0]] },
    errors: ['404 message_not_found'],
  },
  {
    id: 'set-read', method: 'PATCH', path: '/inboxes/{address}/messages/{id}',
    title: 'Mark read or unread',
    about: 'The web inbox marks a message read when it is opened, and can mark it unread again.',
    body: { read: true },
    response: { id: 'm_8f2k1', read: true, '…': 'all MessageSummary fields' },
  },
  {
    id: 'delete-message', method: 'DELETE', path: '/inboxes/{address}/messages/{id}',
    title: 'Delete a message',
    about: 'Returns 204 with no body. The web inbox waits 5 seconds, with an Undo button, before it sends this.',
  },
  {
    id: 'attachment', method: 'GET', path: '/inboxes/{address}/messages/{id}/attachments/{attachmentId}',
    title: 'Download an attachment',
    about: 'Returns the raw file. Set Content-Type and Content-Disposition: attachment; filename="…".',
  },
  {
    id: 'summary', method: 'POST', path: '/inboxes/summary',
    title: 'Counts for many inboxes',
    about: 'Unread counts for the sidebar when someone is signed in to many addresses, in one call. Up to 200 per call, each with its own token. An address that fails gets an error object instead of counts; the call itself still returns 200.',
    body: { inboxes: [{ address: 'hello@yourdomain.com', token: 'tok_3f9a…' }, { address: 'shop@yourdomain.com', token: 'tok_81bd…' }] },
    response: { inboxes: [{ address: 'hello@yourdomain.com', total: 12, unreadCount: 3 }, { address: 'shop@yourdomain.com', error: { code: 'unauthorized' } }] },
  },
  {
    id: 'domains', method: 'GET', path: '/domains',
    title: 'List your domains (optional)',
    about: 'Lets your API users see which domains you serve.',
    response: { domains: ['yourdomain.com'] },
  },
];

// Short how-tos shown above the endpoint reference.
export const recipes = [
  {
    id: 'recipe-sender',
    title: 'Read mail from one sender',
    about: 'Sign in once, then filter the list by sender address or domain.',
    steps: [
      ['Sign in', 'curl -X POST "{base}/auth/login" \\\n  -H "Content-Type: application/json" \\\n  -d \'{"address":"hello@yourdomain.com","password":"YOUR_PASSWORD"}\''],
      ['List their mail', 'curl "{base}/inboxes/hello%40yourdomain.com/messages?from=no-reply%40northwind.example" \\\n  -H "Authorization: Bearer YOUR_TOKEN"'],
    ],
  },
  {
    id: 'recipe-link',
    title: 'Get the verify button from the newest email',
    about: 'Wait up to 30 seconds for the next email from that sender, then take the link whose text says Verify.',
    steps: [
      ['Latest matching email', 'curl "{base}/inboxes/hello%40yourdomain.com/messages/latest?from=northwind.example&since=2026-12-21T06:30:00Z&wait=30" \\\n  -H "Authorization: Bearer YOUR_TOKEN"'],
      ['Just the button', 'curl "{base}/inboxes/hello%40yourdomain.com/messages/m_8f2k1/links?text=verify" \\\n  -H "Authorization: Bearer YOUR_TOKEN"'],
    ],
    note: 'The latest-message response already includes links and code, so one call is often enough.',
  },
  {
    id: 'recipe-code',
    title: 'Get a verification code',
    about: 'Every message has a code field: the one-time code found in the subject or body, or null when there is none.',
    steps: [
      ['Code from the newest email', 'curl "{base}/inboxes/hello%40yourdomain.com/messages/latest?from=northwind.example&wait=30" \\\n  -H "Authorization: Bearer YOUR_TOKEN"\n\n# → { ..., "code": "482913" }'],
    ],
  },
];
