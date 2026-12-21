// Signed-in addresses live in the visitor's own browser (localStorage).
// Only the address and the session token from POST /auth/login are kept,
// never the password.

const KEY = 'mailbox.v2.sessions';

let memory = '[]'; // fallback when storage is blocked
const read = () => { try { return localStorage.getItem(KEY) ?? memory; } catch { return memory; } };
const write = (v) => { memory = v; try { localStorage.setItem(KEY, v); } catch { /* private mode */ } };

export const normalize = (a) => String(a || '').trim().toLowerCase();
export const isEmail = (a) => /^[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}$/i.test(String(a).trim());

export function loadBoxes() {
  try {
    const list = JSON.parse(read() || '[]');
    return Array.isArray(list) ? list.filter((b) => b && isEmail(b.address) && b.token) : [];
  } catch { return []; }
}

export function saveBoxes(list) {
  write(JSON.stringify(list.map(({ address, token }) => ({ address, token }))));
}
