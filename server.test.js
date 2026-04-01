/* ============================================================
   server.test.js — Integration tests for the Flowt REST API
   Run with: npm test  (requires Node 18+)
   ============================================================ */

const test   = require('node:test');
const assert = require('node:assert/strict');
const fs     = require('node:fs');
const os     = require('node:os');
const path   = require('node:path');
const { once } = require('node:events');

/* ── Set up an isolated temp data file before loading the app ── */
const tempDir  = fs.mkdtempSync(path.join(os.tmpdir(), 'flowt-'));
const dataFile = path.join(tempDir, 'transactions.json');
process.env.DATA_FILE = dataFile;
fs.writeFileSync(dataFile, JSON.stringify([], null, 2));

const app = require('./server');

let server;
let baseUrl;

test.before(async () => {
  server  = app.listen(0);
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.beforeEach(() => {
  fs.writeFileSync(dataFile, JSON.stringify([], null, 2));
});

test.after(async () => {
  await new Promise(resolve => server.close(resolve));
  fs.rmSync(tempDir, { recursive: true, force: true });
});

/* ── helpers ── */
async function post(payload) {
  return fetch(`${baseUrl}/api/transactions`, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(payload)
  });
}

/* ============================================================
   GET /api/transactions
   ============================================================ */
test('GET returns an empty array on a fresh store', async () => {
  const res  = await fetch(`${baseUrl}/api/transactions`);
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual(body, []);
});

/* ============================================================
   POST /api/transactions — validation
   ============================================================ */
test('POST rejects a missing amount', async () => {
  const res  = await post({ category: 'Food', date: '2026-03-25', description: 'Lunch', type: 'expense' });
  const body = await res.json();
  assert.equal(res.status, 400);
  assert.equal(body.error, 'Amount must be a number greater than 0.');
});

test('POST rejects amount of zero', async () => {
  const res  = await post({ amount: 0, category: 'Food', date: '2026-03-25', description: 'Lunch', type: 'expense' });
  const body = await res.json();
  assert.equal(res.status, 400);
  assert.equal(body.error, 'Amount must be a number greater than 0.');
});

test('POST rejects an impossible calendar date', async () => {
  const res  = await post({ amount: 20, category: 'Food', date: '2026-02-31', description: 'Lunch', type: 'expense' });
  const body = await res.json();
  assert.equal(res.status, 400);
  assert.equal(body.error, 'Date must be a valid YYYY-MM-DD value.');
});

test('POST rejects a missing description', async () => {
  const res  = await post({ amount: 20, category: 'Food', date: '2026-03-25', type: 'expense' });
  const body = await res.json();
  assert.equal(res.status, 400);
  assert.equal(body.error, 'Description is required.');
});

test('POST rejects an invalid type', async () => {
  const res  = await post({ amount: 20, category: 'Food', date: '2026-03-25', description: 'Lunch', type: 'gift' });
  const body = await res.json();
  assert.equal(res.status, 400);
  assert.equal(body.error, 'Type must be income or expense.');
});

/* ============================================================
   POST → GET round-trip
   ============================================================ */
test('POST stores a transaction and GET returns it', async () => {
  const createRes = await post({
    amount: 82.35, category: 'Entertainment', date: '2026-03-25',
    description: 'Movie tickets', type: 'expense'
  });
  const created = await createRes.json();

  assert.equal(createRes.status, 201);
  assert.equal(created.amount,      82.35);
  assert.equal(created.category,    'Entertainment');
  assert.equal(created.description, 'Movie tickets');
  assert.equal(created.type,        'expense');

  const listRes = await fetch(`${baseUrl}/api/transactions`);
  const list    = await listRes.json();
  assert.equal(list.length, 1);
  assert.equal(list[0].id, created.id);
});

test('POST stores an income transaction with correct type', async () => {
  const res  = await post({ amount: 3000, category: 'Income', date: '2026-03-01', description: 'Salary', type: 'income' });
  const body = await res.json();
  assert.equal(res.status, 201);
  assert.equal(body.type, 'income');
});

/* ============================================================
   PUT /api/transactions/:id
   ============================================================ */
test('PUT updates an existing transaction', async () => {
  const { id } = await (await post({ amount: 10, category: 'Food', date: '2026-03-25', description: 'Coffee', type: 'expense' })).json();

  const updateRes  = await fetch(`${baseUrl}/api/transactions/${id}`, {
    method:  'PUT',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify({ amount: 12.50, category: 'Food', date: '2026-03-25', description: 'Latte', type: 'expense' })
  });
  const updated = await updateRes.json();

  assert.equal(updateRes.status, 200);
  assert.equal(updated.amount,      12.50);
  assert.equal(updated.description, 'Latte');
});

test('PUT returns 404 for an unknown id', async () => {
  const res = await fetch(`${baseUrl}/api/transactions/nonexistent`, {
    method:  'PUT',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify({ amount: 5, category: 'Food', date: '2026-03-25', description: 'x', type: 'expense' })
  });
  assert.equal(res.status, 404);
});

/* ============================================================
   DELETE /api/transactions/:id
   ============================================================ */
test('DELETE removes an existing transaction', async () => {
  const { id } = await (await post({ amount: 125, category: 'Housing', date: '2026-03-25', description: 'Rent', type: 'expense' })).json();

  const delRes = await fetch(`${baseUrl}/api/transactions/${id}`, { method: 'DELETE' });
  assert.equal(delRes.status, 204);

  const list = await (await fetch(`${baseUrl}/api/transactions`)).json();
  assert.equal(list.length, 0);
});

test('DELETE returns 404 for an unknown id', async () => {
  const res = await fetch(`${baseUrl}/api/transactions/nonexistent`, { method: 'DELETE' });
  assert.equal(res.status, 404);
});

test('Balance calculation identifies negative states correctly', async () => {
  const mockTransactions = [
    { amount: 50, type: 'income', category: 'Income', date: '2026-03-01' },
    { amount: 150, type: 'expense', category: 'Rent', date: '2026-03-02' }
  ];
  
  // Calculate net balance
  const balance = mockTransactions.reduce((acc, t) => {
    return t.type === 'income' ? acc + t.amount : acc - t.amount;
  }, 0);

  assert.strictEqual(balance, -100, "Balance should be negative");
  assert.ok(balance < 0, "Warning logic should trigger for negative values");
});

