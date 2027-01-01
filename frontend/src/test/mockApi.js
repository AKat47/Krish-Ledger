import { vi } from 'vitest';

// In-memory backend behind a mocked global fetch. Mirrors the routes
// served by backend/middleware/crudRouter.js.
// Pass { passcode } to make every request require a matching X-Ledger-Key.
export function mockApi(seed = {}, { passcode } = {}) {
  const db = { crops: [], expenses: [], income: [], inputs: [], ...structuredClone(seed) };
  let n = 1000;
  const fail = {};
  const json = (status, body) => ({ ok: status < 400, status, json: async () => body });

  const fetch = vi.fn(async (url, opts = {}) => {
    const [, col, id] = url.match(/^\/api\/(\w+)(?:\/(\w+))?$/) || [];
    const method = opts.method || 'GET';
    if (passcode && opts.headers?.['X-Ledger-Key'] !== passcode) return json(401, { error: 'Passcode required' });
    if (!db[col]) return json(404, { error: 'no route' });
    if (fail[col]) return json(500, { error: fail[col] });
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    if (method === 'GET') return json(200, structuredClone(db[col]));
    if (method === 'POST') { const d = { _id: `id${n++}`, ...body }; db[col].unshift(d); return json(201, { ...d }); }
    const i = db[col].findIndex(d => d._id === id);
    if (method === 'PUT') {
      if (i < 0) return json(404, { error: 'Not found' });
      db[col][i] = { ...db[col][i], ...body };
      return json(200, { ...db[col][i] });
    }
    if (method === 'DELETE') { if (i >= 0) db[col].splice(i, 1); return json(200, { success: true }); }
  });

  vi.stubGlobal('fetch', fetch);
  return { db, fetch, fail };
}
