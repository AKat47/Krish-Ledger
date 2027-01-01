const express = require('express');

// Fields a client may never set: Mongo/Mongoose internals and timestamps.
const PROTECTED = new Set(['_id', 'id', '__v', 'createdAt', 'updatedAt']);
const OBJECT_ID = /^[a-f0-9]{24}$/i;

function badRequest(message) {
  const e = new Error(message);
  e.status = 400;
  return e;
}

// Top-level schema paths the client may write. Returns null for models
// without a schema (test doubles), in which case only the generic guards apply.
function writableFields(Model) {
  const paths = Model.schema && Model.schema.paths;
  if (!paths) return null;
  return new Set(Object.keys(paths).filter(p => !PROTECTED.has(p) && !p.includes('.')));
}

// Copy only known, scalar fields from the request body. This blocks mass
// assignment (_id, timestamps), MongoDB update operators ($set, $unset, ...),
// dotted / prototype paths, and object values smuggled into scalar fields.
function pickBody(body, fields) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('Request body must be a JSON object');
  }
  const out = {};
  for (const [key, value] of Object.entries(body)) {
    if (PROTECTED.has(key)) continue;
    if (key.startsWith('$') || key.includes('.') || key === '__proto__' || key === 'constructor' || key === 'prototype') {
      throw badRequest(`Invalid field name: ${key}`);
    }
    if (fields && !fields.has(key)) continue;
    if (value !== null && typeof value === 'object') {
      throw badRequest(`Field "${key}" must be a plain value`);
    }
    out[key] = value;
  }
  return out;
}

function checkId(req, res, next) {
  if (!OBJECT_ID.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
  next();
}

module.exports = function crudRouter(Model, populate = []) {
  const r = express.Router();
  const fields = writableFields(Model);

  r.get('/', async (req, res, next) => {
    try {
      let q = Model.find().sort({ createdAt: -1 });
      populate.forEach(f => { q = q.populate(f); });
      res.json(await q);
    } catch (e) { next(e); }
  });

  r.post('/', async (req, res, next) => {
    try { res.status(201).json(await Model.create(pickBody(req.body, fields))); }
    catch (e) { next(e); }
  });

  r.put('/:id', checkId, async (req, res, next) => {
    try {
      const update = { $set: pickBody(req.body, fields) };
      const doc = await Model.findByIdAndUpdate(req.params.id, update, { returnDocument: 'after', runValidators: true });
      if (!doc) return res.status(404).json({ error: 'Not found' });
      res.json(doc);
    } catch (e) { next(e); }
  });

  r.delete('/:id', checkId, async (req, res, next) => {
    try {
      await Model.findByIdAndDelete(req.params.id);
      res.json({ success: true });
    } catch (e) { next(e); }
  });

  return r;
};

module.exports.pickBody = pickBody;
