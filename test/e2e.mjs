// End-to-end checks against the running stack (make up background=yes).
// Uses only Node built-ins. Mutates data: run it on a fresh database.
import assert from 'node:assert/strict';
import { test } from 'node:test';

const BASE = process.env.BASE_URL ?? 'http://localhost:3000';

async function gql(query, variables = {}) {
  const res = await fetch(`${BASE}/graphql`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  return res.json();
}

const BALANCE = `query($name: String!) { user(name: $name) { accounts { id currency balance available } } }`;
const DEPOSIT = `mutation($id: Int!, $a: Float!) { deposit(accountId: $id, amount: $a) { id amount status } }`;
const WITHDRAW = `mutation($id: Int!, $a: Float!) { withdraw(accountId: $id, amount: $a) { id amount } }`;
const TRANSFER = `mutation($f: Int!, $t: Int!, $a: Float!) { transfer(fromAccountId: $f, toAccountId: $t, amount: $a) { id amount } }`;

async function account(name, id) {
  const r = await gql(BALANCE, { name });
  return r.data.user.accounts.find((a) => Number(a.id) === id);
}

test('requests are spread over both replicas', async () => {
  const seen = new Set();
  for (let i = 0; i < 20; i++) {
    const r = await fetch(`${BASE}/health`).then((x) => x.json());
    seen.add(r.replica);
  }
  assert.equal(seen.size, 2, `expected 2 replicas, saw ${[...seen].join(', ')}`);
});

test('first insert after the seed gets a fresh id', async () => {
  const r = await gql(DEPOSIT, { id: 302, a: 100 });
  assert.equal(r.errors, undefined, JSON.stringify(r.errors));
  assert.ok(Number(r.data.deposit.id) > 70);
  assert.equal(r.data.deposit.amount, 100);
});

test('concurrent withdrawals never overdraw (2 replicas)', async () => {
  // Charlie GBP (302) now holds exactly 100. 30 parallel withdrawals of 10.
  const results = await Promise.all(Array.from({ length: 30 }, () => gql(WITHDRAW, { id: 302, a: 10 })));
  const ok = results.filter((r) => !r.errors).length;
  const refused = results.filter((r) => r.errors?.[0]?.extensions?.code === 'INSUFFICIENT_FUNDS').length;
  assert.equal(ok, 10);
  assert.equal(refused, 20);
  const acc = await account('Charlie', 302);
  assert.equal(acc.balance, 0);
});

test('opposite concurrent transfers do not deadlock and keep the total', async () => {
  const before = (await account('Bob', 201)).balance + (await account('Charlie', 301)).balance;
  const jobs = [];
  for (let i = 0; i < 15; i++) {
    jobs.push(gql(TRANSFER, { f: 201, t: 301, a: 1.11 }));
    jobs.push(gql(TRANSFER, { f: 301, t: 201, a: 2.22 }));
  }
  const results = await Promise.all(jobs);
  const errors = results.filter((r) => r.errors);
  assert.equal(errors.length, 0, JSON.stringify(errors[0]?.errors));
  const after = (await account('Bob', 201)).balance + (await account('Charlie', 301)).balance;
  assert.equal(Math.round(after * 100), Math.round(before * 100));
});

test('cents are exact', async () => {
  const before = (await account('Charlie', 302)).balance;
  for (let i = 0; i < 3; i++) await gql(DEPOSIT, { id: 302, a: 0.1 });
  const after = (await account('Charlie', 302)).balance;
  assert.equal(after, Math.round((before + 0.3) * 100) / 100);
});

test('invalid requests are rejected with a code', async () => {
  const code = (r) => r.errors?.[0]?.extensions?.code;
  assert.equal(code(await gql(DEPOSIT, { id: 302, a: 0.001 })), 'INVALID_AMOUNT');
  assert.equal(code(await gql(DEPOSIT, { id: 302, a: -5 })), 'INVALID_AMOUNT');
  assert.equal(code(await gql(DEPOSIT, { id: 999999, a: 5 })), 'ACCOUNT_NOT_FOUND');
  assert.equal(code(await gql(TRANSFER, { f: 101, t: 101, a: 1 })), 'SAME_ACCOUNT');
  assert.equal(code(await gql(TRANSFER, { f: 101, t: 103, a: 1 })), 'CURRENCY_MISMATCH');
  // Available, not balance: Alice USD 101 has an open hold of 300.
  const acc = await account('Alice', 101);
  assert.equal(code(await gql(WITHDRAW, { id: 101, a: acc.available + 0.01 })), 'INSUFFICIENT_FUNDS');
});

test('user lookup is exact and case-sensitive', async () => {
  const r = await gql(`{ a: user(name: "alice") { name } b: user(name: "Nobody") { name } }`);
  assert.equal(r.data.a.name, 'alice');
  assert.equal(r.data.b, null);
});
