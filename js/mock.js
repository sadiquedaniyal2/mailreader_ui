// ─────────────────────────────────────────────────────────────
//  Fake backend used while config.useMock is true.
//
//  It answers the exact REST contract in docs/API.md with real
//  Response objects, so js/api.js runs the same code path it will
//  use against your server. Delete this file's import in api.js
//  once your backend is live if you want a smaller bundle.
//
//  Handy test addresses (any domain):
//    missing@…  → 404 inbox_not_found
//    broken@…   → 500 server error
//    slow@…     → answers after 4 seconds
//    empty@…    → inbox with no mail
//    safety@…   → includes an email full of scripts, to test safe rendering
//  The password for every sample inbox is: demo
// ─────────────────────────────────────────────────────────────

import { config } from './config.js';

const inboxes = new Map(); // address → { address, createdAt, messages: Message[] }
const DAY = 86400000;

// Small deterministic random generator so each address always gets the same mail.
function seeded(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
let idSeq = 0;
const newId = () => 'm_' + Date.now().toString(36) + (idSeq++).toString(36) + Math.random().toString(36).slice(2, 6);

const textToSnippet = (t) => t.replace(/\s+/g, ' ').trim().slice(0, 140);
const strip = (h) => h.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');

// ── Sample emails (all senders are fictional .example domains) ──
const templates = [
  (r, to) => {
    const code = String(100000 + Math.floor(r() * 899999));
    const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;border:1px solid #e5e7eb;border-radius:12px">
<h2 style="margin:0 0 8px;color:#111">Confirm it's you</h2>
<p style="color:#444">Use this code to finish signing in to Northwind Cloud. It expires in 10 minutes.</p>
<p style="font-size:32px;letter-spacing:6px;font-weight:bold;background:#f3f4f6;padding:12px 16px;border-radius:8px;text-align:center">${code}</p>
<p style="color:#777;font-size:13px">If you didn't ask for this, you can ignore this email.</p></div>`;
    return { from: { name: 'Northwind Cloud', address: 'no-reply@northwind.example' }, subject: `Your verification code is ${code}`, html, text: `Your Northwind Cloud verification code is ${code}. It expires in 10 minutes.` };
  },
  (r, to) => {
    const html = `<style>.btn{background:#ff5a36;color:#fff!important;padding:12px 20px;border-radius:6px;text-decoration:none;display:inline-block}</style>
<table width="100%" cellpadding="0" cellspacing="0" style="background:#fff7f2"><tr><td align="center" style="padding:24px">
<table width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:10px;font-family:Helvetica,Arial,sans-serif">
<tr><td style="background:#ff5a36;color:#fff;padding:20px 24px;font-size:22px;font-weight:bold;border-radius:10px 10px 0 0">Brightside Weekly</td></tr>
<tr><td style="padding:0"><img src="https://images.brightside.example/banner-winter.jpg" width="560" alt="Winter collection banner" style="display:block;width:100%"></td></tr>
<tr><td style="padding:24px;color:#333;line-height:1.6"><h3 style="margin-top:0">Five small habits for a calmer week</h3>
<p>Short walks after lunch, a tidy desk at 5 pm, and a phone-free first hour. Our readers swear by these three, and we added two more.</p>
<p><a class="btn" href="https://brightside.example/read/calm-week">Read the full story</a></p>
<p style="font-size:12px;color:#999">You're getting this because you subscribed with ${to}. <a href="https://brightside.example/unsubscribe">Unsubscribe</a></p></td></tr>
</table></td></tr></table><img src="https://track.brightside.example/open.gif" width="1" height="1" alt="">`;
    return { from: { name: 'Brightside Weekly', address: 'hello@brightside.example' }, subject: 'Five small habits for a calmer week', html, text: strip(html) };
  },
  (r) => {
    const n = 20000 + Math.floor(r() * 9000);
    const items = [['Wool scarf, forest green', 1, 24.0], ['Ceramic mug, set of 2', 1, 18.5], ['Gift wrap', 1, 3.0]];
    const total = items.reduce((s, [, q, p]) => s + q * p, 0);
    const rows = items.map(([t, q, p]) => `<tr><td style="padding:8px 0;border-bottom:1px solid #eee">${t}</td><td align="center">${q}</td><td align="right">$${p.toFixed(2)}</td></tr>`).join('');
    const html = `<div style="font-family:Georgia,serif;max-width:520px;margin:auto;padding:20px;color:#222">
<h2 style="margin:0">Thanks for your order</h2><p>Order <b>#A-${n}</b> is confirmed and will ship within 2 business days.</p>
<table width="100%" style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:14px"><thead><tr><th align="left">Item</th><th>Qty</th><th align="right">Price</th></tr></thead><tbody>${rows}</tbody>
<tfoot><tr><td colspan="2" style="padding-top:10px"><b>Total</b></td><td align="right" style="padding-top:10px"><b>$${total.toFixed(2)}</b></td></tr></tfoot></table>
<p style="font-size:13px;color:#666">Questions? Reply to this email or visit <a href="https://shop.lantern.example/help">our help page</a>.</p></div>`;
    return { from: { name: 'Lantern & Co.', address: 'orders@lantern.example' }, subject: `Order #A-${n} confirmed`, html, text: strip(html) };
  },
  (r, to) => {
    const who = pick(r, [['Maya Chen', 'maya'], ['Tom Okafor', 'tom'], ['Priya Nair', 'priya'], ['Leo Martins', 'leo']]);
    const text = `Hi,\n\nThanks for the quick call today. I've put the notes in the shared folder and added two questions at the bottom.\n\nCould you take a look before Thursday? No rush on the second one.\n\nBest,\n${who[0].split(' ')[0]}\n\n--\n${who[0]}\nhttps://studio.example/team/${who[1]}`;
    return { from: { name: who[0], address: `${who[1]}@studio.example` }, subject: 'Notes from today', html: null, text };
  },
  (r) => {
    const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px">
<h2>Reset your password</h2><p>We got a request to reset the password for your Pinecrest account.</p>
<p><a href="https://account.pinecrest.example/reset?token=demo" style="background:#1f6feb;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">Choose a new password</a></p>
<p style="color:#666;font-size:13px">This link works for 30 minutes. If you didn't ask, no action is needed.</p></div>`;
    return { from: { name: 'Pinecrest', address: 'security@pinecrest.example' }, subject: 'Reset your password', html, text: strip(html) };
  },
  (r) => {
    const html = `<p style="font-family:Arial,sans-serif">Hello,</p><p style="font-family:Arial,sans-serif">Your December invoice is attached. The amount will be charged on the 1st.</p><p style="font-family:Arial,sans-serif">Harbor Hosting billing</p>`;
    return {
      from: { name: 'Harbor Hosting', address: 'billing@harbor.example' }, subject: 'Your December invoice', html, text: strip(html),
      attachments: [{ id: 'att_1', filename: 'invoice-december.pdf', contentType: 'application/pdf', size: 48213 },
        { id: 'att_2', filename: 'usage-report.csv', contentType: 'text/csv', size: 2310 }],
    };
  },
  (r) => {
    const eta = pick(r, ['Tuesday', 'Wednesday', 'Friday']);
    const html = `<table width="100%" style="font-family:Verdana,sans-serif;font-size:14px"><tr><td style="background:#0f766e;color:#fff;padding:16px;font-size:18px">Your parcel is on the way</td></tr>
<tr><td style="padding:16px">Expected delivery: <b>${eta}</b>, between 9 am and 1 pm.<br><br>Tracking number: <b>RD48201933GB</b></td></tr>
<tr><td style="padding:16px;background:#f0fdfa">Not home? <a href="https://track.roadrunner.example/RD48201933GB">Choose a safe place</a></td></tr></table>`;
    return { from: { name: 'Roadrunner Delivery', address: 'updates@roadrunner.example' }, subject: `Arriving ${eta}`, html, text: strip(html) };
  },
  (r) => {
    const text = 'Welcome aboard!\n\nYour account is ready. A few things to try first:\n\n1. Add a profile photo\n2. Invite a teammate\n3. Connect your calendar\n\nWe are glad you are here.\nThe Fieldnote team';
    return { from: { name: 'Fieldnote', address: 'welcome@fieldnote.example' }, subject: 'Welcome to Fieldnote', html: null, text };
  },
];

// One email that tries every trick, to show that nothing runs in the reader.
const safetyTest = () => {
  const html = `<h2 style="font-family:Arial">Safety check</h2>
<p style="font-family:Arial">This sample email contains a script, an image with an onerror handler, a javascript: link, a form and a full-screen overlay. The reader strips all of them, and the email frame can't run code even if something slipped through.</p>
<script>alert('If you see this, rendering is unsafe')</script>
<img src="x" onerror="alert('onerror ran')" alt="broken image test">
<p><a href="javascript:alert('link ran')">A javascript: link (disabled)</a></p>
<form action="https://phish.example/steal"><input name="password" placeholder="Password"><button>Log in</button></form>
<div style="position:fixed;inset:0;background:rgba(255,0,0,.4)">Overlay attempt</div>
<iframe src="https://phish.example"></iframe>`;
  return { from: { name: 'Mailbox demo', address: 'safety@demo.example' }, subject: 'Safety check: this email tries to run code', html, text: strip(html) };
};

function build(tpl, r, to, receivedAt) {
  const t = tpl(r, to);
  return {
    id: newId(),
    from: t.from,
    to: [{ name: '', address: to }],
    subject: t.subject,
    snippet: textToSnippet(t.text || strip(t.html || '')),
    receivedAt: new Date(receivedAt).toISOString(),
    read: false,
    hasAttachments: !!t.attachments?.length,
    size: (t.html || t.text || '').length + 900,
    html: t.html,
    text: t.text,
    attachments: t.attachments || [],
    headers: [
      { name: 'From', value: `${t.from.name} <${t.from.address}>` },
      { name: 'To', value: to },
      { name: 'Subject', value: t.subject },
      { name: 'Date', value: new Date(receivedAt).toUTCString() },
      { name: 'Message-ID', value: `<${Math.random().toString(36).slice(2)}@${t.from.address.split('@')[1]}>` },
      { name: 'Content-Type', value: t.html ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8' },
    ],
  };
}

function ensureInbox(address) {
  if (inboxes.has(address)) return inboxes.get(address);
  const r = seeded(address);
  const local = address.split('@')[0];
  const now = Date.now();
  const messages = [];
  if (local !== 'empty') {
    const count = 6 + Math.floor(r() * 7);
    let t = now - 4 * 60000;
    for (let i = 0; i < count; i++) {
      messages.push(build(templates[i % templates.length], r, address, t));
      t -= (0.2 + r() * 1.6) * DAY * (i < 2 ? 0.05 : 1);
    }
    if (local === 'safety') messages.unshift(build(safetyTest, r, address, now));
    messages.forEach((m, i) => { m.read = i > 2 && r() > 0.25; });
  }
  const box = { address, createdAt: new Date(now - 30 * DAY).toISOString(), messages };
  inboxes.set(address, box);
  return box;
}

/** Demo helper: drop a new email into an inbox (used by "Send a test email"). */
export function mockDeliver(address) {
  const box = ensureInbox(address.toLowerCase());
  const r = seeded(address + Date.now());
  const tpl = pick(r, [templates[0], templates[0], templates[3], templates[6], templates[2]]);
  const msg = build(tpl, r, box.address, Date.now());
  box.messages.unshift(msg);
  return msg;
}

// ── Router ───────────────────────────────────────────────────

const summary = (m) => {
  const { html, text, headers, attachments, ...rest } = m;
  return rest;
};
const json = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const fail = (status, code, message) => json(status, { error: { code, message } });

// Mock tokens carry the address so a page reload stays signed in. A real
// backend should issue random tokens and look them up server-side.
const tokenFor = (a) => 'tok_' + btoa(a).replace(/=+$/, '') + '.' + Math.random().toString(36).slice(2, 10);
const addressOf = (t) => { try { return atob(String(t).slice(4).split('.')[0]); } catch { return null; } };
const revoked = new Set();

function checkAddress(address) {
  const local = address.split('@')[0];
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return fail(400, 'invalid_address', 'That is not a valid email address.');
  if (config.allowedDomains.length && !config.allowedDomains.includes(address.split('@')[1])) return fail(404, 'inbox_not_found', 'No inbox with that address.');
  if (local === 'missing') return fail(404, 'inbox_not_found', 'No inbox with that address.');
  if (local === 'broken') return fail(500, 'internal', 'Mock server error.');
  return null;
}

function checkInbox(address, token) {
  const bad = checkAddress(address);
  if (bad) return bad;
  if (!token || revoked.has(token) || addressOf(token) !== address) return fail(401, 'unauthorized', 'Sign in to this inbox.');
  return null;
}

const sleep = (ms, signal) => new Promise((res, rej) => {
  const t = setTimeout(res, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); rej(signal.reason || new DOMException('Aborted', 'AbortError')); }, { once: true });
});

export async function mockFetch(url, init) {
  const u = new URL(url);
  const path = u.pathname.replace(/^\/api/, '');
  const method = init.method || 'GET';
  const token = (init.headers?.Authorization || '').replace(/^Bearer\s+/i, '');
  const body = init.body ? JSON.parse(init.body) : null;
  const slow = /\/inboxes\/slow%40/i.test(path);
  await sleep(slow ? 4000 : 220 + Math.random() * 380, init.signal);

  if (method === 'GET' && path === '/domains') return json(200, { domains: config.allowedDomains });

  if (method === 'POST' && path === '/auth/login') {
    const a = String(body?.address || '').toLowerCase();
    const bad = checkAddress(a);
    if (bad && bad.status !== 404) return bad;
    if (bad || body?.password !== 'demo') return fail(401, 'invalid_credentials', 'Wrong email or password.');
    const t = tokenFor(a);
    ensureInbox(a);
    return json(200, { address: a, token: t });
  }
  if (method === 'POST' && path === '/auth/logout') { revoked.add(token); return json(204); }

  if (method === 'POST' && path === '/inboxes/summary') {
    const list = (body?.inboxes || []).slice(0, 200).map(({ address, token: t }) => {
      const a = String(address).toLowerCase();
      const bad = checkInbox(a, t);
      if (bad) return { address: a, error: { code: bad.status === 404 ? 'inbox_not_found' : bad.status === 401 ? 'unauthorized' : 'internal' } };
      const box = ensureInbox(a);
      return { address: a, total: box.messages.length, unreadCount: box.messages.filter((m) => !m.read).length };
    });
    return json(200, { inboxes: list });
  }

  const m = path.match(/^\/inboxes\/([^/]+)(?:\/(messages)(?:\/([^/]+)(?:\/attachments\/([^/]+))?)?)?$/);
  if (!m) return fail(404, 'not_found', 'Unknown endpoint.');
  const address = decodeURIComponent(m[1]).toLowerCase();
  const bad = checkInbox(address, token);
  if (bad) return bad;
  const box = ensureInbox(address);
  const [, , section, id, attId] = m;

  if (!section && method === 'GET') {
    return json(200, { address, createdAt: box.createdAt, total: box.messages.length, unreadCount: box.messages.filter((x) => !x.read).length });
  }
  if (section === 'messages' && !id && method === 'GET') {
    const q = (u.searchParams.get('q') || '').toLowerCase().trim();
    const unread = u.searchParams.get('unread') === 'true';
    const limit = Math.min(100, Math.max(1, parseInt(u.searchParams.get('limit') || '25', 10)));
    const offset = parseInt(atob(u.searchParams.get('cursor') || 'MA==') || '0', 10) || 0;
    let list = box.messages;
    if (unread) list = list.filter((x) => !x.read);
    if (q) list = list.filter((x) => [x.subject, x.snippet, x.from.name, x.from.address, x.text || ''].join(' ').toLowerCase().includes(q));
    const page = list.slice(offset, offset + limit);
    const next = offset + limit < list.length ? btoa(String(offset + limit)) : null;
    return json(200, { address, messages: page.map(summary), nextCursor: next, total: list.length, unreadCount: box.messages.filter((x) => !x.read).length });
  }
  const msg = id && box.messages.find((x) => x.id === decodeURIComponent(id));
  if (id && !msg) return fail(404, 'message_not_found', 'No such message.');
  if (msg && !attId && method === 'GET') return json(200, { ...msg, inbox: address });
  if (msg && !attId && method === 'PATCH') {
    if (typeof body?.read === 'boolean') msg.read = body.read;
    return json(200, summary(msg));
  }
  if (msg && !attId && method === 'DELETE') {
    box.messages = box.messages.filter((x) => x !== msg);
    return json(204);
  }
  if (msg && attId && method === 'GET') {
    const att = msg.attachments.find((a) => a.id === decodeURIComponent(attId));
    if (!att) return fail(404, 'attachment_not_found', 'No such attachment.');
    return new Response(new Blob([`Sample file "${att.filename}" from the mock server.\n`], { type: 'text/plain' }), { status: 200 });
  }
  return fail(405, 'method_not_allowed', 'Method not allowed.');
}
