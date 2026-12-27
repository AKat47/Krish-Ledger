import { describe, test, expect, vi, afterEach } from 'vitest';
import {
  fmt, getId, fmtDate, monthKey, thisMonthKey,
  EXP_CATS, EXP_CAT_COLORS, INPUT_TYPES, INPUT_MARKET_RATE, STAGES, TABS,
} from './constants';

afterEach(() => vi.useRealTimers());

describe('fmt', () => {
  test('formats rupees with Indian digit grouping', () => {
    expect(fmt(1234567)).toBe('₹12,34,567');
    expect(fmt(500)).toBe('₹500');
  });
  test('treats missing / non-numeric values as zero', () => {
    expect(fmt(undefined)).toBe('₹0');
    expect(fmt(null)).toBe('₹0');
    expect(fmt('')).toBe('₹0');
  });
  test('accepts numeric strings and negatives', () => {
    expect(fmt('2500')).toBe('₹2,500');
    expect(fmt(-1500)).toBe('₹-1,500');
  });
});

describe('getId', () => {
  test('prefers Mongo _id, falls back to id', () => {
    expect(getId({ _id: 'a', id: 'b' })).toBe('a');
    expect(getId({ id: 'b' })).toBe('b');
    expect(getId(null)).toBeUndefined();
  });
});

describe('monthKey / thisMonthKey', () => {
  test('buckets ISO dates by YYYY-MM', () => {
    expect(monthKey('2026-03-15')).toBe('2026-03');
    expect(monthKey('2025-12-31')).toBe('2025-12');
    expect(monthKey('')).toBe('');
    expect(monthKey(undefined)).toBe('');
  });

  // BUG: monthKey('2026-03-01') parses the date-only string as UTC midnight
  // and then reads the *local* month. In any timezone west of UTC (e.g.
  // America/New_York) the 1st of a month is bucketed into the previous month,
  // so month filters and "this month" totals are off for those entries.
  // Correct in IST/UTC (which the tests pin), so left as a todo.
  test.todo('monthKey should not depend on the local timezone for date-only strings');

  test('thisMonthKey uses the current date', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 0, 9, 12));
    expect(thisMonthKey()).toBe('2026-01');
  });
});

describe('fmtDate', () => {
  test('formats as short en-IN date', () => {
    expect(fmtDate('2026-03-15')).toBe('15 Mar 26');
    expect(fmtDate('')).toBe('');
  });
});

describe('lookup tables', () => {
  test('every expense category has a colour', () => {
    EXP_CATS.forEach(c => expect(EXP_CAT_COLORS[c]).toMatch(/^#[0-9A-F]{6}$/i));
  });
  test('every input type has a market rate', () => {
    INPUT_TYPES.forEach(t => expect(typeof INPUT_MARKET_RATE[t]).toBe('number'));
  });
  test('stages match the backend Crop enum', () => {
    expect(STAGES).toEqual(['Sowing', 'Growing', 'Flowering', 'Harvest', 'Done']);
  });
  test('tab ids are unique', () => {
    expect(new Set(TABS.map(t => t.id)).size).toBe(TABS.length);
  });
});
