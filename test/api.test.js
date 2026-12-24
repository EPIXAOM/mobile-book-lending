const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { initDatabase } = require('../src/db');
const { createApp } = require('../src/app');

function startTestServer() {
  const db = initDatabase(':memory:');
  const server = http.createServer(createApp(db));
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        db,
        server,
        baseUrl: `http://127.0.0.1:${addr.port}`,
      });
    });
  });
}

async function request(baseUrl, path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

test('2.1 Database has >= 3 tables and >= 3 seed rows per table', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    const schema = await request(baseUrl, '/api/schema-info');
    assert.equal(schema.status, 200);
    assert.ok(schema.data.counts.users >= 3);
    assert.ok(schema.data.counts.categories >= 3);
    assert.ok(schema.data.counts.books >= 3);
    assert.ok(schema.data.counts.borrow_records >= 3);
  } finally {
    server.close();
    db.close();
  }
});

test('2.2 Member register, login, book listing, borrow, return, and history flow', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    // 2.2.4 Register a new member
    const reg = await request(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        username: 'nattapong',
        password: 'password123',
        full_name: 'ณัฐพงษ์ ทดสอบ',
        email: 'nattapong@example.com',
        phone: '089-999-0000',
      },
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.data.user.role, 'member');
    assert.ok(reg.data.token);

    // 2.2.5 Login with seeded member account
    const login = await request(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'somchai', password: '123456', portal: 'member' },
    });
    assert.equal(login.status, 200);
    const token = login.data.token;

    // 2.2.6 & 2.2.7 Books listing and status
    const booksRes = await request(baseUrl, '/api/books?status=available');
    assert.equal(booksRes.status, 200);
    assert.ok(booksRes.data.books.length >= 1);
    const bookToBorrow = booksRes.data.books[0];
    assert.equal(bookToBorrow.status, 'available');

    // 2.2.8 Borrow book
    const borrowRes = await request(baseUrl, '/api/borrow', {
      method: 'POST',
      token,
      body: { bookId: bookToBorrow.book_id, days: 7 },
    });
    assert.equal(borrowRes.status, 201);
    assert.equal(borrowRes.data.record.status, 'borrowed');

    // Cannot borrow same book twice
    const doubleBorrow = await request(baseUrl, '/api/borrow', {
      method: 'POST',
      token,
      body: { bookId: bookToBorrow.book_id, days: 7 },
    });
    assert.equal(doubleBorrow.status, 409);

    // 2.2.9 Return book
    const returnRes = await request(baseUrl, '/api/return', {
      method: 'POST',
      token,
      body: { recordId: borrowRes.data.record.record_id },
    });
    assert.equal(returnRes.status, 200);
    assert.equal(returnRes.data.record.status, 'returned');

    // 2.2.10 History includes returned record
    const histRes = await request(baseUrl, '/api/my/history?status=returned', { token });
    assert.equal(histRes.status, 200);
    assert.ok(
      histRes.data.records.some((r) => r.record_id === borrowRes.data.record.record_id)
    );
  } finally {
    server.close();
    db.close();
  }
});

test('2.2.11 - 2.2.14 Admin login, members view, add book, and borrowed books list', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    // Member cannot log into admin portal
    const memberPortalBlock = await request(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'somchai', password: '123456', portal: 'admin' },
    });
    assert.equal(memberPortalBlock.status, 403);

    // 2.2.11 Admin login
    const adminLogin = await request(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: 'admin1234', portal: 'admin' },
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.data.token;

    // 2.2.12 View members
    const membersRes = await request(baseUrl, '/api/admin/members', { token: adminToken });
    assert.equal(membersRes.status, 200);
    assert.ok(membersRes.data.members.length >= 3);

    // 2.2.13 Add book
    const addBookRes = await request(baseUrl, '/api/admin/books', {
      method: 'POST',
      token: adminToken,
      body: {
        isbn: '978-616-999-888-1',
        title: 'คู่มือการทดสอบระบบซอฟต์แวร์',
        author: 'ดร.ทดสอบ คุณภาพ',
        category_id: 1,
        cover_color: '#059669',
      },
    });
    assert.equal(addBookRes.status, 201);
    assert.equal(addBookRes.data.book.status, 'available');

    // 2.2.14 View currently borrowed books
    const borrowedRes = await request(baseUrl, '/api/admin/borrowed', { token: adminToken });
    assert.equal(borrowedRes.status, 200);
    assert.ok(borrowedRes.data.borrowed.length >= 2);
    assert.ok(borrowedRes.data.borrowed[0].borrower_name);
  } finally {
    server.close();
    db.close();
  }
});

test('Book cover images: add, replace, remove, and validation', async () => {
  const { db, server, baseUrl } = await startTestServer();
  const cover = 'data:image/png;base64,iVBORw0KGgo=';
  const url = '/api/admin/books/cover';
  const coverOf = async (id) =>
    (await request(baseUrl, '/api/books')).data.books.find((b) => b.book_id === id).cover_image;
  const login = async (username, password, portal) =>
    (
      await request(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: { username, password, portal },
      })
    ).data.token;
  try {
    const token = await login('admin', 'admin1234', 'admin');
    const member = await login('somchai', '123456', 'member');
    const put = (body, t = token) => request(baseUrl, url, { method: 'PUT', token: t, body });

    const added = await request(baseUrl, '/api/admin/books', {
      method: 'POST',
      token,
      body: { isbn: '978-0', title: 'มีปก', author: 'ผู้แต่ง', category_id: 1, cover_image: cover },
    });
    assert.equal(added.status, 201);
    assert.equal(added.data.book.cover_image, cover);

    assert.equal((await put({ bookId: 2, cover_image: cover }, member)).status, 403);
    assert.equal((await put({ bookId: 999, cover_image: cover })).status, 404);
    for (const bad of ['javascript:alert(1)', 'data:image/svg+xml;base64,AAAA', cover + '"><script>']) {
      assert.equal((await put({ bookId: 2, cover_image: bad })).status, 400);
    }
    assert.equal((await put({ bookId: 2, cover_image: cover })).status, 200);
    assert.equal(await coverOf(2), cover);
    const borrowed = await request(baseUrl, '/api/admin/borrowed', { token });
    assert.ok(borrowed.data.borrowed.some((r) => r.cover_image === cover));
    assert.equal((await put({ bookId: 2, cover_image: null })).status, 200);
    assert.equal(await coverOf(2), null);
  } finally {
    server.close();
    db.close();
  }
});

test('Databases created before cover images are upgraded without losing data', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'library-'));
  const file = path.join(dir, 'old.db');
  try {
    const old = initDatabase(file);
    old.exec('ALTER TABLE books DROP COLUMN cover_image;');
    old.close();
    const db = initDatabase(file);
    const books = db.prepare('SELECT cover_image FROM books').all();
    db.close();
    assert.equal(books.length, 6);
    assert.equal(books[0].cover_image, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
