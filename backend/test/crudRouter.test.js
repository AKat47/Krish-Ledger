const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');
const crudRouter = require('../middleware/crudRouter');

// Minimal in-memory stand-in for a Mongoose model, covering only the
// methods crudRouter uses.
function fakeModel(seed = []) {
  let docs = seed.map(d => ({ ...d }));
  let nextId = 100;
  const calls = { sort: [], populate: [], update: [] };
  const Model = {
    find() {
      const q = {
        _sort: null,
        sort(s) { calls.sort.push(s); this._sort = s; return this; },
        populate(f) { calls.populate.push(f); return this; },
        then(res, rej) {
          const out = [...docs];
          if (this._sort && this._sort.createdAt === -1) out.sort((a, b) => b.createdAt - a.createdAt);
          return Promise.resolve(out).then(res, rej);
        },
      };
      return q;
    },
    async create(body) {
      if (body.fail) throw new Error('validation failed');
      const doc = { _id: String(nextId++), createdAt: Date.now(), ...body };
      docs.push(doc);
      return doc;
    },
    async findByIdAndUpdate(id, body, opts) {
      calls.update.push({ body, opts });
      const i = docs.findIndex(d => d._id === id);
      if (i === -1) return null;
      docs[i] = { ...docs[i], ...body.$set };
      return docs[i];
    },
    async findByIdAndDelete(id) {
      const i = docs.findIndex(d => d._id === id);
      if (i === -1) return null;
      return docs.splice(i, 1)[0];
    },
    get docs() { return docs; },
    calls,
  };
  return Model;
}

const A = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const B = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const MISSING = 'cccccccccccccccccccccccc';

function makeApp(Model, populate) {
  const app = express();
  app.use(express.json());
  app.use('/items', crudRouter(Model, populate));
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }));
  return app;
}

describe('crudRouter', () => {
  let Model, app;
  beforeEach(() => {
    Model = fakeModel([
      { _id: A, name: 'old', createdAt: 1 },
      { _id: B, name: 'new', createdAt: 2 },
    ]);
    app = makeApp(Model);
  });

  test('GET / lists documents newest first', async () => {
    const res = await request(app).get('/items');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.map(d => d._id), [B, A]);
    assert.deepEqual(Model.calls.sort, [{ createdAt: -1 }]);
  });

  test('GET / applies each populate field', async () => {
    app = makeApp(Model, ['cropId', 'other']);
    await request(app).get('/items').expect(200);
    assert.deepEqual(Model.calls.populate, ['cropId', 'other']);
  });

  test('POST / creates and returns 201', async () => {
    const res = await request(app).post('/items').send({ name: 'x' });
    assert.equal(res.status, 201);
    assert.equal(res.body.name, 'x');
    assert.ok(res.body._id);
    assert.equal(Model.docs.length, 3);
  });

  test('POST / forwards model errors to the error handler', async () => {
    const res = await request(app).post('/items').send({ fail: true });
    assert.equal(res.status, 500);
    assert.equal(res.body.error, 'validation failed');
  });

  test('PUT /:id updates with validators and returns new doc', async () => {
    const res = await request(app).put(`/items/${A}`).send({ name: 'renamed' });
    assert.equal(res.status, 200);
    assert.equal(res.body.name, 'renamed');
    assert.deepEqual(Model.calls.update[0].opts, { returnDocument: 'after', runValidators: true });
    assert.deepEqual(Model.calls.update[0].body, { $set: { name: 'renamed' } });
  });

  test('PUT /:id returns 404 when missing', async () => {
    const res = await request(app).put(`/items/${MISSING}`).send({ name: 'x' });
    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { error: 'Not found' });
  });

  test('DELETE /:id removes the document', async () => {
    const res = await request(app).delete(`/items/${A}`);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { success: true });
    assert.deepEqual(Model.docs.map(d => d._id), [B]);
  });
});

describe('crudRouter input guards', () => {
  let Model, app;
  beforeEach(() => {
    Model = fakeModel([{ _id: A, name: 'old', createdAt: 1 }]);
    // Give the double a schema so the field allow-list applies.
    Model.schema = { paths: { _id: {}, __v: {}, createdAt: {}, updatedAt: {}, name: {}, amount: {} } };
    app = makeApp(Model);
  });

  test('POST drops _id, timestamps and unknown fields', async () => {
    const res = await request(app).post('/items')
      .send({ _id: MISSING, createdAt: 5, updatedAt: 6, __v: 9, name: 'x', amount: 1, isAdmin: true });
    assert.equal(res.status, 201);
    const created = Model.docs.at(-1);
    assert.notEqual(created._id, MISSING);
    assert.equal(created.isAdmin, undefined);
    assert.equal(created.__v, undefined);
    assert.equal(created.name, 'x');
  });

  test('PUT rejects MongoDB update operators', async () => {
    const res = await request(app).put(`/items/${A}`).send({ $unset: { name: 1 } });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /Invalid field name/);
    assert.equal(Model.calls.update.length, 0);
  });

  test('rejects dotted and prototype-polluting keys', async () => {
    for (const body of ['{"a.b":1}', '{"__proto__":{"polluted":1}}', '{"constructor":{"prototype":{}}}']) {
      const res = await request(app).post('/items').set('Content-Type', 'application/json').send(body);
      assert.equal(res.status, 400, body);
    }
    assert.equal({}.polluted, undefined);
  });

  test('rejects object values (query-operator smuggling)', async () => {
    const res = await request(app).post('/items').send({ name: { $gt: '' } });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /plain value/);
  });

  test('rejects array bodies (bulk insert)', async () => {
    const res = await request(app).post('/items').send([{ name: 'a' }, { name: 'b' }]);
    assert.equal(res.status, 400);
    assert.equal(Model.docs.length, 1);
  });

  test('PUT and DELETE reject malformed ids with 400', async () => {
    assert.equal((await request(app).put('/items/not-an-id').send({ name: 'x' })).status, 400);
    assert.equal((await request(app).delete('/items/%24where')).status, 400);
    assert.equal(Model.docs.length, 1);
  });
});
