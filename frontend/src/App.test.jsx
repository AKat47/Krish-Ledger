import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import { mockApi } from './test/mockApi';

const seed = {
  crops: [
    { _id: 'c1', name: 'Paddy', season: 'தை (Thai)', stage: 'Growing' },
    { _id: 'c2', name: 'Banana', season: 'ஆடி (Aadi)', stage: 'Sowing' },
  ],
  expenses: [
    { _id: 'e1', category: 'Labour', amount: 1000, date: '2026-03-05', desc: 'weeding', cropId: 'c1' },
    { _id: 'e2', category: 'Travel', amount: 500, date: '2026-02-10', desc: 'bus to market', cropId: null },
    // populated cropId object, as the API can return
    { _id: 'e3', category: 'Seeds & Inputs', amount: 2000, date: '2026-03-10', desc: 'banana suckers', cropId: { _id: 'c2', name: 'Banana' } },
  ],
  income: [
    { _id: 'i1', source: 'Crop Sale', amount: 5000, date: '2026-03-12', qty: '12 bags', cropId: 'c1' },
  ],
  inputs: [
    { _id: 'n1', name: 'Panchakavya', type: 'Panchakavya', quantity: '10 litres', date: '2026-03-03', costMade: 200, marketValue: 800, cropId: 'c1' },
  ],
};

// Value rendered right after a KPI/Stat label.
const valueOf = (label, scope = screen) => scope.getByText(label).nextElementSibling.textContent;
const tab = name => screen.getByRole('button', { name: new RegExp(`^\\S*\\s*${name}$`) });

let api;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 2, 20, 12)); // 20 Mar 2026
  api = mockApi(seed);
});
afterEach(() => vi.useRealTimers());

async function renderApp() {
  const user = userEvent.setup();
  render(<App />);
  await screen.findByText('Total Spent');
  return user;
}

describe('Dashboard', () => {
  test('shows overall ledger totals and net balance', async () => {
    await renderApp();
    expect(valueOf('Total Spent')).toBe('₹3,500');
    expect(valueOf('Total Income')).toBe('₹5,000');
    expect(valueOf('Input Savings')).toBe('₹600'); // 800 market - 200 cost
    expect(valueOf('Net Balance')).toBe('₹2,100'); // 5000 - 3500 + 600
    expect(screen.getByText('₹3,500 spent')).toBeInTheDocument();
  });

  test('this-month panel only counts the current month', async () => {
    await renderApp();
    expect(screen.getByText('March 2026')).toBeInTheDocument();
    expect(valueOf('Spent')).toBe('₹3,000');
    expect(valueOf('Earned')).toBe('₹5,000');
    expect(valueOf('Saved')).toBe('₹600');
    expect(screen.getByText('Panchakavya × 1')).toBeInTheDocument();
  });

  test('breaks totals down by crop, matching plain and populated cropIds', async () => {
    await renderApp();
    const byCrop = screen.getByText('By Crop').parentElement;
    const paddy = within(byCrop).getByText('Paddy').parentElement.parentElement;
    expect(within(paddy).getByText('₹4,600')).toBeInTheDocument(); // 5000 - 1000 + 600
    const banana = within(byCrop).getByText('Banana').parentElement.parentElement;
    expect(within(banana).getByText('₹-2,000')).toBeInTheDocument();
  });

  test('expense breakdown is sorted by category total', async () => {
    await renderApp();
    const box = screen.getByText('Expense Breakdown').parentElement;
    const cats = [...box.querySelectorAll('span')].filter((_, i) => i % 2 === 0).map(s => s.textContent);
    expect(cats).toEqual(['Seeds & Inputs', 'Labour', 'Travel']);
  });

  test('shows an error with retry when loading fails', async () => {
    api.fail.expenses = 'db down';
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText('Failed to load')).toBeInTheDocument();
    expect(screen.getByText('db down')).toBeInTheDocument();
    delete api.fail.expenses;
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Total Spent')).toBeInTheDocument();
  });
});

describe('Expenses tab', () => {
  test('lists entries newest first and filters by month', async () => {
    const user = await renderApp();
    await user.click(tab('Expenses'));
    expect(valueOf('Total')).toBe('₹3,500');
    expect(valueOf('Showing')).toBe('3/3');
    const descs = ['banana suckers', 'weeding', 'bus to market'];
    const positions = descs.map(d => screen.getByText(d));
    positions.reduce((a, b) => { expect(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); return b; });

    const [monthSel] = screen.getAllByRole('combobox');
    await user.selectOptions(monthSel, '2026-02');
    expect(valueOf('Total')).toBe('₹500');
    expect(screen.queryByText('weeding')).not.toBeInTheDocument();
    expect(screen.getByText('bus to market')).toBeInTheDocument();
  });

  test('filters by category', async () => {
    const user = await renderApp();
    await user.click(tab('Expenses'));
    const [, catSel] = screen.getAllByRole('combobox');
    await user.selectOptions(catSel, 'Labour');
    expect(screen.getByText('weeding')).toBeInTheDocument();
    expect(screen.queryByText('bus to market')).not.toBeInTheDocument();
    expect(valueOf('Showing')).toBe('1/1');
  });

  test('paginates 20 at a time', async () => {
    api.db.expenses = Array.from({ length: 25 }, (_, i) => ({
      _id: `p${i}`, category: 'Other', amount: 1, date: '2026-03-01', desc: `item ${i}`,
    }));
    const user = await renderApp();
    await user.click(tab('Expenses'));
    expect(valueOf('Showing')).toBe('20/25');
    await user.click(screen.getByRole('button', { name: /Load more · 5 remaining/ }));
    expect(valueOf('Showing')).toBe('25/25');
    expect(screen.getByText('All 25 entries shown')).toBeInTheDocument();
  });

  test('adds an expense, ignoring incomplete submissions', async () => {
    const user = await renderApp();
    await user.click(tab('Expenses'));
    await user.click(screen.getByRole('button', { name: '+ Add Expense' }));
    const save = screen.getByRole('button', { name: 'Save Expense' });

    await user.click(save); // no amount / description
    expect(api.fetch.mock.calls.some(([, o]) => o.method === 'POST')).toBe(false);

    await user.type(screen.getByPlaceholderText('0'), '250');
    await user.type(screen.getByPlaceholderText('What was this for?'), 'diesel');
    await user.click(save);

    expect(await screen.findByText('Expense added')).toBeInTheDocument();
    const post = api.fetch.mock.calls.find(([, o]) => o.method === 'POST');
    expect(post[0]).toBe('/api/expenses');
    expect(JSON.parse(post[1].body)).toMatchObject({
      amount: 250, desc: 'diesel', category: 'Farm Setup', cropId: null, date: '2026-03-20',
    });
    expect(screen.getByText('diesel')).toBeInTheDocument();
    expect(screen.getByText('₹3,750 spent')).toBeInTheDocument();
  });

  test('edits and deletes an entry via the edit sheet', async () => {
    const user = await renderApp();
    await user.click(tab('Expenses'));
    await user.click(screen.getByText('weeding'));
    expect(screen.getByText('Edit Expense')).toBeInTheDocument();

    const amount = screen.getByDisplayValue('1000');
    await user.clear(amount);
    await user.type(amount, '1200');
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));
    expect(await screen.findByText('Updated')).toBeInTheDocument();
    const put = api.fetch.mock.calls.find(([, o]) => o.method === 'PUT');
    expect(put[0]).toBe('/api/expenses/e1');
    expect(JSON.parse(put[1].body)).toMatchObject({ amount: 1200, cropId: 'c1' });

    await user.click(screen.getByText('weeding'));
    await user.click(screen.getByRole('button', { name: 'Delete Entry' }));
    await user.click(screen.getByRole('button', { name: 'Yes, delete' }));
    expect(await screen.findByText('Removed')).toBeInTheDocument();
    expect(api.fetch.mock.calls.some(([u, o]) => o.method === 'DELETE' && u === '/api/expenses/e1')).toBe(true);
    await waitFor(() => expect(screen.queryByText('weeding')).not.toBeInTheDocument());
  });

  test('shows the server error as a toast when saving fails', async () => {
    const user = await renderApp();
    await user.click(tab('Expenses'));
    api.fail.expenses = 'amount must be positive';
    await user.click(screen.getByRole('button', { name: '+ Add Expense' }));
    await user.type(screen.getByPlaceholderText('0'), '5');
    await user.type(screen.getByPlaceholderText('What was this for?'), 'x');
    await user.click(screen.getByRole('button', { name: 'Save Expense' }));
    expect(await screen.findByText('amount must be positive')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save Expense' })).toBeInTheDocument(); // sheet stays open
  });
});

describe('Income, Inputs and Crops tabs', () => {
  test('income list shows source, crop and quantity', async () => {
    const user = await renderApp();
    await user.click(tab('Income'));
    expect(valueOf('Total')).toBe('₹5,000');
    expect(screen.getAllByText('Crop Sale').length).toBeGreaterThan(0);
    expect(screen.getByText('12 bags')).toBeInTheDocument();
    expect(screen.getByText('Paddy')).toBeInTheDocument();
  });

  test('inputs tab totals cost and savings', async () => {
    const user = await renderApp();
    await user.click(tab('Inputs'));
    expect(valueOf('Total Cost')).toBe('₹200');
    expect(valueOf('Total Savings')).toBe('₹600');
    expect(valueOf('Batches')).toBe('1');
    expect(screen.getByText('saved ₹600')).toBeInTheDocument();
  });

  test('logging an input sends numeric costs', async () => {
    const user = await renderApp();
    await user.click(tab('Inputs'));
    await user.click(screen.getByRole('button', { name: '+ Log Input' }));
    expect(screen.getByText(/Market rate for Panchakavya ≈ ₹80\/unit/)).toBeInTheDocument();
    await user.type(screen.getByPlaceholderText('e.g. 10 litres'), '5 litres');
    await user.type(screen.getByPlaceholderText('0'), '50');
    await user.click(screen.getByRole('button', { name: 'Log Input' }));
    expect(await screen.findByText('Input logged')).toBeInTheDocument();
    const post = api.fetch.mock.calls.find(([, o]) => o.method === 'POST');
    expect(JSON.parse(post[1].body)).toMatchObject({ quantity: '5 litres', costMade: 50, marketValue: 0, type: 'Panchakavya' });
  });

  test('crops tab shows per-crop totals and updates stage', async () => {
    const user = await renderApp();
    await user.click(tab('Crops'));
    const paddyCard = screen.getByText('Paddy').closest('div').parentElement.parentElement;
    expect(within(paddyCard).getByText('Spent: ₹1,000')).toBeInTheDocument();
    expect(within(paddyCard).getByText('Income: ₹5,000')).toBeInTheDocument();
    await user.click(within(paddyCard).getByRole('button', { name: 'Harvest' }));
    expect(await screen.findByText('Stage → Harvest')).toBeInTheDocument();
    const put = api.fetch.mock.calls.find(([, o]) => o.method === 'PUT');
    expect(put[0]).toBe('/api/crops/c1');
    expect(JSON.parse(put[1].body)).toEqual({ stage: 'Harvest' });
  });

  test('adding a crop requires a name', async () => {
    const user = await renderApp();
    await user.click(tab('Crops'));
    await user.click(screen.getByRole('button', { name: '+ Add Crop' }));
    await user.click(screen.getByRole('button', { name: 'Add Crop' }));
    expect(api.fetch.mock.calls.some(([, o]) => o.method === 'POST')).toBe(false);
    await user.type(screen.getByPlaceholderText('e.g. Paddy'), 'Groundnut');
    await user.click(screen.getByRole('button', { name: 'Add Crop' }));
    expect(await screen.findByText('Crop added')).toBeInTheDocument();
    expect(screen.getByText('Groundnut')).toBeInTheDocument();
  });
});

describe('Passcode', () => {
  test('asks for the passcode, rejects a wrong one, unlocks with the right one', async () => {
    api = mockApi(seed, { passcode: 'family-secret' });
    const user = userEvent.setup();
    render(<App />);
    const box = await screen.findByLabelText('Passcode');
    expect(screen.queryByRole('button', { name: '+ Add Expense' })).not.toBeInTheDocument();

    await user.type(box, 'guess');
    await user.click(screen.getByRole('button', { name: 'Unlock' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('did not work');

    const again = screen.getByLabelText('Passcode');
    await user.clear(again);
    await user.type(again, 'family-secret');
    await user.click(screen.getByRole('button', { name: 'Unlock' }));
    expect(await screen.findByText('Total Spent')).toBeInTheDocument();
    expect(valueOf('Total Spent')).toBe('₹3,500');
  });

  test('a remembered passcode skips the prompt', async () => {
    localStorage.setItem('krishiLedger.passcode', 'family-secret');
    api = mockApi(seed, { passcode: 'family-secret' });
    await renderApp();
    expect(screen.queryByLabelText('Passcode')).not.toBeInTheDocument();
  });
});
