import { describe, test, expect } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useData } from './useData';
import { mockApi } from '../test/mockApi';

const seed = {
  crops: [{ _id: 'c1', name: 'Paddy' }],
  expenses: [{ _id: 'e1', amount: 100, desc: 'seed' }],
  income: [{ _id: 'i1', amount: 500, source: 'Crop Sale' }],
  inputs: [],
};

describe('useData', () => {
  test('loads all four collections', async () => {
    mockApi(seed);
    const { result } = renderHook(() => useData());
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBeNull();
    expect(result.current.crops).toEqual(seed.crops);
    expect(result.current.expenses).toEqual(seed.expenses);
    expect(result.current.income).toEqual(seed.income);
    expect(result.current.inputs).toEqual([]);
  });

  test('exposes the load error message', async () => {
    const { fail } = mockApi(seed);
    fail.income = 'db down';
    const { result } = renderHook(() => useData());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBe('db down');
  });

  test('add prepends, update replaces, remove filters', async () => {
    mockApi(seed);
    const { result } = renderHook(() => useData());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(() => result.current.addExpense({ amount: 50, desc: 'rope' }));
    expect(result.current.expenses.map(e => e.desc)).toEqual(['rope', 'seed']);

    await act(() => result.current.updateExpense('e1', { amount: 150 }));
    expect(result.current.expenses.find(e => e._id === 'e1').amount).toBe(150);

    await act(() => result.current.deleteExpense('e1'));
    expect(result.current.expenses.map(e => e.desc)).toEqual(['rope']);

    await act(() => result.current.updateCrop('c1', { stage: 'Harvest' }));
    expect(result.current.crops[0].stage).toBe('Harvest');
  });

  test('reload re-fetches and clears a previous error', async () => {
    const { fail } = mockApi(seed);
    fail.crops = 'nope';
    const { result } = renderHook(() => useData());
    await waitFor(() => expect(result.current.error).toBe('nope'));
    delete fail.crops;
    await act(() => result.current.reload());
    expect(result.current.error).toBeNull();
    expect(result.current.crops).toHaveLength(1);
  });

  test('flags a missing passcode and unlock() stores it and reloads', async () => {
    mockApi(seed, { passcode: 'pass-1' });
    const { result } = renderHook(() => useData());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.needsPasscode).toBe(true);

    await act(() => result.current.unlock('wrong'));
    expect(result.current.needsPasscode).toBe(true);

    await act(() => result.current.unlock('  pass-1 '));
    expect(result.current.needsPasscode).toBe(false);
    expect(result.current.error).toBeNull();
    expect(result.current.crops).toEqual(seed.crops);
    expect(localStorage.getItem('krishiLedger.passcode')).toBe('pass-1');
  });

  test('other errors do not ask for a passcode', async () => {
    const { fail } = mockApi(seed);
    fail.crops = 'db down';
    const { result } = renderHook(() => useData());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.needsPasscode).toBe(false);
  });
});
