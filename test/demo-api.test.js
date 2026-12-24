const test = require('node:test');
const assert = require('node:assert/strict');
const { initDatabase } = require('../src/db');
const { createDemoApi, createSeed } = require('../demo-api');

function setup() {
  const data = new Map();
  const api = createDemoApi({
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
  });
  const post = (url, body, token) => api.handle(url, { method: 'POST', body, token });
  const get = (url, token) => api.handle(url, { token });
  return { api, data, post, get };
}

test('demo seed matches database/seed.sql', () => {
  const db = initDatabase(':memory:');
  const seed = createSeed();
  try {
    for (const table of ['categories', 'books', 'borrow_records', 'users']) {
      const rows = db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all().map((r) => ({ ...r }));
      rows.forEach((r) => delete r.password_hash);
      const demo = seed[table].map(({ demo_password, ...r }) => r);
      assert.deepEqual(demo, rows, table);
    }
  } finally {
    db.close();
  }
});

test('demo member flow: register, login, borrow, return, history', async () => {
  const { data, post, get } = setup();
  const form = {
    username: 'nattapong',
    password: 'password123',
    full_name: 'ณัฐพงษ์ ทดสอบ',
    email: 'nattapong@example.com',
    phone: '089-999-0000',
  };
  const reg = await post('/api/auth/register', form);
  assert.equal(reg.user.password_hash, undefined);
  assert.ok(![...data.values()].join().includes(form.password));
  await assert.rejects(post('/api/auth/register', form), { status: 409 });
  await assert.rejects(post('/api/auth/login', { ...form, password: 'wrong' }), { status: 401 });

  const { token } = await post('/api/auth/login', form);
  const { books } = await get('/api/books?status=available');
  const bookId = books[0].book_id;
  await assert.rejects(post('/api/borrow', { bookId }), { status: 401 });
  const { record } = await post('/api/borrow', { bookId, days: 7 }, token);
  await assert.rejects(post('/api/borrow', { bookId }, token), { status: 409 });
  assert.equal((await get('/api/my/borrowed', token)).records.length, 1);
  await assert.rejects(post('/api/return', { recordId: 3 }, token), { status: 403 });
  await post('/api/return', { recordId: record.record_id }, token);
  const { records } = await get('/api/my/history?status=returned', token);
  assert.equal(records[0].record_id, record.record_id);
});

test('demo admin flow: portal check, members, add book, borrowed list', async () => {
  const { api, post, get } = setup();
  const member = { username: 'somchai', password: '123456' };
  await assert.rejects(post('/api/auth/login', { ...member, portal: 'admin' }), { status: 403 });
  const memberToken = (await post('/api/auth/login', member)).token;
  await assert.rejects(get('/api/admin/members', memberToken), { status: 403 });

  const { token } = await post('/api/auth/login', {
    username: 'admin',
    password: 'admin1234',
    portal: 'admin',
  });
  assert.equal((await get('/api/admin/members?q=SUDA', token)).members.length, 1);
  const book = { isbn: '978-1', title: 'ทดสอบ', author: 'ผู้แต่ง', category_id: 1 };
  assert.equal((await post('/api/admin/books', book, token)).book.status, 'available');
  await assert.rejects(post('/api/admin/books', book, token), { status: 409 });
  const cover_image = 'data:image/png;base64,iVBORw0KGgo=';
  const put = (body, t) =>
    api.handle('/api/admin/books/cover', { method: 'PUT', body, token: t });
  await assert.rejects(put({ bookId: 2, cover_image }, memberToken), { status: 403 });
  await assert.rejects(put({ bookId: 2, cover_image: 'data:image/svg+xml;base64,AAAA' }, token), {
    status: 400,
  });
  await assert.rejects(put({ bookId: 999, cover_image }, token), { status: 404 });
  await put({ bookId: 2, cover_image }, token);
  assert.equal((await get('/api/books')).books.find((b) => b.book_id === 2).cover_image, cover_image);

  const { borrowed } = await get('/api/admin/borrowed', token);
  assert.deepEqual(borrowed.map((r) => r.borrower_name), ['สุดา รักเรียน', 'สมชาย ใจดี']);
});
