const BASE = import.meta.env.VITE_API_URL
  ? `${import.meta.env.VITE_API_URL}/api`
  : '/api';

// The family passcode is typed in once per device and kept in localStorage.
// It is deliberately NOT a build-time env var: anything baked into the Vite
// bundle is readable by every visitor of the public site.
const KEY_STORAGE = 'krishiLedger.passcode';

export function getPasscode() {
  try { return localStorage.getItem(KEY_STORAGE) || ''; } catch { return ''; }
}

export function setPasscode(code) {
  try {
    if (code) localStorage.setItem(KEY_STORAGE, code);
    else localStorage.removeItem(KEY_STORAGE);
  } catch { /* storage unavailable (private mode): passcode lasts this page only */ }
}

async function req(method, path, body) {
  const passcode = getPasscode();
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(passcode ? { 'X-Ledger-Key': passcode } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const e = await res.json().catch(() => ({}));
    const err = new Error(e.error || `Error ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

const crud = (path) => ({
  list:   ()       => req('GET',    `/${path}`),
  create: (d)      => req('POST',   `/${path}`, d),
  update: (id, d)  => req('PUT',    `/${path}/${id}`, d),
  delete: (id)     => req('DELETE', `/${path}/${id}`),
});

export const api = {
  crops:    crud('crops'),
  expenses: crud('expenses'),
  income:   crud('income'),
  inputs:   crud('inputs'),
};
