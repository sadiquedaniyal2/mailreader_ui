# Inbox API contract

This is what the frontend expects from your backend. The in-app page at `#api` shows the same thing with copyable examples.

- Base URL: `apiBase` in `js/config.js` (default `/api`).
- JSON in and out, except attachment downloads.
- The address goes in the path, URL-encoded and lowercase: `/inboxes/hello%40yourdomain.com/...`
- Times are ISO 8601 in UTC, e.g. `2026-12-21T05:20:11Z`.

## Sign-in

People sign in with an address and its password, one or several at once.

1. `POST /auth/login` with `{ "address": "...", "password": "..." }` returns `{ "address", "token", "expiresAt"? }`.
2. Every inbox request for that address sends `Authorization: Bearer <token>`.
3. A missing, wrong or expired token returns `401 unauthorized`. The inbox then asks for the password again.

The frontend keeps only `{ address, token }` in localStorage, never the password. Each address has its own token. Rate-limit `/auth/login` so passwords can't be guessed.

## Shapes

```ts
type Person = { name: string; address: string }          // name may be ""

type MessageSummary = {
  id: string                 // unique within the inbox, URL-safe
  from: Person
  to: Person[]
  subject: string
  snippet: string            // first ~140 chars of plain text
  receivedAt: string         // ISO time; list is sorted newest first
  read: boolean
  hasAttachments: boolean
  size?: number              // bytes
  code: string | null        // one-time code found in the subject or body, e.g. "482913"
}

type Link = {
  text: string               // visible text, e.g. "Verify email"
  url: string
  kind: 'button' | 'link'    // button = styled as a button (filled or bordered)
}

type Message = MessageSummary & {
  html: string | null        // raw HTML body; the frontend sanitizes and sandboxes it
  text: string | null        // plain-text body
  links: Link[]              // every link in reading order
  headers: { name: string; value: string }[]
  attachments: { id: string; filename: string; contentType: string; size: number;
                 contentId?: string; dataUrl?: string }[]   // contentId+dataUrl only for inline cid: images
}

type ErrorBody = { error: { code: string; message: string } }
```

## Endpoints

| Method | Path | Body | Success |
|---|---|---|---|
| POST | `/auth/login` | `{ address, password }` | `{ address, token, expiresAt? }` |
| POST | `/auth/logout` | `{}` (token in header) | `204` |
| GET | `/inboxes/{address}` | | `{ address, total, unreadCount }` |
| GET | `/inboxes/{address}/messages?from=&subject=&since=&unread=&q=&limit=25&cursor=` | | `{ address, messages: MessageSummary[], nextCursor: string\|null, total, unreadCount }` |
| GET | `/inboxes/{address}/messages/latest?from=&subject=&since=&unread=&wait=` | | `Message` (newest match) or `404 no_matching_message` |
| GET | `/inboxes/{address}/messages/{id}` | | `Message` |
| GET | `/inboxes/{address}/messages/{id}/links?text=&host=` | | `{ links: Link[] }` |
| PATCH | `/inboxes/{address}/messages/{id}` | `{ "read": true }` | `MessageSummary` |
| DELETE | `/inboxes/{address}/messages/{id}` | | `204` |
| GET | `/inboxes/{address}/messages/{id}/attachments/{attachmentId}` | | file bytes, with `Content-Type` and `Content-Disposition: attachment` |
| POST | `/inboxes/summary` | `{ inboxes: [{ address, token }] }` (max 200) | `{ inboxes: [{ address, total, unreadCount } \| { address, error: { code } }] }` |
| GET | `/domains` (optional) | | `{ domains: string[] }` |

Notes:

- **Pagination:** `nextCursor` is opaque. Return `null` when there are no more pages.
- **Filters on the list and latest calls (all optional, combined with AND):**
  - `from`: a full address matches that sender exactly; a domain (`northwind.example` or `@northwind.example`) matches any sender there.
  - `subject`: the subject contains this text, case-insensitive.
  - `since`: received at or after this ISO time.
  - `unread`: `true` for unread mail only.
  - `q`: free-text search across subject, sender and body.
- **Latest + wait:** `wait` (0 to 60 seconds) holds the request open until a matching email arrives, then returns it. Return `404 no_matching_message` if nothing matches by then. Route `/messages/latest` before `/messages/{id}` so "latest" isn't read as an id.
- **Links:** extract every `<a href>` from the HTML (and bare URLs from the text when there's no HTML), in order, with the visible text. Mark `kind: "button"` when the link has a background colour, border or padding that makes it look like a button. `/links?text=verify` keeps links whose text contains "verify"; `host=` keeps links to that domain.
- **Code:** a 4 to 8 digit (or short letter-and-digit) code near words like code, verification, OTP or PIN in the subject or body; `null` when there's none.
- **Summary:** fills the sidebar counts when someone is signed in to many addresses. If you skip it (return 404), the frontend calls `GET /inboxes/{address}` for each address instead, four at a time.
- **Read state:** the frontend sends PATCH when a message is opened. Don't mark read on GET.
- **Delete:** the frontend waits 5 seconds, with Undo, before it sends DELETE.

## Error codes

| Status | `code` | Shown to the person |
|---|---|---|
| 401 | `invalid_credentials` | Wrong email or password. |
| 401 | `unauthorized` | Sign in again (password form appears) |
| 404 | `inbox_not_found` | This address isn't one of ours. |
| 404 | `message_not_found` | This email was deleted or has expired. |
| 404 | `no_matching_message` | (API only) Nothing matched the filters, or `wait` ran out. |
| 429 | `rate_limited` | Too many requests. |
| 5xx | anything | The mail server had a problem. |

GET requests that fail with a network error or 5xx are retried once.

## Common tasks

**Read mail from one sender**

```
curl -X POST "https://api.yourdomain.com/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"address":"hello@yourdomain.com","password":"YOUR_PASSWORD"}'

curl "https://api.yourdomain.com/inboxes/hello%40yourdomain.com/messages?from=no-reply%40northwind.example" \
  -H "Authorization: Bearer YOUR_TOKEN"
```

**Get the verify button from the newest email** (waits up to 30 seconds for it)

```
curl "https://api.yourdomain.com/inboxes/hello%40yourdomain.com/messages/latest?from=northwind.example&wait=30" \
  -H "Authorization: Bearer YOUR_TOKEN"
# → { ..., "code": "482913", "links": [{ "text": "Verify email", "url": "https://…", "kind": "button" }] }

curl "https://api.yourdomain.com/inboxes/hello%40yourdomain.com/messages/m_8f2k1/links?text=verify" \
  -H "Authorization: Bearer YOUR_TOKEN"
```

The web inbox itself only uses list (with `q`), read, mark read, delete, attachments, summary, login and logout. The filters, `latest`, `links` and `code` are for API users.

## CORS

If the frontend and API are on different domains, allow the frontend's origin, the headers `Content-Type` and `Authorization`, and the methods `GET, POST, PATCH, DELETE`.
