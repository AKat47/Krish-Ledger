import { describe, test, expect, vi } from 'vitest';
import { api, getPasscode, setPasscode } from './client';

const ok = body => ({ ok: true, status: 200, json: async () => body });

describe('api client', () => {
  test('list issues GET to /api/<collection>', async () => {
    const fetch = vi.fn(async () => ok([{ _id: 1 }]));
    vi.stubGlobal('fetch', fetch);
    await expect(api.expenses.list()).resolves.toEqual([{ _id: 1 }]);
    const [url, opts] = fetch.mock.calls[0];
    expect(url).toBe('/api/expenses');
    expect(opts.method).toBe('GET');
    expect(opts.body).toBeUndefined();
  });

  test('create / update / delete use the right verbs, paths and JSON body', async () => {
    const fetch = vi.fn(async () => ok({}));
    vi.stubGlobal('fetch', fetch);
    await api.crops.create({ name: 'Paddy' });
    await api.income.update('abc', { amount: 5 });
    await api.inputs.delete('xyz');
    expect(fetch.mock.calls.map(([u, o]) => [o.method, u])).toEqual([
      ['POST', '/api/crops'],
      ['PUT', '/api/income/abc'],
      ['DELETE', '/api/inputs/xyz'],
    ]);
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ name: 'Paddy' });
    expect(fetch.mock.calls[0][1].headers['Content-Type']).toBe('application/json');
  });

  test('throws the server error message on failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 400, json: async () => ({ error: 'amount required' }) })));
    await expect(api.expenses.create({})).rejects.toThrow('amount required');
  });

  test('falls back to the status code when the error body is not JSON', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 502, json: async () => { throw new Error('x'); } })));
    await expect(api.crops.list()).rejects.toThrow('Error 502');
  });

  test('sends the stored passcode as X-Ledger-Key, and nothing when unset', async () => {
    const fetch = vi.fn(async () => ok([]));
    vi.stubGlobal('fetch', fetch);
    await api.crops.list();
    expect(fetch.mock.calls[0][1].headers).not.toHaveProperty('X-Ledger-Key');
    setPasscode('mango-tree-42');
    expect(getPasscode()).toBe('mango-tree-42');
    await api.crops.list();
    expect(fetch.mock.calls[1][1].headers['X-Ledger-Key']).toBe('mango-tree-42');
    setPasscode('');
    expect(getPasscode()).toBe('');
  });

  test('errors carry the HTTP status', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 401, json: async () => ({ error: 'Passcode required' }) })));
    await expect(api.crops.list()).rejects.toMatchObject({ status: 401, message: 'Passcode required' });
  });
});
