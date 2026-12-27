const { test, describe, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const mongoose = require('mongoose');
const { Crop, Expense, Income, Input } = require('../models');
const app = require('../server');

// The app is imported without connecting to MongoDB; model statics are
// mocked per test so no database is touched.
mongoose.set('bufferCommands', false);

function stubFind(Model, rows) {
  const q = { sort: () => q, populate: () => q, then: (r, j) => Promise.resolve(rows).then(r, j) };
  return mock.method(Model, 'find', () => q);
}

describe('server app', () => {
  afterEach(() => mock.restoreAll());

  test('GET /api/health reports db disconnected', async () => {
    const res = await request(app).get('/api/health');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { status: 'ok', db: 'disconnected' });
  });

  for (const [path, Model] of [['crops', Crop], ['expenses', Expense], ['income', Income], ['inputs', Input]]) {
    test(`GET /api/${path} is wired to its model`, async () => {
      const find = stubFind(Model, [{ _id: '1', tag: path }]);
      const res = await request(app).get(`/api/${path}`);
      assert.equal(res.status, 200);
      assert.deepEqual(res.body, [{ _id: '1', tag: path }]);
      assert.equal(find.mock.callCount(), 1);
    });
  }

  test('POST /api/expenses passes the JSON body to create', async () => {
    const create = mock.method(Expense, 'create', async b => ({ _id: 'x', ...b }));
    const body = { category: 'Labour', amount: 300, date: '2026-03-01', desc: 'harvest help' };
    const res = await request(app).post('/api/expenses').send(body);
    assert.equal(res.status, 201);
    assert.deepEqual(create.mock.calls[0].arguments[0], body);
    assert.equal(res.body._id, 'x');
  });

  test('errors become a 500 JSON response', async () => {
    mock.method(console, 'error', () => {});
    mock.method(Income, 'create', async () => { throw new Error('boom'); });
    const res = await request(app).post('/api/income').send({});
    assert.equal(res.status, 500);
    assert.deepEqual(res.body, { error: 'boom' });
  });

  test('CORS allows vercel.app origins', async () => {
    const res = await request(app).get('/api/health').set('Origin', 'https://krishi.vercel.app');
    assert.equal(res.headers['access-control-allow-origin'], 'https://krishi.vercel.app');
  });

  test('CORS does not allow unknown origins', async () => {
    const res = await request(app).get('/api/health').set('Origin', 'https://evil.example.com');
    assert.equal(res.headers['access-control-allow-origin'], undefined);
  });
});
