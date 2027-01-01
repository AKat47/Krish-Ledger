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

  test('POST /api/expenses strips fields outside the schema', async () => {
    const create = mock.method(Expense, 'create', async b => ({ _id: 'x', ...b }));
    const body = { _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', createdAt: 'then', category: 'Labour', amount: 1, date: 'd', desc: 'x', costMade: 5 };
    const res = await request(app).post('/api/expenses').send(body);
    assert.equal(res.status, 201);
    assert.deepEqual(create.mock.calls[0].arguments[0], { category: 'Labour', amount: 1, date: 'd', desc: 'x' });
  });

  test('PUT /api/crops/:id wraps the update in $set', async () => {
    const upd = mock.method(Crop, 'findByIdAndUpdate', async (id, u) => ({ _id: id, ...u.$set }));
    const res = await request(app).put('/api/crops/aaaaaaaaaaaaaaaaaaaaaaaa').send({ stage: 'Harvest', $where: 'x' });
    assert.equal(res.status, 400);
    const ok = await request(app).put('/api/crops/aaaaaaaaaaaaaaaaaaaaaaaa').send({ stage: 'Harvest' });
    assert.equal(ok.status, 200);
    assert.deepEqual(upd.mock.calls[0].arguments[1], { $set: { stage: 'Harvest' } });
  });

  test('Mongoose validation errors become 400', async () => {
    const res = await request(app).put('/api/crops/aaaaaaaaaaaaaaaaaaaaaaaa').send({ stage: 'Rotten' });
    // bufferCommands is off and there is no connection, so this either fails
    // validation (400) or reaches the driver (500); it must never be a 2xx.
    assert.ok(res.status >= 400);
    const v = mock.method(Income, 'create', async () => { const e = new Error('amount: required'); e.name = 'ValidationError'; throw e; });
    const bad = await request(app).post('/api/income').send({});
    assert.equal(bad.status, 400);
    assert.equal(v.mock.callCount(), 1);
  });

  test('malformed JSON is a 400, not a 500', async () => {
    const res = await request(app).post('/api/expenses').set('Content-Type', 'application/json').send('{bad');
    assert.equal(res.status, 400);
  });

  test('unknown /api routes are a JSON 404', async () => {
    const res = await request(app).get('/api/nope');
    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { error: 'Not found' });
  });

  test('500s hide the error message in production', async () => {
    mock.method(console, 'error', () => {});
    mock.method(Income, 'create', async () => { throw new Error('internal detail'); });
    withEnv({ NODE_ENV: 'production', LEDGER_API_KEY: 'k' });
    const res = await request(app).post('/api/income').set('X-Ledger-Key', 'k').send({});
    assert.equal(res.status, 500);
    assert.deepEqual(res.body, { error: 'Server Error' });
  });
});

const saved = {};
function withEnv(vars) {
  for (const [k, v] of Object.entries(vars)) {
    if (!(k in saved)) saved[k] = process.env[k];
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
}
function restoreEnv() {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
    delete saved[k];
  }
}

describe('CORS', () => {
  afterEach(restoreEnv);
  const acao = async origin =>
    (await request(app).get('/api/health').set('Origin', origin)).headers['access-control-allow-origin'];

  test('allows the production frontend and its Vercel aliases by default', async () => {
    for (const o of ['https://krish-ledger.vercel.app',
      'https://krish-ledger-akat47s-projects.vercel.app',
      'https://krish-ledger-git-main-akat47s-projects.vercel.app']) {
      assert.equal(await acao(o), o);
    }
  });

  test('does not allow other vercel.app sites', async () => {
    assert.equal(await acao('https://krishi.vercel.app'), undefined);
    assert.equal(await acao('https://evil-krish-ledger.vercel.app'), undefined);
  });

  test('does not allow unknown origins', async () => {
    assert.equal(await acao('https://evil.example.com'), undefined);
  });

  test('allows the Vite dev server only outside production', async () => {
    assert.equal(await acao('http://localhost:5173'), 'http://localhost:5173');
    withEnv({ NODE_ENV: 'production' });
    assert.equal(await acao('http://localhost:5173'), undefined);
    assert.equal(await acao('https://krish-ledger.vercel.app'), 'https://krish-ledger.vercel.app');
  });

  test('ALLOWED_ORIGINS replaces the defaults; FRONTEND_URL adds one', async () => {
    withEnv({ ALLOWED_ORIGINS: 'https://a.example.com/, https://b.example.com', FRONTEND_URL: 'https://c.example.com' });
    assert.equal(await acao('https://b.example.com'), 'https://b.example.com');
    assert.equal(await acao('https://c.example.com'), 'https://c.example.com');
    assert.equal(await acao('https://krish-ledger.vercel.app'), undefined);
  });

  test('preflight allows the passcode header and does not need the passcode', async () => {
    withEnv({ LEDGER_API_KEY: 'secret-pass' });
    const res = await request(app).options('/api/expenses')
      .set('Origin', 'https://krish-ledger.vercel.app')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,x-ledger-key');
    assert.equal(res.status, 204);
    assert.match(res.headers['access-control-allow-headers'], /X-Ledger-Key/i);
    assert.equal(res.headers['access-control-allow-credentials'], undefined);
  });
});

describe('passcode (LEDGER_API_KEY)', () => {
  afterEach(() => { restoreEnv(); mock.restoreAll(); });

  test('rejects requests without the passcode', async () => {
    withEnv({ LEDGER_API_KEY: 'secret-pass' });
    const find = stubFind(Expense, []);
    const res = await request(app).get('/api/expenses');
    assert.equal(res.status, 401);
    assert.deepEqual(res.body, { error: 'Passcode required' });
    assert.equal(find.mock.callCount(), 0);
  });

  test('rejects a wrong passcode on every verb', async () => {
    withEnv({ LEDGER_API_KEY: 'secret-pass' });
    const id = 'aaaaaaaaaaaaaaaaaaaaaaaa';
    for (const [m, p] of [['get', '/api/crops'], ['post', '/api/income'], ['put', `/api/inputs/${id}`], ['delete', `/api/expenses/${id}`]]) {
      const res = await request(app)[m](p).set('X-Ledger-Key', 'secret-pasX').send({});
      assert.equal(res.status, 401, `${m} ${p}`);
    }
  });

  test('accepts the right passcode', async () => {
    withEnv({ LEDGER_API_KEY: 'secret-pass' });
    stubFind(Crop, [{ _id: '1' }]);
    const res = await request(app).get('/api/crops').set('X-Ledger-Key', 'secret-pass');
    assert.equal(res.status, 200);
  });

  test('health check stays public', async () => {
    withEnv({ LEDGER_API_KEY: 'secret-pass', NODE_ENV: 'production' });
    assert.equal((await request(app).get('/api/health')).status, 200);
  });

  test('fails closed in production when LEDGER_API_KEY is missing', async () => {
    withEnv({ LEDGER_API_KEY: undefined, NODE_ENV: 'production' });
    const find = stubFind(Expense, []);
    const res = await request(app).get('/api/expenses');
    assert.equal(res.status, 503);
    assert.equal(find.mock.callCount(), 0);
  });
});

// Keep this suite last: it exhausts the per-process rate-limit window.
describe('passcode rate limit', () => {
  afterEach(restoreEnv);

  test('wrong passcodes are throttled with 429, health stays up', async () => {
    withEnv({ LEDGER_API_KEY: 'secret-pass' });
    const codes = [];
    for (let i = 0; i < 70; i++) {
      codes.push((await request(app).get('/api/crops').set('X-Ledger-Key', 'nope')).status);
    }
    const first429 = codes.indexOf(429);
    assert.ok(first429 > 40 && first429 <= 60, `throttled after ${first429}`);
    assert.ok(codes.slice(0, first429).every(c => c === 401));
    assert.ok(codes.slice(first429).every(c => c === 429));
    assert.equal((await request(app).get('/api/health')).status, 200);
  });
});
