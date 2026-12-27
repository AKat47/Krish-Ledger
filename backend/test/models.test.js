const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { Crop, Expense, Income, Input } = require('../models');

// validateSync runs schema validation in-process; no database needed.
const errs = doc => Object.keys(doc.validateSync()?.errors || {}).sort();

describe('Crop schema', () => {
  test('requires name and season, defaults stage to Sowing', () => {
    assert.deepEqual(errs(new Crop({})), ['name', 'season']);
    const c = new Crop({ name: '  Paddy  ', season: 'Thai' });
    assert.equal(c.validateSync(), undefined);
    assert.equal(c.name, 'Paddy');
    assert.equal(c.stage, 'Sowing');
    assert.equal(c.sowDate, '');
  });

  test('rejects unknown stage', () => {
    assert.deepEqual(errs(new Crop({ name: 'x', season: 'y', stage: 'Rotten' })), ['stage']);
  });
});

describe('Expense schema', () => {
  test('requires category, amount, date, desc', () => {
    assert.deepEqual(errs(new Expense({})), ['amount', 'category', 'date', 'desc']);
  });

  test('rejects negative amounts', () => {
    const e = new Expense({ category: 'Labour', amount: -1, date: '2026-01-01', desc: 'x' });
    assert.deepEqual(errs(e), ['amount']);
  });

  test('cropId defaults to null and casts amount', () => {
    const e = new Expense({ category: 'Labour', amount: '250', date: '2026-01-01', desc: 'weeding' });
    assert.equal(e.validateSync(), undefined);
    assert.equal(e.amount, 250);
    assert.equal(e.cropId, null);
  });

  test('rejects an invalid cropId', () => {
    const e = new Expense({ category: 'Labour', amount: 1, date: '2026-01-01', desc: 'x', cropId: 'nope' });
    assert.deepEqual(errs(e), ['cropId']);
  });
});

describe('Income schema', () => {
  test('requires source, amount, date', () => {
    assert.deepEqual(errs(new Income({})), ['amount', 'date', 'source']);
    assert.deepEqual(errs(new Income({ source: 'Crop Sale', amount: -5, date: 'd' })), ['amount']);
  });
});

describe('Input schema', () => {
  test('requires name, type, date, quantity; costs default to 0', () => {
    assert.deepEqual(errs(new Input({})), ['date', 'name', 'quantity', 'type']);
    const i = new Input({ name: 'Panchakavya', type: 'Panchakavya', date: 'd', quantity: '10 l' });
    assert.equal(i.validateSync(), undefined);
    assert.equal(i.costMade, 0);
    assert.equal(i.marketValue, 0);
  });
});
