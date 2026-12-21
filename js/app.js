// ─────────────────────────────────────────────────────────────
//  UI: landing page, inbox, API docs.
//  Talks to the backend only through js/api.js.
// ─────────────────────────────────────────────────────────────

import { config } from './config.js';
import { api, ApiError, describeError } from './api.js';
import { mockDeliver } from './mock.js';
import { sanitizeEmail, buildFrameDoc, esc, linkify } from './sanitize.js';
import { loadBoxes, saveBoxes, normalize, isEmail } from './store.js';
import { endpoints, recipes } from './contract.js';

{
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const SAMPLE = { address: 'hello@mail.test', password: 'demo' };

  // ── Icons ──────────────────────────────────────────────────
  const ic = (d, s = 17) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const I = {
    x: ic('<path d="M7 7l10 10M17 7 7 17"/>', 14),
    back: ic('<path d="M15 5l-7 7 7 7"/>'),
    trash: ic('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>'),
    unread: ic('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 6.5 8.5 6 8.5-6"/>'),
    clip: ic('<path d="m21 11-8.5 8.5a5 5 0 0 1-7-7L14 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 7"/>', 13),
    inbox: ic('<path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5.5 5h13L21 13v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5z"/>', 28),
    search: ic('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>', 28),
    alert: ic('<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.01"/>', 28),
    eye: ic('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', 16),
    eyeOff: ic('<path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>', 16),
    errDot: ic('<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.01"/>', 13),
    lock: ic('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', 28),
    mail: ic('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 6.5 8.5 6 8.5-6"/>', 32),
  };

  // ── State ──────────────────────────────────────────────────
  const S = {
    boxes: [],
    current: null,
    q: '',
    list: { items: [], cursor: null, loading: false, more: false, error: null },
    open: null,                         // message id
    msg: { data: null, loading: false, error: null, view: 'html', showImages: false },
    counts: {},                         // address → { unread, total, error }
    pending: new Map(),                 // id → { timer, commit }
    fresh: new Set(),
    rows: [],                           // landing page sign-in rows: { address, password, err, field, show }
    noSummary: false,
  };
  let listCtrl = null, msgCtrl = null, listSeq = 0, msgSeq = 0;

  const tokenOf = (a) => S.boxes.find((x) => x.address === a)?.token || '';
  const hasBox = (a) => S.boxes.some((b) => b.address === a);
  const persist = () => saveBoxes(S.boxes);
  const remember = () => { try { localStorage.setItem('mailbox.v1.current', S.current || ''); } catch { /* ignore */ } };
  const recall = () => { try { return localStorage.getItem('mailbox.v1.current'); } catch { return null; } };

  // ── Format ─────────────────────────────────────────────────
  function fmtShort(iso) {
    const d = new Date(iso), now = new Date();
    if (isNaN(d)) return '';
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString([], { month: 'short', day: 'numeric', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
  }
  const fmtLong = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); };
  const fmtSize = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);
  const initials = (s) => (String(s || '?').replace(/[^\p{L}\p{N} ]/gu, '').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('') || '?').toUpperCase();
  const sender = (m) => m.from?.name || m.from?.address || 'Unknown sender';

  // ── Toast & copy ───────────────────────────────────────────
  function toast(text, { action, onAction, ms = 3000, bad = false } = {}) {
    const el = document.createElement('div');
    el.className = `toast${bad ? ' bad' : ''}`;
    el.setAttribute('role', 'status');
    el.innerHTML = `<span>${esc(text)}</span>${action ? `<button type="button">${esc(action)}</button>` : ''}`;
    $('#toasts').append(el);
    const done = () => { el.classList.add('out'); setTimeout(() => el.remove(), 200); };
    const t = setTimeout(done, ms);
    el.querySelector('button')?.addEventListener('click', () => { clearTimeout(t); done(); onAction?.(); });
  }
  async function copy(text, what = 'Copied') {
    try { await navigator.clipboard.writeText(text); toast(what); }
    catch {
      const ta = Object.assign(document.createElement('textarea'), { value: text });
      ta.style.cssText = 'position:fixed;opacity:0'; document.body.append(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch { /* ignore */ }
      ta.remove(); toast(ok ? what : "Couldn't copy");
    }
  }

  // ── Router: '' landing · #inbox · #api ─────────────────────
  function route() {
    let h = location.hash;
    if (h === '#inbox' && !S.boxes.length) { history.replaceState(null, '', location.pathname + location.search); h = ''; }
    const view = h === '#api' ? 'docs' : h === '#inbox' ? 'app' : 'landing';
    $('#landing').hidden = view !== 'landing';
    $('#app').hidden = view !== 'app';
    $('#docs').hidden = view !== 'docs';
    if (view === 'landing') { renderLanding(); document.title = config.appName; }
    if (view === 'docs') { renderDocs(); document.title = `API · ${config.appName}`; }
    if (view === 'app') {
      if (!hasBox(S.current)) S.current = S.boxes[0].address;
      renderSide(); renderReader();
      if (!S.list.items.length || S.list.address !== S.current) loadList();
      refreshCounts();
    }
    scrollTo(0, 0);
  }
  const go = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };

  // ── Landing: one or more email + password pairs ────────────
  function renderLanding() {
    $('#nav-inbox').hidden = !S.boxes.length;
    $('#open-sample').hidden = !config.useMock;
    renderRows();
  }

  const MAX_ROWS = 20;
  const newRow = (address = '', password = '') => ({ address, password, err: null, field: null, show: false });

  function renderRows() {
    if (!S.rows.length) S.rows.push(newRow());
    const one = S.rows.length === 1;
    $('#rows').innerHTML = S.rows.map((r, i) => {
      const n = one ? '' : ` ${i + 1}`;
      const errId = `p-err-${i}`;
      const eBad = r.err && r.field !== 'password', pBad = r.err && r.field !== 'email';
      return `<div class="pair">
        <div class="inp${eBad ? ' bad' : ''}"><input class="p-email" id="p-email-${i}" data-i="${i}" type="email" inputmode="email" autocomplete="${i ? 'off' : 'username'}" autocapitalize="off" spellcheck="false" placeholder="name@yourdomain.com" aria-label="Email${n}"${eBad ? ` aria-invalid="true" aria-describedby="${errId}"` : ''} value="${esc(r.address)}"></div>
        <div class="inp pw${pBad ? ' bad' : ''}"><input class="p-pass" id="p-pass-${i}" data-i="${i}" type="${r.show ? 'text' : 'password'}" autocomplete="${i ? 'off' : 'current-password'}" placeholder="Password" aria-label="Password${n}"${pBad ? ` aria-invalid="true" aria-describedby="${errId}"` : ''}>
          <button type="button" class="eye" data-eye="${i}" aria-label="${r.show ? 'Hide' : 'Show'} password" title="${r.show ? 'Hide' : 'Show'} password">${r.show ? I.eyeOff : I.eye}</button></div>
        <button type="button" class="pair-x" data-del="${i}" aria-label="Remove address${n}" title="Remove"${one ? ' disabled' : ''}>${I.x}</button>
        ${r.err ? `<p class="pair-err" id="${errId}">${I.errDot}${esc(r.err)}</p>` : ''}
      </div>`;
    }).join('');
    // Passwords never go into the HTML; put them back after drawing.
    S.rows.forEach((r, i) => { $(`#p-pass-${i}`).value = r.password; });
    $('#add-row').disabled = S.rows.length >= MAX_ROWS;
    setButton();
  }

  function setButton(busy = false) {
    const btn = $('#open-btn');
    const n = S.rows.filter((r) => r.address.trim()).length;
    btn.disabled = busy;
    btn.innerHTML = busy ? `<span class="spinner" aria-hidden="true"></span>Signing in…` : n > 1 ? `Sign in to ${n} addresses` : 'Sign in';
  }

  function setRowError(i, err, field) {
    const r = S.rows[i]; if (!r) return;
    r.err = err; r.field = field;
    renderRows();
  }

  const domainError = (a) => {
    if (!isEmail(a)) return 'Enter a valid email address.';
    if (config.allowedDomains.length && !config.allowedDomains.includes(a.split('@')[1])) return `Only ${config.allowedDomains.join(', ')} addresses work here.`;
    return null;
  };

  // Sign in to one address and keep its session. Returns an error sentence or null.
  async function signIn(address, password) {
    const a = normalize(address);
    const bad = domainError(a);
    if (bad) return bad;
    if (!password) return 'Enter the password.';
    try {
      const res = await api.login(a, password);
      const existing = S.boxes.find((b) => b.address === a);
      if (existing) existing.token = res.token; else S.boxes.push({ address: a, token: res.token });
      delete S.counts[a];
      persist();
      return null;
    } catch (err) { return describeError(err); }
  }

  // Which field a sign-in error belongs to.
  const fieldFor = (msg) => /email or password|enter the password/i.test(msg) ? 'password' : /email address|one of ours|addresses work|already in the list/i.test(msg) ? 'email' : 'both';

  async function submitLanding() {
    $('#open-err').textContent = '';
    // Check every row locally first, so all mistakes show at once.
    let filled = 0, firstBad = -1;
    S.rows.forEach((r, i) => {
      r.err = null; r.field = null;
      const a = normalize(r.address);
      if (!a && !r.password) return;
      filled++;
      const e = !a ? ['Enter the email address.', 'email'] : domainError(a) ? [domainError(a), 'email'] : !r.password ? ['Enter the password.', 'password'] : null;
      if (e) { [r.err, r.field] = e; if (firstBad < 0) firstBad = i; }
    });
    const dupes = new Set();
    S.rows.forEach((r, i) => { const a = normalize(r.address); if (!a || r.err) return; if (dupes.has(a)) { r.err = 'This address is already in the list.'; r.field = 'email'; if (firstBad < 0) firstBad = i; } dupes.add(a); });
    if (!filled) {
      if (S.boxes.length) { go('#inbox'); return; }
      S.rows[0].err = 'Enter your email and password.'; S.rows[0].field = 'both'; renderRows(); $('#p-email-0').focus(); return;
    }
    if (firstBad >= 0) { renderRows(); $(`#${S.rows[firstBad].field === 'password' ? 'p-pass' : 'p-email'}-${firstBad}`)?.focus(); return; }

    const rows = S.rows.filter((r) => r.address.trim());
    setButton(true);
    const results = await Promise.all(rows.map(async (r) => ({ r, err: await signIn(r.address, r.password) })));
    const failed = results.filter((x) => x.err);
    const ok = results.filter((x) => !x.err);
    if (!failed.length) {
      S.rows = [];
      S.current = normalize(ok[0].r.address); remember();
      S.list = { items: [], cursor: null, loading: false, more: false, error: null };
      setButton();
      go('#inbox');
      return;
    }
    // Keep only the rows that failed; clear their passwords so they can be retyped.
    S.rows = failed.map(({ r, err }) => { const f = fieldFor(err); return { ...newRow(r.address, f === 'email' ? r.password : ''), err, field: f }; });
    renderRows();
    if (ok.length) $('#open-err').textContent = `Signed in to ${ok.map((x) => normalize(x.r.address)).join(', ')}. ${failed.length === 1 ? 'Fix the one below' : 'Fix the ones below'} to add ${failed.length === 1 ? 'it' : 'them'} too.`;
    $('#nav-inbox').hidden = !S.boxes.length;
    const f = S.rows[0].field;
    $(`#${f === 'email' ? 'p-email' : 'p-pass'}-0`)?.focus();
  }

  // ── Bulk sign-in: a pasted or uploaded list ────────────────
  const BULK_MAX = 500, BULK_PARALLEL = 6;
  let bulkStop = false, bulkRunning = false;

  // One address per line: "email:password", "email,password", "email<TAB>password" or just "email".
  function parseBulk(text, shared) {
    const entries = [], issues = [], seen = new Set();
    String(text || '').split(/\r?\n/).forEach((raw, n) => {
      const q = raw.trim().match(/^"([^"]*)"\s*[,;\t]\s*"(.*)"$/); // "email","password" from a CSV export
      const line = q ? `${q[1]}:${q[2]}` : raw.trim();
      if (!line || line.startsWith('#')) return;
      if (n === 0 && /^"?e-?mail"?\s*[,;:\t]/i.test(line)) return; // CSV header
      const m = line.match(/^([^\s:,;|\t"']+@[^\s:,;|\t"']+)(?:\s*[:,;|\t ]\s*["']?(.*?)["']?)?$/);
      if (!m) { issues.push({ line: n + 1, reason: 'No email address on this line' }); return; }
      const address = normalize(m[1]);
      const bad = domainError(address);
      if (bad) { issues.push({ line: n + 1, reason: `${address}: ${bad}` }); return; }
      const password = (m[2] || '').trim() || shared;
      if (!password) { issues.push({ line: n + 1, reason: `${address}: no password` }); return; }
      if (seen.has(address)) { issues.push({ line: n + 1, reason: `${address}: listed twice, kept the first` }); return; }
      seen.add(address);
      entries.push({ address, password, line: n + 1 });
    });
    return { entries: entries.slice(0, BULK_MAX), issues, over: Math.max(0, entries.length - BULK_MAX) };
  }

  function renderBulkSummary() {
    const { entries, issues, over } = parseBulk($('#bulk-text').value, $('#bulk-shared').value);
    const already = entries.filter((e) => hasBox(e.address)).length;
    const sum = $('#bulk-sum');
    if (!entries.length && !issues.length) { sum.innerHTML = ''; }
    else {
      sum.innerHTML = `<span><b>${entries.length} ${entries.length === 1 ? 'address' : 'addresses'} ready</b>${already ? ` (${already} already signed in, will refresh)` : ''}${issues.length ? ` · ${issues.length} ${issues.length === 1 ? 'line needs' : 'lines need'} a fix` : ''}${over ? ` · only the first ${BULK_MAX} are used` : ''}</span>` +
        (issues.length ? `<ul class="issues">${issues.slice(0, 50).map((x) => `<li><span>Line ${x.line}</span>${esc(x.reason)}</li>`).join('')}${issues.length > 50 ? `<li>and ${issues.length - 50} more</li>` : ''}</ul>` : '');
    }
    const btn = $('#bulk-btn');
    if (!bulkRunning) { btn.disabled = !entries.length; btn.textContent = entries.length > 1 ? `Sign in to ${entries.length} addresses` : 'Sign in'; }
    return entries;
  }

  async function submitBulk() {
    if (bulkRunning) return;
    const entries = renderBulkSummary();
    if (!entries.length) return;
    bulkRunning = true; bulkStop = false;
    const btn = $('#bulk-btn'), bar = $('#bulk-bar'), txt = $('#bulk-progress-text');
    btn.disabled = true; btn.innerHTML = '<span class="spinner" aria-hidden="true"></span>Signing in…';
    $('#bulk-result').hidden = true; $('#bulk-progress').hidden = false; $('#bulk-text').readOnly = true;
    const ok = [], failed = [];
    let done = 0, next = 0;
    const tick = () => { bar.style.width = `${Math.round((done / entries.length) * 100)}%`; txt.textContent = `Signing in… ${done} of ${entries.length}`; };
    tick();
    const worker = async () => {
      while (!bulkStop && next < entries.length) {
        const e = entries[next++];
        const err = await signIn(e.address, e.password);
        (err ? failed : ok).push({ ...e, err });
        done++; tick();
      }
    };
    await Promise.all(Array.from({ length: Math.min(BULK_PARALLEL, entries.length) }, worker));
    const skipped = entries.slice(next);
    // Keep the sidebar in the same order as the list, not the order sign-ins finished.
    const order = new Map(entries.map((e, i) => [e.address, i]));
    S.boxes.sort((a, b) => (order.get(a.address) ?? -1) - (order.get(b.address) ?? -1));
    persist();
    bulkRunning = false;
    $('#bulk-progress').hidden = true; $('#bulk-text').readOnly = false;
    // Leave only what still needs doing in the box, with the original passwords.
    const left = [...failed.sort((a, b) => a.line - b.line), ...skipped];
    $('#bulk-text').value = left.map((e) => `${e.address}:${e.password}`).join('\n');
    const res = $('#bulk-result');
    res.hidden = false;
    res.innerHTML = `<div class="row-line"><span><span class="ok-n">${ok.length} signed in</span>${failed.length ? ` · ${failed.length} failed` : ''}${skipped.length ? ` · ${skipped.length} not tried` : ''}</span>
      ${ok.length ? '<button type="button" class="btn sm" data-bulk="open">Open inbox</button>' : ''}</div>` +
      (failed.length ? `<ul class="issues">${failed.slice(0, 50).map((x) => `<li><span>${esc(x.address)}</span>${esc(x.err)}</li>`).join('')}${failed.length > 50 ? `<li>and ${failed.length - 50} more</li>` : ''}</ul>` : '') +
      (left.length ? `<span>${left.length === 1 ? 'The one left is' : `The ${left.length} left are`} still in the box above. Fix and sign in again.</span>` : '');
    $('#nav-inbox').hidden = !S.boxes.length;
    if (ok.length && !hasBox(S.current)) { S.current = ok[0].address; remember(); }
    if (ok.length && !left.length) { S.current = ok[0].address; remember(); S.list = { items: [], cursor: null, loading: false, more: false, error: null }; }
    renderBulkSummary();
    if (ok.length && !left.length) go('#inbox');
  }

  function setMode(mode) {
    const bulk = mode === 'bulk';
    $('#tab-one').setAttribute('aria-selected', String(!bulk));
    $('#tab-bulk').setAttribute('aria-selected', String(bulk));
    $('#open-form').hidden = bulk;
    $('#bulk-form').hidden = !bulk;
    $('#open-sample').hidden = bulk || !config.useMock;
    if (bulk) { renderBulkSummary(); $('#bulk-text').focus(); } else $('#p-email-0')?.focus();
  }

  // ── Sidebar ────────────────────────────────────────────────
  let sideFilter = '';
  function renderSide() {
    const many = S.boxes.length > 8;
    $('#side-filter-wrap').hidden = !many;
    $('#side-total').textContent = S.boxes.length > 1 ? String(S.boxes.length) : '';
    $('#signout-all').hidden = S.boxes.length < 2;
    const f = many ? sideFilter.trim().toLowerCase() : '';
    const shown = f ? S.boxes.filter((b) => b.address.includes(f)) : S.boxes;
    $('#box-list').innerHTML = (f && !shown.length ? '<p class="box-none">No address matches.</p>' : '') + shown.map((b) => {
      const c = S.counts[b.address] || {};
      const on = b.address === S.current;
      const count = c.error ? `<span class="box-count warn" title="${esc(describeError(new ApiError(0, c.error)))}">!</span>` : c.unread ? `<span class="box-count">${c.unread > 999 ? '999+' : c.unread}</span>` : '';
      return `<div class="box${on ? ' on' : ''}">
        <button type="button" class="box-main" data-box="${esc(b.address)}"${on ? ' aria-current="true"' : ''} title="${esc(b.address)}"><span class="box-name">${esc(b.address)}</span>${count}</button>
        <button type="button" class="box-x" data-remove="${esc(b.address)}" aria-label="Remove ${esc(b.address)}" title="Remove">${I.x}</button>
      </div>`;
    }).join('');
    const unread = S.counts[S.current]?.unread;
    $('#list-title').textContent = S.current || '';
    $('#list-count').textContent = unread ? `${unread} unread` : '';
  }

  function selectBox(a) {
    if (a !== S.current) { S.q = ''; $('#search').value = ''; S.fresh.clear(); }
    S.current = a; remember();
    closeMessage();
    renderSide();
    $('#app').classList.remove('side-open');
    loadList();
  }

  function removeBox(a) {
    const i = S.boxes.findIndex((b) => b.address === a);
    if (i < 0) return;
    const [box] = S.boxes.splice(i, 1);
    persist();
    const logout = setTimeout(() => api.logout(box.token).catch(() => {}), 5000);
    if (!S.boxes.length) { S.current = null; remember(); go(''); }
    else if (S.current === a) selectBox(S.boxes[Math.min(i, S.boxes.length - 1)].address);
    else renderSide();
    toast(`Signed out of ${a}`, {
      action: 'Undo', ms: 5000,
      onAction: () => { clearTimeout(logout); if (hasBox(a)) return; S.boxes.splice(i, 0, box); persist(); if (!S.current) { S.current = a; go('#inbox'); } else renderSide(); },
    });
  }

  async function sideAdd() {
    const input = $('#side-add-input'), pass = $('#side-add-pass'), err = $('#side-err');
    const a = normalize(input.value);
    if (!a) { input.focus(); return; }
    if (!pass.value) { pass.focus(); return; }
    err.textContent = ''; input.disabled = pass.disabled = true;
    const e = await signIn(a, pass.value);
    input.disabled = pass.disabled = false;
    if (e) { err.textContent = e; pass.value = ''; pass.focus(); return; }
    input.value = ''; pass.value = '';
    $('#side-add').hidden = true; $('#side-add-btn').hidden = false;
    selectBox(a);
  }

  // ── Message list ───────────────────────────────────────────
  const visible = () => S.list.items.filter((m) => !S.pending.has(m.id));

  function renderList() {
    const L = S.list, body = $('#list-body');
    if (L.loading && !L.items.length) {
      body.innerHTML = '<div aria-label="Loading">' + '<div class="sk-row"><i></i><i></i><i></i></div>'.repeat(8) + '</div>';
      return;
    }
    if (L.error && !L.items.length && L.error.status === 401) {
      body.innerHTML = `<div class="state">${I.lock}<h3>Sign in again</h3><p>Your session for ${esc(S.current)} ended.</p>
        <form class="reauth" id="reauth" novalidate><input id="reauth-pass" type="password" autocomplete="current-password" placeholder="Password" aria-label="Password"><button type="submit" class="btn sm">Sign in</button></form>
        <p class="pair-err" id="reauth-err"></p></div>`;
      return;
    }
    if (L.error && !L.items.length) {
      body.innerHTML = `<div class="state">${I.alert}<h3>Couldn't load this inbox</h3><p>${esc(describeError(L.error))}</p><button type="button" class="btn sm ghost" data-act="retry">Try again</button></div>`;
      return;
    }
    const items = visible();
    if (!items.length) {
      body.innerHTML = S.q
        ? `<div class="state">${I.search}<h3>No results</h3><p>Nothing matches “${esc(S.q)}”.</p><button type="button" class="btn sm ghost" data-act="clear">Clear search</button></div>`
        : `<div class="state">${I.inbox}<h3>No mail yet</h3><p>Mail sent to ${esc(S.current)} appears here automatically.</p></div>`;
      return;
    }
    body.innerHTML = (L.error ? `<div class="notice"><span>${esc(describeError(L.error))}</span><button type="button" class="text-btn" data-act="retry">Retry</button></div>` : '') +
      items.map((m) => `<button type="button" class="row${m.read ? '' : ' unread'}${m.id === S.open ? ' sel' : ''}${S.fresh.has(m.id) ? ' fresh' : ''}" data-id="${esc(m.id)}"${m.id === S.open ? ' aria-current="true"' : ''}>
        <span class="row-top"><span class="from">${esc(sender(m))}</span><time datetime="${esc(m.receivedAt)}" title="${esc(fmtLong(m.receivedAt))}">${esc(fmtShort(m.receivedAt))}</time></span>
        <span class="subj">${esc(m.subject || '(no subject)')}${m.hasAttachments ? `<span class="clip" title="Has attachments">${I.clip}</span>` : ''}</span>
        <span class="snip">${esc(m.snippet || '')}</span>
      </button>`).join('') +
      (L.cursor ? `<div class="more"><button type="button" class="btn sm ghost" data-act="more"${L.more ? ' disabled' : ''}>${L.more ? 'Loading…' : 'Load more'}</button></div>` : '');
  }

  async function loadList({ more = false, quiet = false } = {}) {
    const a = S.current;
    if (!a) return;
    const L = S.list;
    const seq = more ? listSeq : ++listSeq;
    if (!more) { listCtrl?.abort(); listCtrl = new AbortController(); }
    const signal = listCtrl.signal;
    if (more) L.more = true;
    else if (!quiet || L.address !== a) { S.list = { items: [], cursor: null, loading: true, more: false, error: null, address: a }; }
    renderList();
    $('#refresh-btn').classList.add('spin');
    try {
      const page = await api.listMessages(a, { token: tokenOf(a), q: S.q || undefined, cursor: more ? L.cursor : undefined, signal });
      if (seq !== listSeq) return;
      const items = page.messages || [];
      if (more) {
        const have = new Set(S.list.items.map((m) => m.id));
        S.list.items.push(...items.filter((m) => !have.has(m.id)));
      } else {
        if (quiet && S.list.items.length) { const have = new Set(S.list.items.map((m) => m.id)); items.forEach((m) => { if (!have.has(m.id)) S.fresh.add(m.id); }); }
        S.list.items = items;
      }
      Object.assign(S.list, { cursor: page.nextCursor || null, loading: false, more: false, error: null, address: a });
      if (typeof page.unreadCount === 'number') S.counts[a] = { unread: page.unreadCount, total: page.total };
    } catch (err) {
      if (err.name === 'AbortError' || seq !== listSeq) return;
      Object.assign(S.list, { loading: false, more: false, error: err, address: a });
    } finally {
      if (seq === listSeq) $('#refresh-btn').classList.remove('spin');
    }
    renderList(); renderSide();
  }

  // Quiet check for new mail; adds new messages to the top.
  async function poll() {
    if (document.hidden || $('#app').hidden || !S.current || S.list.loading || S.list.more || S.q) return;
    refreshCounts();
    if (($('#list-body').scrollTop || 0) > 60) return;
    const a = S.current, seq = listSeq;
    try {
      const page = await api.listMessages(a, { token: tokenOf(a) });
      if (seq !== listSeq || a !== S.current) return;
      const have = new Set(S.list.items.map((m) => m.id));
      const added = (page.messages || []).filter((m) => !have.has(m.id));
      if (!added.length) return;
      added.forEach((m) => S.fresh.add(m.id));
      S.list.items = [...added, ...S.list.items].sort((x, y) => Date.parse(y.receivedAt) - Date.parse(x.receivedAt));
      if (typeof page.unreadCount === 'number') S.counts[a] = { unread: page.unreadCount, total: page.total };
      renderList(); renderSide();
    } catch { /* stay quiet; the next poll tries again */ }
  }

  async function refreshCounts() {
    if (!S.boxes.length) return;
    const entries = S.boxes.map((b) => ({ address: b.address, token: b.token }));
    if (!S.noSummary) {
      try {
        const chunks = [];
        for (let i = 0; i < entries.length; i += 200) chunks.push(entries.slice(i, i + 200));
        const all = (await Promise.all(chunks.map((c) => api.summary(c)))).flatMap((r) => r.inboxes || []);
        for (const r of all) S.counts[normalize(r.address)] = r.error ? { error: r.error.code } : { unread: r.unreadCount || 0, total: r.total || 0 };
        renderSide(); return;
      } catch (err) {
        if (err instanceof ApiError && [404, 405, 501].includes(err.status)) S.noSummary = true; else return;
      }
    }
    const queue = [...entries];
    const worker = async () => {
      while (queue.length) {
        const e = queue.shift();
        try { const r = await api.getInbox(e.address, { token: e.token }); S.counts[e.address] = { unread: r.unreadCount || 0, total: r.total || 0 }; }
        catch (err) { S.counts[e.address] = { error: err.code || 'error' }; }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    renderSide();
  }

  // ── Reader ─────────────────────────────────────────────────
  async function openMessage(id) {
    const a = S.current;
    S.open = id;
    S.fresh.delete(id);
    S.msg = { data: null, loading: true, error: null, view: 'html', showImages: !config.blockRemoteImages };
    $('#app').classList.add('reading');
    $$('.row.sel').forEach((r) => { r.classList.remove('sel'); r.removeAttribute('aria-current'); });
    const row = $(`.row[data-id="${CSS.escape(id)}"]`);
    row?.classList.add('sel'); row?.classList.remove('fresh'); row?.setAttribute('aria-current', 'true');
    renderReader();
    msgCtrl?.abort(); msgCtrl = new AbortController();
    const seq = ++msgSeq;
    try {
      const m = await api.getMessage(a, id, { token: tokenOf(a), signal: msgCtrl.signal });
      if (seq !== msgSeq) return;
      S.msg = { ...S.msg, data: { ...m, read: true }, loading: false, view: m.html ? 'html' : 'text' };
      renderReader();
      if (!m.read) setRead(id, true, { quiet: true });
    } catch (err) {
      if (err.name === 'AbortError' || seq !== msgSeq) return;
      S.msg.loading = false; S.msg.error = err; renderReader();
    }
  }

  function closeMessage() {
    S.open = null; msgCtrl?.abort();
    S.msg = { data: null, loading: false, error: null, view: 'html', showImages: false };
    $('#app').classList.remove('reading');
    $$('.row.sel').forEach((r) => { r.classList.remove('sel'); r.removeAttribute('aria-current'); });
    renderReader();
  }

  function renderReader() {
    const el = $('#reader');
    const back = `<button type="button" class="icon-btn narrow-only" data-act="back" aria-label="Back">${I.back}</button>`;
    if (!S.open) { el.innerHTML = `<div class="reader-empty">${I.mail}<span>Select an email to read it</span></div>`; return; }
    if (S.msg.loading) {
      el.innerHTML = `<div class="reader-bar">${back}</div><div class="msg"><span class="sk" style="width:60%;height:18px"></span><br><span class="sk" style="width:35%"></span><br><br><span class="sk" style="height:260px"></span></div>`;
      return;
    }
    if (S.msg.error) {
      el.innerHTML = `<div class="reader-bar">${back}</div><div class="state">${I.alert}<h3>Couldn't open this email</h3><p>${esc(describeError(S.msg.error))}</p><button type="button" class="btn sm ghost" data-act="reopen">Try again</button></div>`;
      return;
    }
    const m = S.msg.data;
    const both = m.html && m.text;
    el.innerHTML = `
      <div class="reader-bar">${back}<span class="grow"></span>
        ${both ? `<div class="toggle" role="group" aria-label="Format"><button type="button" data-view="html" aria-pressed="${S.msg.view === 'html'}">HTML</button><button type="button" data-view="text" aria-pressed="${S.msg.view === 'text'}">Text</button></div>` : ''}
        <button type="button" class="icon-btn" data-act="unread" title="Mark as unread" aria-label="Mark as unread">${I.unread}</button>
        <button type="button" class="icon-btn danger" data-act="delete" title="Delete" aria-label="Delete">${I.trash}</button>
      </div>
      <article class="msg">
        <h2 class="msg-subj">${esc(m.subject || '(no subject)')}</h2>
        <div class="msg-meta">
          <span class="av" aria-hidden="true">${esc(initials(sender(m)))}</span>
          <div class="meta-main">
            <span><b>${esc(sender(m))}</b>${m.from?.name ? ` <span class="addr">&lt;${esc(m.from.address)}&gt;</span>` : ''}</span>
            <span class="meta-to">To ${esc((m.to || []).map((t) => t.address).join(', ') || S.current)}</span>
          </div>
          <time class="meta-date" datetime="${esc(m.receivedAt)}">${esc(fmtLong(m.receivedAt))}</time>
        </div>
        ${m.attachments?.length ? `<div class="atts">${m.attachments.map((a) => `<button type="button" class="att" data-att="${esc(a.id)}" title="Download ${esc(a.filename)}"><span class="ext">${esc((a.filename.split('.').pop() || 'file').slice(0, 4))}</span><span class="att-name">${esc(a.filename)}</span><span class="att-size">${esc(fmtSize(a.size || 0))}</span></button>`).join('')}</div>` : ''}
        <div id="msg-body"></div>
      </article>`;
    renderBody();
  }

  function renderBody() {
    const m = S.msg.data, host = $('#msg-body');
    if (!m || !host) return;
    if (S.msg.view === 'text' || !m.html) { host.innerHTML = `<pre class="plain">${linkify(m.text || 'This email has no text.')}</pre>`; return; }
    const cid = (id) => m.attachments?.find((x) => x.contentId === id && x.dataUrl)?.dataUrl || null;
    const clean = sanitizeEmail(m.html, { showImages: S.msg.showImages, cid });
    host.innerHTML = (clean.blockedImages ? `<div class="img-notice"><span>Remote images are hidden.</span><button type="button" class="text-btn" data-act="images">Show images</button></div>` : '') +
      '<iframe class="frame" title="Email content" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer"></iframe>';
    const frame = host.querySelector('iframe');
    frame.addEventListener('load', () => {
      try {
        const doc = frame.contentDocument;
        const fit = () => { frame.style.height = Math.max(80, doc.documentElement.scrollHeight) + 'px'; };
        fit();
        const fitObserver = new ResizeObserver(fit);
        fitObserver.observe(doc.documentElement);
      } catch { frame.style.height = '70vh'; }
    }, { once: true });
    frame.srcdoc = buildFrameDoc(clean, { showImages: S.msg.showImages });
  }

  // ── Actions ────────────────────────────────────────────────
  async function setRead(id, read, { quiet = false } = {}) {
    const a = S.current, item = S.list.items.find((m) => m.id === id), c = S.counts[a];
    const was = item ? item.read : !read;
    const apply = (v) => {
      if (item) item.read = v;
      if (S.msg.data?.id === id) S.msg.data.read = v;
      if (c && typeof c.unread === 'number' && was !== v) c.unread = Math.max(0, c.unread + (v ? -1 : 1));
    };
    apply(read); renderList(); renderSide();
    try { await api.setRead(a, id, read, { token: tokenOf(a) }); }
    catch (err) {
      if (c && typeof c.unread === 'number' && was !== read) c.unread += read ? 1 : -1;
      if (item) item.read = was;
      renderList(); renderSide(); if (!quiet) renderReader();
      toast(describeError(err), { bad: true });
    }
  }

  function remove(id) {
    if (S.pending.has(id)) return;
    const a = S.current;
    const vis = visible();
    const i = vis.findIndex((m) => m.id === id);
    const next = vis[i + 1] || vis[i - 1];
    const commit = async () => {
      S.pending.delete(id);
      try {
        await api.deleteMessage(a, id, { token: tokenOf(a) });
        if (S.list.address === a) S.list.items = S.list.items.filter((m) => m.id !== id);
      } catch (err) { renderList(); toast(`Couldn't delete: ${describeError(err)}`, { bad: true }); }
    };
    S.pending.set(id, { timer: setTimeout(commit, 5000), commit });
    if (S.open === id) { if (next && !matchMedia('(max-width: 899px)').matches) openMessage(next.id); else closeMessage(); }
    renderList();
    toast('Deleted', { action: 'Undo', ms: 5000, onAction: () => { const p = S.pending.get(id); if (p) { clearTimeout(p.timer); S.pending.delete(id); renderList(); } } });
  }
  addEventListener('pagehide', () => { for (const [, p] of S.pending) { clearTimeout(p.timer); p.commit(); } });

  async function download(attId) {
    const m = S.msg.data, a = m?.attachments?.find((x) => x.id === attId);
    if (!a) return;
    try {
      const blob = await api.downloadAttachment(S.current, m.id, a.id, { token: tokenOf(S.current) });
      const url = URL.createObjectURL(blob);
      const link = Object.assign(document.createElement('a'), { href: url, download: a.filename || 'attachment' });
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (err) { toast(`Couldn't download: ${describeError(err)}`, { bad: true }); }
  }

  // ── Docs ───────────────────────────────────────────────────
  const hl = (json) => esc(json).replace(/(&quot;(?:[^&]|&(?!quot;))*?&quot;)(\s*:)?|\b(true|false|null)\b|(-?\b\d+(?:\.\d+)?\b)/g,
    (m, str, colon, lit, num) => str ? `<span class="${colon ? 'c-key' : 'c-str'}">${str}</span>${colon || ''}` : lit ? `<span class="c-num">${lit}</span>` : `<span class="c-num">${num}</span>`);
  const cblock = (label, text, json) => `<div class="cblock"><div class="cb-head"><span>${esc(label)}</span><button type="button" class="cb-copy" data-copy="${esc(text)}">Copy</button></div><pre><code>${json ? hl(text) : esc(text)}</code></pre></div>`;
  let docsBuilt = false, docsObserver = null;

  function renderDocs() {
    if (docsBuilt) return;
    docsBuilt = true;
    const base = config.publicApiBase.replace(/\/+$/, '');
    const path = (p) => p.replace('{address}', 'hello%40yourdomain.com').replace('{id}', 'm_8f2k1').replace('{attachmentId}', 'att_1');
    const curl = (e) => {
      const lines = [`curl${e.method === 'GET' ? '' : ` -X ${e.method}`} "${base}${path(e.path)}${e.example || (e.params ? '?limit=25' : '')}"`];
      if (!e.path.startsWith('/auth/login') && e.path !== '/domains') lines.push('  -H "Authorization: Bearer YOUR_TOKEN"');
      if (e.body) lines.push('  -H "Content-Type: application/json"', `  -d '${JSON.stringify(e.body)}'`);
      return lines.join(' \\\n');
    };
    $('#docs-base').textContent = base;
    $('#docs-auth').innerHTML = cblock('Use the token', `curl "${base}/inboxes/hello%40yourdomain.com/messages" \\\n  -H "Authorization: Bearer YOUR_TOKEN"`);
    $('#docs-err').innerHTML = cblock('Error body', JSON.stringify({ error: { code: 'inbox_not_found', message: 'No inbox with that address.' } }, null, 2), true);
    $('#docs-nav-recipes').innerHTML = recipes.map((r) => `<a href="#api" data-jump="${r.id}"><span>${esc(r.title)}</span></a>`).join('');
    $('#docs-recipes').innerHTML = recipes.map((r) => `<section class="doc" id="${r.id}">
      <h2>${esc(r.title)}</h2>
      <p>${esc(r.about)}</p>
      ${r.steps.map(([label, code], i) => cblock(`${i + 1}. ${label}`, code.replaceAll('{base}', base))).join('')}
      ${r.note ? `<p>${esc(r.note)}</p>` : ''}
    </section>`).join('');
    $('#docs-nav-eps').innerHTML = endpoints.map((e) => `<a href="#api" data-jump="${e.id}"><span>${esc(e.title)}</span><span class="meth m-${e.method.toLowerCase()}">${e.method}</span></a>`).join('');
    $('#docs-eps').innerHTML = endpoints.map((e) => `<section class="doc" id="${e.id}">
      <h2>${esc(e.title)}</h2>
      <div class="endpoint"><span class="meth m-${e.method.toLowerCase()}">${e.method}</span><span>${esc(e.path)}</span></div>
      ${e.about ? `<p>${esc(e.about)}</p>` : ''}
      ${e.params ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Parameter</th><th>Type</th><th>Description</th></tr></thead><tbody>${e.params.map(([n, t, d]) => `<tr><td><code>${esc(n)}</code></td><td>${esc(t)}</td><td>${esc(d)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${cblock('Request', curl(e))}
      ${e.response ? cblock('Response', JSON.stringify(e.response, null, 2), true) : cblock('Response', e.method === 'DELETE' ? '204 No Content' : 'File bytes')}
    </section>`).join('');
    const links = $$('#docs [data-jump]');
    docsObserver = new IntersectionObserver((entries) => {
      for (const en of entries) if (en.isIntersecting) links.forEach((l) => l.classList.toggle('on', l.dataset.jump === en.target.id));
    }, { rootMargin: '-80px 0px -70% 0px' });
    $$('#docs .doc').forEach((s) => docsObserver.observe(s));
  }

  // ── Events ─────────────────────────────────────────────────
  function bind() {
    $('#app-name').textContent = config.appName;
    $('#demo-send').hidden = !config.useMock;

    // Landing
    const rowsEl = $('#rows');
    rowsEl.addEventListener('input', (e) => {
      const i = +e.target.dataset.i, r = S.rows[i];
      if (!r) return;
      if (e.target.classList.contains('p-email')) r.address = e.target.value; else r.password = e.target.value;
      if (r.err) {
        // Clear the error as soon as the person edits that row.
        r.err = null; r.field = null;
        const pair = e.target.closest('.pair');
        pair.querySelectorAll('.inp.bad').forEach((x) => x.classList.remove('bad'));
        pair.querySelectorAll('[aria-invalid]').forEach((x) => { x.removeAttribute('aria-invalid'); x.removeAttribute('aria-describedby'); });
        pair.querySelector('.pair-err')?.remove();
      }
      if (e.target.classList.contains('p-email')) setButton();
    });
    rowsEl.addEventListener('focusout', (e) => {
      // Point out a mistyped address when the person leaves the field.
      if (!e.target.classList?.contains('p-email')) return;
      const i = +e.target.dataset.i, r = S.rows[i], a = normalize(r?.address);
      if (!r || !a || r.err) return;
      const bad = domainError(a);
      if (bad && !rowsEl.contains(e.relatedTarget?.closest?.('[data-del]') || null)) {
        r.err = bad; r.field = 'email';
        const pair = e.target.closest('.pair');
        pair.querySelector('.inp')?.classList.add('bad');
        pair.insertAdjacentHTML('beforeend', `<p class="pair-err" id="p-err-${i}">${I.errDot}${esc(bad)}</p>`);
      }
    });
    rowsEl.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !e.target.classList.contains('p-email')) return;
      e.preventDefault(); $(`#p-pass-${e.target.dataset.i}`)?.focus();
    });
    rowsEl.addEventListener('click', (e) => {
      const eye = e.target.closest('[data-eye]');
      if (eye) { const i = +eye.dataset.eye; S.rows[i].show = !S.rows[i].show; renderRows(); const p = $(`#p-pass-${i}`); p.focus(); p.setSelectionRange?.(p.value.length, p.value.length); return; }
      const d = e.target.closest('[data-del]');
      if (d && !d.disabled) { const i = +d.dataset.del; S.rows.splice(i, 1); renderRows(); $(`#p-email-${Math.min(i, S.rows.length - 1)}`)?.focus(); }
    });
    rowsEl.addEventListener('paste', (e) => {
      // Pasting a list of addresses into an email box makes one row per address.
      const t = e.clipboardData?.getData('text') || '';
      const list = t.split(/[\s,;]+/).map(normalize).filter(Boolean);
      if (!e.target.classList.contains('p-email') || list.length < 2) return;
      e.preventDefault();
      const i = +e.target.dataset.i;
      const have = new Set(S.rows.map((r) => normalize(r.address)));
      const fresh = list.filter((a) => !have.has(a)).slice(0, MAX_ROWS - S.rows.length + 1);
      S.rows.splice(i, 1, ...fresh.map((a) => newRow(a)));
      renderRows(); $(`#p-pass-${i}`)?.focus();
      if (fresh.length < list.length) toast(`Added ${fresh.length} of ${list.length} addresses`);
    });
    $('#add-row').addEventListener('click', () => {
      if (S.rows.length >= MAX_ROWS) return;
      S.rows.push(newRow()); renderRows(); $(`#p-email-${S.rows.length - 1}`).focus();
    });
    $('#open-form').addEventListener('submit', (e) => { e.preventDefault(); submitLanding(); });
    $('#use-sample').addEventListener('click', () => {
      const empty = S.rows.findIndex((r) => !r.address && !r.password);
      const row = newRow(SAMPLE.address, SAMPLE.password);
      if (empty >= 0) S.rows[empty] = row; else if (S.rows.length < MAX_ROWS) S.rows.push(row);
      renderRows(); $('#open-btn').focus();
    });

    // Bulk
    $('#tab-one').addEventListener('click', () => setMode('one'));
    $('#tab-bulk').addEventListener('click', () => setMode('bulk'));
    $('.tabs-mini').addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const b = $('#tab-one').getAttribute('aria-selected') === 'true'; setMode(b ? 'bulk' : 'one'); $(b ? '#tab-bulk' : '#tab-one').focus(); }
    });
    let bt;
    const bulkChanged = () => { clearTimeout(bt); bt = setTimeout(renderBulkSummary, 150); $('#bulk-result').hidden = true; };
    $('#bulk-text').addEventListener('input', bulkChanged);
    $('#bulk-shared').addEventListener('input', bulkChanged);
    $('#bulk-eye').innerHTML = I.eye;
    $('#bulk-eye').addEventListener('click', () => {
      const p = $('#bulk-shared'), show = p.type === 'password';
      p.type = show ? 'text' : 'password';
      $('#bulk-eye').innerHTML = show ? I.eyeOff : I.eye;
      $('#bulk-eye').setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });
    $('#bulk-file').addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      e.target.value = '';
      if (!f) return;
      if (f.size > 1048576) { toast('That file is over 1 MB. Use a smaller list.', { bad: true }); return; }
      const t = await f.text();
      const box = $('#bulk-text');
      box.value = box.value.trim() ? `${box.value.trim()}\n${t}` : t;
      renderBulkSummary(); $('#bulk-result').hidden = true;
    });
    $('#bulk-form').addEventListener('submit', (e) => { e.preventDefault(); submitBulk(); });
    $('#bulk-stop').addEventListener('click', () => { bulkStop = true; $('#bulk-progress-text').textContent = 'Stopping…'; });
    $('#bulk-result').addEventListener('click', (e) => { if (e.target.closest('[data-bulk="open"]')) go('#inbox'); });

    // Sidebar
    $('#side').addEventListener('click', (e) => {
      const r = e.target.closest('[data-remove]'); if (r) { removeBox(r.dataset.remove); return; }
      const b = e.target.closest('[data-box]'); if (b) selectBox(b.dataset.box);
    });
    $('#side-filter').addEventListener('input', (e) => { sideFilter = e.target.value; renderSide(); });
    $('#signout-all').addEventListener('click', (e) => {
      const b = e.currentTarget;
      if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = `Sign out of all ${S.boxes.length}? Click again`; setTimeout(() => { delete b.dataset.sure; b.textContent = 'Sign out of all'; }, 4000); return; }
      delete b.dataset.sure; b.textContent = 'Sign out of all';
      const tokens = S.boxes.map((x) => x.token);
      S.boxes = []; S.counts = {}; S.current = null; persist(); remember();
      tokens.forEach((t) => api.logout(t).catch(() => {}));
      go('');
      toast('Signed out of every address');
    });
    $('#side-add-btn').addEventListener('click', () => {
      $('#side-add').hidden = false; $('#side-add-btn').hidden = true;
      $('#side-err').textContent = ''; $('#side-add-input').focus();
    });
    $('#side-add').addEventListener('submit', (e) => { e.preventDefault(); sideAdd(); });
    $('#side-add-cancel').addEventListener('click', () => { $('#side-add').hidden = true; $('#side-add-btn').hidden = false; $('#side-err').textContent = ''; });
    $('#side-add').addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { $('#side-add').hidden = true; $('#side-add-btn').hidden = false; }
    });

    // Session ended: sign in again from the list
    $('#list-body').addEventListener('submit', async (e) => {
      if (e.target.id !== 'reauth') return;
      e.preventDefault();
      const pass = $('#reauth-pass'), btn = e.target.querySelector('button');
      if (!pass.value) { pass.focus(); return; }
      btn.disabled = true;
      const err = await signIn(S.current, pass.value);
      btn.disabled = false;
      if (err) { $('#reauth-err').textContent = err; pass.value = ''; pass.focus(); return; }
      loadList(); refreshCounts();
    });
    $('#menu-btn').addEventListener('click', () => $('#app').classList.add('side-open'));
    $('#side-close').addEventListener('click', () => $('#app').classList.remove('side-open'));
    $('#scrim').addEventListener('click', () => $('#app').classList.remove('side-open'));
    $('#demo-send').addEventListener('click', () => { if (S.current) { mockDeliver(S.current); poll(); } });

    // List
    $('#refresh-btn').addEventListener('click', () => { loadList({ quiet: true }); refreshCounts(); });
    $('#copy-addr').addEventListener('click', () => copy(S.current, 'Address copied'));
    let st;
    $('#search').addEventListener('input', (e) => { clearTimeout(st); st = setTimeout(() => { S.q = e.target.value.trim(); loadList(); }, 280); });
    $('#list-body').addEventListener('click', (e) => {
      const row = e.target.closest('[data-id]'); if (row) { openMessage(row.dataset.id); return; }
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'retry') loadList();
      if (act === 'more') loadList({ more: true });
      if (act === 'clear') { S.q = ''; $('#search').value = ''; loadList(); }
    });

    // Reader
    $('#reader').addEventListener('click', (e) => {
      const t = e.target.closest('[data-act],[data-view],[data-att]');
      if (!t) return;
      const m = S.msg.data;
      if (t.dataset.att) return download(t.dataset.att);
      if (t.dataset.view) { S.msg.view = t.dataset.view; $$('#reader [data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === S.msg.view))); renderBody(); return; }
      const act = t.dataset.act;
      if (act === 'back') closeMessage();
      if (act === 'reopen' && S.open) openMessage(S.open);
      if (act === 'unread' && m) { setRead(m.id, false); closeMessage(); }
      if (act === 'delete' && m) remove(m.id);
      if (act === 'images') { S.msg.showImages = true; renderBody(); }
    });

    // Docs
    $('#docs').addEventListener('click', (e) => {
      const c = e.target.closest('[data-copy]'); if (c) { copy(c.dataset.copy); return; }
      const j = e.target.closest('[data-jump]');
      if (j) { e.preventDefault(); document.getElementById(j.dataset.jump)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
    });

    addEventListener('hashchange', route);

    // Keyboard (inbox only)
    addEventListener('keydown', (e) => {
      if ($('#app').hidden || e.metaKey || e.ctrlKey || e.altKey) return;
      const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName);
      if (e.key === 'Escape') {
        if (typing && document.activeElement.id === 'search' && S.q) { $('#search').value = ''; S.q = ''; loadList(); }
        else if ($('#app').classList.contains('side-open')) $('#app').classList.remove('side-open');
        else if (S.open) closeMessage();
        return;
      }
      if (typing) return;
      const vis = visible(), i = vis.findIndex((m) => m.id === S.open);
      const to = (n) => { const m = vis[n]; if (m) { openMessage(m.id); $(`.row[data-id="${CSS.escape(m.id)}"]`)?.scrollIntoView({ block: 'nearest' }); } };
      if (e.key === 'j') to(i < 0 ? 0 : Math.min(vis.length - 1, i + 1));
      else if (e.key === 'k') to(Math.max(0, i - 1));
      else if (e.key === '/') { e.preventDefault(); $('#search').focus(); }
      else if (e.key === 'r') { loadList({ quiet: true }); refreshCounts(); }
      else if ((e.key === 'Delete' || e.key === '#') && S.msg.data) remove(S.msg.data.id);
    });

    document.addEventListener('visibilitychange', poll);
    if (config.pollSeconds > 0) setInterval(poll, config.pollSeconds * 1000);
    setInterval(() => $$('.row time').forEach((t) => { t.textContent = fmtShort(t.getAttribute('datetime')); }), 60000);
  }

  // ── Boot ───────────────────────────────────────────────────
  function start(saved = {}) {
    S.boxes = loadBoxes();
    const want = saved.current || recall();
    S.current = hasBox(want) ? want : S.boxes[0]?.address || null;
    if (saved.q) { S.q = saved.q; $('#search').value = saved.q; }
    bind();
    route();
    if (saved.open && location.hash === '#inbox') {
      const wait = setInterval(() => { if (!S.list.loading) { clearInterval(wait); if (S.list.items.some((m) => m.id === saved.open)) openMessage(saved.open); } }, 100);
    }
    globalThis.claude?.hot?.snapshot?.(() => ({ current: S.current, q: S.q, open: S.open }));
  }

  const hot = globalThis.claude?.hot;
  if (hot?.ready) hot.ready(start); else start(hot?.data ?? {});
}
