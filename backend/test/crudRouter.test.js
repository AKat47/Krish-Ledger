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
      calls.update.push(opts);
      const i = docs.findIndex(d => d._id === id);
      if (i === -1) return null;
      docs[i] = { ...docs[i], ...body };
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

function makeApp(Model, populate) {
  const app = express();
  app.use(express.json());
  app.use('/items', crudRouter(Model, populate));
  app.use((err, req, res, next) => res.status(500).json({ error: err.message }));
  return app;
}

describe('crudRouter', () => {
  let Model, app;
  beforeEach(() => {
    Model = fakeModel([
      { _id: 'a', name: 'old', createdAt: 1 },
      { _id: 'b', name: 'new', createdAt: 2 },
    ]);
    app = makeApp(Model);
  });

  test('GET / lists documents newest first', async () => {
    const res = await request(app).get('/items');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.map(d => d._id), ['b', 'a']);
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
    const res = await request(app).put('/items/a').send({ name: 'renamed' });
    assert.equal(res.status, 200);
    assert.equal(res.body.name, 'renamed');
    assert.deepEqual(Model.calls.update[0], { new: true, runValidators: true });
  });

  test('PUT /:id returns 404 when missing', async () => {
    const res = await request(app).put('/items/zzz').send({ name: 'x' });
    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { error: 'Not found' });
  });

  test('DELETE /:id removes the document', async () => {
    const res = await request(app).delete('/items/a');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { success: true });
    assert.deepEqual(Model.docs.map(d => d._id), ['b']);
  });
});
