const fs = require('node:fs');
const path = require('node:path');
const { hashPassword, verifyPassword, signToken, verifyToken } = require('./auth');
const { runInTransaction, formatSqlDateTime } = require('./db');

const STATIC_DIR = path.join(__dirname, '..');
const STATIC_FILES = new Set([
  '/index.html',
  '/app.js',
  '/demo-api.js',
  '/styles.css',
  '/manifest.json',
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    req.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > 1024 * 1024) {
        reject(Object.assign(new Error('ขนาดข้อมูลเกินกำหนด'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('รูปแบบข้อมูล JSON ไม่ถูกต้อง'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

const MAX_COVER_LENGTH = 600000;

/**
 * Accepts a JPEG/PNG/WebP data URL, or an empty value meaning "no image".
 * @param {unknown} value
 * @returns {string | null}
 */
function normalizeCoverImage(value) {
  if (value === undefined || value === null || value === '') return null;
  const isImage =
    typeof value === 'string' &&
    value.length <= MAX_COVER_LENGTH &&
    /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
  if (!isImage) {
    throw Object.assign(new Error('รูปหน้าปกต้องเป็นไฟล์ JPG, PNG หรือ WebP และมีขนาดไม่เกินกำหนด'), {
      statusCode: 400,
    });
  }
  return value;
}

function sanitizeUser(row) {
  if (!row) return null;
  return {
    user_id: row.user_id,
    username: row.username,
    full_name: row.full_name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    created_at: row.created_at,
  };
}

function getAuthUser(req, db) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const payload = verifyToken(token);
  if (!payload) return null;
  const user = db
    .prepare(
      'SELECT user_id, username, full_name, email, phone, role, created_at FROM users WHERE user_id = ?'
    )
    .get(payload.uid);
  return user || null;
}

function serveStaticFile(res, urlPath) {
  const safePath = urlPath === '/' ? '/index.html' : urlPath;
  let targetPath;

  if (STATIC_FILES.has(safePath)) {
    targetPath = path.join(STATIC_DIR, path.basename(safePath));
  } else if (!safePath.includes('..')) {
    targetPath = path.join(STATIC_DIR, 'index.html');
  } else {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  const ext = path.extname(targetPath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const content = fs.readFileSync(targetPath);
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': content.length,
  });
  res.end(content);
}

/**
 * Creates the HTTP request listener wired to the provided SQLite DatabaseSync instance.
 * @param {import('node:sqlite').DatabaseSync} db
 */
function createApp(db) {
  return async (req, res) => {
    const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = parsedUrl.pathname;
    const method = (req.method || 'GET').toUpperCase();

    try {
      if (!pathname.startsWith('/api/')) {
        if (method !== 'GET' && method !== 'HEAD') {
          return sendJson(res, 405, { error: 'Method not allowed' });
        }
        return serveStaticFile(res, pathname);
      }

      // ----------------------------------------------------------------------
      // Public Statistics & Health
      // ----------------------------------------------------------------------
      if (pathname === '/api/health' && method === 'GET') {
        const stats = db
          .prepare(
            `SELECT
              (SELECT COUNT(*) FROM books) AS total_books,
              (SELECT COUNT(*) FROM books WHERE status = 'available') AS available_books,
              (SELECT COUNT(*) FROM books WHERE status = 'borrowed') AS borrowed_books,
              (SELECT COUNT(*) FROM users WHERE role = 'member') AS total_members,
              (SELECT COUNT(*) FROM categories) AS total_categories,
              (SELECT COUNT(*) FROM borrow_records) AS total_records`
          )
          .get();
        return sendJson(res, 200, { ok: true, stats });
      }

      if (pathname === '/api/schema-info' && method === 'GET') {
        const tables = ['users', 'categories', 'books', 'borrow_records'];
        const counts = {};
        for (const t of tables) {
          counts[t] = db.prepare(`SELECT COUNT(*) AS count FROM ${t}`).get().count;
        }
        return sendJson(res, 200, { counts });
      }

      if (pathname === '/api/categories' && method === 'GET') {
        const categories = db
          .prepare(
            `SELECT c.category_id, c.category_name, c.description, COUNT(b.book_id) AS book_count
             FROM categories c
             LEFT JOIN books b ON b.category_id = c.category_id
             GROUP BY c.category_id
             ORDER BY c.category_id ASC`
          )
          .all();
        return sendJson(res, 200, { categories });
      }

      // ----------------------------------------------------------------------
      // Books Listing & Search (2.2.6, 2.2.7)
      // ----------------------------------------------------------------------
      if (pathname === '/api/books' && method === 'GET') {
        const q = (parsedUrl.searchParams.get('q') || '').trim();
        const categoryId = parsedUrl.searchParams.get('categoryId');
        const status = parsedUrl.searchParams.get('status');

        const conditions = [];
        const params = [];

        if (q) {
          conditions.push('(b.title LIKE ? OR b.author LIKE ? OR b.isbn LIKE ?)');
          const pattern = `%${q}%`;
          params.push(pattern, pattern, pattern);
        }
        if (categoryId && categoryId !== 'all') {
          conditions.push('b.category_id = ?');
          params.push(Number(categoryId));
        }
        if (status && (status === 'available' || status === 'borrowed')) {
          conditions.push('b.status = ?');
          params.push(status);
        }

        const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
        const books = db
          .prepare(
            `SELECT
               b.book_id,
               b.isbn,
               b.title,
               b.author,
               b.category_id,
               c.category_name,
               b.cover_color,
               b.cover_image,
               b.status,
               b.created_at,
               br.due_date AS active_due_date
             FROM books b
             INNER JOIN categories c ON c.category_id = b.category_id
             LEFT JOIN borrow_records br
               ON br.book_id = b.book_id AND br.status = 'borrowed'
             ${whereClause}
             ORDER BY b.book_id DESC`
          )
          .all(...params);

        return sendJson(res, 200, { books });
      }

      // ----------------------------------------------------------------------
      // Authentication: Register (2.2.4) & Login (2.2.5, 2.2.11)
      // ----------------------------------------------------------------------
      if (pathname === '/api/auth/register' && method === 'POST') {
        const body = await readJsonBody(req);
        const username = String(body.username || '').trim();
        const password = String(body.password || '');
        const fullName = String(body.full_name || '').trim();
        const email = String(body.email || '').trim().toLowerCase();
        const phone = String(body.phone || '').trim();

        if (!username || !password || !fullName || !email || !phone) {
          return sendJson(res, 400, { error: 'กรุณากรอกข้อมูลให้ครบทุกช่อง' });
        }
        if (username.length < 3) {
          return sendJson(res, 400, { error: 'ชื่อผู้ใช้ต้องมีความยาวอย่างน้อย 3 ตัวอักษร' });
        }
        if (password.length < 6) {
          return sendJson(res, 400, { error: 'รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร' });
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          return sendJson(res, 400, { error: 'รูปแบบอีเมลไม่ถูกต้อง' });
        }

        const existing = db
          .prepare('SELECT user_id FROM users WHERE username = ? OR email = ?')
          .get(username, email);
        if (existing) {
          return sendJson(res, 409, { error: 'ชื่อผู้ใช้หรืออีเมลนี้ถูกใช้งานแล้ว' });
        }

        const passwordHash = hashPassword(password);
        const insertResult = db
          .prepare(
            `INSERT INTO users (username, password_hash, full_name, email, phone, role)
             VALUES (?, ?, ?, ?, ?, 'member')`
          )
          .run(username, passwordHash, fullName, email, phone);

        const createdUser = db
          .prepare(
            'SELECT user_id, username, full_name, email, phone, role, created_at FROM users WHERE user_id = ?'
          )
          .get(Number(insertResult.lastInsertRowid));

        const token = signToken(createdUser);
        return sendJson(res, 201, { user: createdUser, token });
      }

      if (pathname === '/api/auth/login' && method === 'POST') {
        const body = await readJsonBody(req);
        const username = String(body.username || '').trim();
        const password = String(body.password || '');
        const portal = String(body.portal || 'member');

        if (!username || !password) {
          return sendJson(res, 400, { error: 'กรุณากรอกชื่อผู้ใช้และรหัสผ่าน' });
        }

        const userRow = db
          .prepare('SELECT * FROM users WHERE username = ? OR email = ?')
          .get(username, username.toLowerCase());

        if (!userRow || !verifyPassword(password, userRow.password_hash)) {
          return sendJson(res, 401, { error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' });
        }

        if (portal === 'admin' && userRow.role !== 'admin') {
          return sendJson(res, 403, { error: 'บัญชีนี้ไม่มีสิทธิ์ผู้ดูแลระบบ (Admin)' });
        }
        if (portal === 'member' && userRow.role === 'admin') {
          return sendJson(res, 403, {
            error: 'กรุณาเข้าสู่ระบบผ่านหน้าเข้าสู่ระบบผู้ดูแลระบบ (Admin)',
          });
        }

        const user = sanitizeUser(userRow);
        const token = signToken(user);
        return sendJson(res, 200, { user, token });
      }

      if (pathname === '/api/auth/me' && method === 'GET') {
        const user = getAuthUser(req, db);
        if (!user) {
          return sendJson(res, 401, { error: 'กรุณาเข้าสู่ระบบก่อนใช้งาน' });
        }
        return sendJson(res, 200, { user });
      }

      // ----------------------------------------------------------------------
      // Member Actions: Borrow (2.2.8), Return (2.2.9), History (2.2.10)
      // ----------------------------------------------------------------------
      if (pathname === '/api/borrow' && method === 'POST') {
        const user = getAuthUser(req, db);
        if (!user) {
          return sendJson(res, 401, { error: 'กรุณาเข้าสู่ระบบสมาชิกก่อนทำการยืมหนังสือ' });
        }

        const body = await readJsonBody(req);
        const bookId = Number(body.bookId);
        const days = Math.min(30, Math.max(1, Number(body.days) || 7));

        if (!Number.isInteger(bookId) || bookId <= 0) {
          return sendJson(res, 400, { error: 'รหัสหนังสือไม่ถูกต้อง' });
        }

        const result = runInTransaction(db, () => {
          const book = db.prepare('SELECT * FROM books WHERE book_id = ?').get(bookId);
          if (!book) {
            throw Object.assign(new Error('ไม่พบหนังสือในระบบ'), { statusCode: 404 });
          }
          if (book.status !== 'available') {
            throw Object.assign(new Error('หนังสือเล่มนี้ถูกยืมไปแล้ว ไม่สามารถยืมซ้ำได้'), {
              statusCode: 409,
            });
          }

          const now = new Date();
          const due = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
          due.setHours(23, 59, 59, 0);

          const borrowDateStr = formatSqlDateTime(now);
          const dueDateStr = formatSqlDateTime(due);

          const upd = db
            .prepare("UPDATE books SET status = 'borrowed' WHERE book_id = ? AND status = 'available'")
            .run(bookId);
          if (upd.changes !== 1) {
            throw Object.assign(new Error('ไม่สามารถอัปเดตสถานะหนังสือได้'), { statusCode: 409 });
          }

          const ins = db
            .prepare(
              `INSERT INTO borrow_records (user_id, book_id, borrow_date, due_date, status)
               VALUES (?, ?, ?, ?, 'borrowed')`
            )
            .run(user.user_id, bookId, borrowDateStr, dueDateStr);

          return db
            .prepare(
              `SELECT br.*, b.title, b.author, b.isbn
               FROM borrow_records br
               INNER JOIN books b ON b.book_id = br.book_id
               WHERE br.record_id = ?`
            )
            .get(Number(ins.lastInsertRowid));
        });

        return sendJson(res, 201, {
          message: 'บันทึกการยืมหนังสือสำเร็จ',
          record: result,
        });
      }

      if (pathname === '/api/return' && method === 'POST') {
        const user = getAuthUser(req, db);
        if (!user) {
          return sendJson(res, 401, { error: 'กรุณาเข้าสู่ระบบก่อนทำการคืนหนังสือ' });
        }

        const body = await readJsonBody(req);
        const recordId = body.recordId ? Number(body.recordId) : null;
        const bookId = body.bookId ? Number(body.bookId) : null;

        if (!recordId && !bookId) {
          return sendJson(res, 400, { error: 'กรุณาระบุรายการยืมหรือรหัสหนังสือที่ต้องการคืน' });
        }

        const result = runInTransaction(db, () => {
          const activeRecord = recordId
            ? db
                .prepare("SELECT * FROM borrow_records WHERE record_id = ? AND status = 'borrowed'")
                .get(recordId)
            : db
                .prepare(
                  "SELECT * FROM borrow_records WHERE book_id = ? AND status = 'borrowed' ORDER BY record_id DESC LIMIT 1"
                )
                .get(bookId);

          if (!activeRecord) {
            throw Object.assign(new Error('ไม่พบรายการหนังสือที่กำลังยืมอยู่'), { statusCode: 404 });
          }

          if (activeRecord.user_id !== user.user_id && user.role !== 'admin') {
            throw Object.assign(new Error('คุณไม่มีสิทธิ์คืนหนังสือรายการของสมาชิกท่านอื่น'), {
              statusCode: 403,
            });
          }

          const returnDateStr = formatSqlDateTime(new Date());
          db.prepare(
            "UPDATE borrow_records SET status = 'returned', return_date = ? WHERE record_id = ?"
          ).run(returnDateStr, activeRecord.record_id);

          db.prepare("UPDATE books SET status = 'available' WHERE book_id = ?").run(
            activeRecord.book_id
          );

          return db
            .prepare(
              `SELECT br.*, b.title, b.author, b.isbn
               FROM borrow_records br
               INNER JOIN books b ON b.book_id = br.book_id
               WHERE br.record_id = ?`
            )
            .get(activeRecord.record_id);
        });

        return sendJson(res, 200, {
          message: 'บันทึกการคืนหนังสือสำเร็จ',
          record: result,
        });
      }

      if (pathname === '/api/my/borrowed' && method === 'GET') {
        const user = getAuthUser(req, db);
        if (!user) {
          return sendJson(res, 401, { error: 'กรุณาเข้าสู่ระบบก่อนดูรายการหนังสือที่ยืม' });
        }

        const records = db
          .prepare(
            `SELECT
               br.record_id,
               br.book_id,
               br.borrow_date,
               br.due_date,
               br.status,
               b.isbn,
               b.title,
               b.author,
               b.cover_color,
               b.cover_image,
               c.category_name,
               (br.due_date < datetime('now', 'localtime')) AS is_overdue
             FROM borrow_records br
             INNER JOIN books b ON b.book_id = br.book_id
             INNER JOIN categories c ON c.category_id = b.category_id
             WHERE br.user_id = ? AND br.status = 'borrowed'
             ORDER BY br.borrow_date DESC`
          )
          .all(user.user_id);

        return sendJson(res, 200, { records });
      }

      if (pathname === '/api/my/history' && method === 'GET') {
        const user = getAuthUser(req, db);
        if (!user) {
          return sendJson(res, 401, { error: 'กรุณาเข้าสู่ระบบก่อนดูประวัติการยืมคืน' });
        }

        const statusFilter = parsedUrl.searchParams.get('status') || 'all';
        const hasFilter = statusFilter === 'borrowed' || statusFilter === 'returned';
        const sql = `SELECT
             br.record_id,
             br.book_id,
             br.borrow_date,
             br.due_date,
             br.return_date,
             br.status,
             b.isbn,
             b.title,
             b.author,
             b.cover_color,
             b.cover_image,
             c.category_name
           FROM borrow_records br
           INNER JOIN books b ON b.book_id = br.book_id
           INNER JOIN categories c ON c.category_id = b.category_id
           WHERE br.user_id = ? ${hasFilter ? 'AND br.status = ?' : ''}
           ORDER BY br.record_id DESC`;

        const records = hasFilter
          ? db.prepare(sql).all(user.user_id, statusFilter)
          : db.prepare(sql).all(user.user_id);

        return sendJson(res, 200, { records });
      }

      // ----------------------------------------------------------------------
      // Admin Endpoints (2.2.12, 2.2.13, 2.2.14)
      // ----------------------------------------------------------------------
      if (pathname.startsWith('/api/admin/')) {
        const user = getAuthUser(req, db);
        if (!user) {
          return sendJson(res, 401, { error: 'กรุณาเข้าสู่ระบบผู้ดูแลระบบ' });
        }
        if (user.role !== 'admin') {
          return sendJson(res, 403, { error: 'เฉพาะผู้ดูแลระบบเท่านั้นที่เข้าถึงข้อมูลส่วนนี้ได้' });
        }

        if (pathname === '/api/admin/members' && method === 'GET') {
          const q = (parsedUrl.searchParams.get('q') || '').trim();
          const pattern = `%${q}%`;
          const members = db
            .prepare(
              `SELECT
                 u.user_id,
                 u.username,
                 u.full_name,
                 u.email,
                 u.phone,
                 u.role,
                 u.created_at,
                 COUNT(CASE WHEN br.status = 'borrowed' THEN 1 END) AS active_borrows,
                 COUNT(br.record_id) AS total_borrows
               FROM users u
               LEFT JOIN borrow_records br ON br.user_id = u.user_id
               WHERE u.role = 'member'
                 AND (? = '' OR u.full_name LIKE ? OR u.username LIKE ? OR u.email LIKE ?)
               GROUP BY u.user_id
               ORDER BY u.user_id ASC`
            )
            .all(q, pattern, pattern, pattern);
          return sendJson(res, 200, { members });
        }

        if (pathname === '/api/admin/books' && method === 'POST') {
          const body = await readJsonBody(req);
          const isbn = String(body.isbn || '').trim();
          const title = String(body.title || '').trim();
          const author = String(body.author || '').trim();
          const categoryId = Number(body.category_id);
          const coverColor = String(body.cover_color || '#2563eb').trim();
          const coverImage = normalizeCoverImage(body.cover_image);

          if (!isbn || !title || !author || !Number.isInteger(categoryId) || categoryId <= 0) {
            return sendJson(res, 400, { error: 'กรุณากรอกรหัส ISBN ชื่อหนังสือ ผู้แต่ง และหมวดหมู่ให้ครบถ้วน' });
          }

          const category = db
            .prepare('SELECT category_id FROM categories WHERE category_id = ?')
            .get(categoryId);
          if (!category) {
            return sendJson(res, 400, { error: 'ไม่พบหมวดหมู่หนังสือที่เลือก' });
          }

          const dupIsbn = db.prepare('SELECT book_id FROM books WHERE isbn = ?').get(isbn);
          if (dupIsbn) {
            return sendJson(res, 409, { error: 'รหัส ISBN นี้มีอยู่ในระบบแล้ว' });
          }

          const safeColor = /^#[0-9a-fA-F]{6}$/.test(coverColor) ? coverColor : '#2563eb';
          const ins = db
            .prepare(
              `INSERT INTO books (isbn, title, author, category_id, cover_color, cover_image, status)
               VALUES (?, ?, ?, ?, ?, ?, 'available')`
            )
            .run(isbn, title, author, categoryId, safeColor, coverImage);

          const book = db
            .prepare(
              `SELECT b.*, c.category_name
               FROM books b
               INNER JOIN categories c ON c.category_id = b.category_id
               WHERE b.book_id = ?`
            )
            .get(Number(ins.lastInsertRowid));

          return sendJson(res, 201, {
            message: 'เพิ่มรายการหนังสือใหม่สำเร็จ',
            book,
          });
        }

        if (pathname === '/api/admin/books/cover' && method === 'PUT') {
          const body = await readJsonBody(req);
          const coverImage = normalizeCoverImage(body.cover_image);
          const upd = db
            .prepare('UPDATE books SET cover_image = ? WHERE book_id = ?')
            .run(coverImage, Number(body.bookId) || 0);
          if (upd.changes !== 1) {
            return sendJson(res, 404, { error: 'ไม่พบหนังสือในระบบ' });
          }
          return sendJson(res, 200, {
            message: coverImage ? 'บันทึกรูปหน้าปกแล้ว' : 'ลบรูปหน้าปกแล้ว',
          });
        }

        if (pathname === '/api/admin/borrowed' && method === 'GET') {
          const borrowed = db
            .prepare(
              `SELECT
                 br.record_id,
                 br.borrow_date,
                 br.due_date,
                 br.status,
                 b.book_id,
                 b.isbn,
                 b.title,
                 b.author,
                 b.cover_color,
                 b.cover_image,
                 c.category_name,
                 u.user_id,
                 u.username,
                 u.full_name AS borrower_name,
                 u.phone AS borrower_phone,
                 (br.due_date < datetime('now', 'localtime')) AS is_overdue
               FROM borrow_records br
               INNER JOIN books b ON b.book_id = br.book_id
               INNER JOIN categories c ON c.category_id = b.category_id
               INNER JOIN users u ON u.user_id = br.user_id
               WHERE br.status = 'borrowed'
               ORDER BY br.due_date ASC`
            )
            .all();
          return sendJson(res, 200, { borrowed });
        }

        if (pathname === '/api/admin/history' && method === 'GET') {
          const records = db
            .prepare(
              `SELECT
                 br.record_id,
                 br.borrow_date,
                 br.due_date,
                 br.return_date,
                 br.status,
                 b.book_id,
                 b.title,
                 b.isbn,
                 u.full_name AS borrower_name,
                 u.username
               FROM borrow_records br
               INNER JOIN books b ON b.book_id = br.book_id
               INNER JOIN users u ON u.user_id = br.user_id
               ORDER BY br.record_id DESC`
            )
            .all();
          return sendJson(res, 200, { records });
        }
      }

      return sendJson(res, 404, { error: 'ไม่พบ API Endpoint ที่ร้องขอ' });
    } catch (err) {
      const status = err.statusCode || 500;
      return sendJson(res, status, { error: err.message || 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์' });
    }
  };
}

module.exports = { createApp };
