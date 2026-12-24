/**
 * API จำลองในเบราว์เซอร์ สำหรับ GitHub Pages ซึ่งรัน server.js / SQLite ไม่ได้
 * ตอบกลับรูปแบบเดียวกับ src/app.js แต่เก็บข้อมูลใน localStorage ของเครื่องผู้ใช้
 * เป็นโหมดสาธิตเท่านั้น: ข้อมูลไม่แชร์ข้ามเครื่อง และไม่มีความปลอดภัยแบบฝั่งเซิร์ฟเวอร์
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DemoApi = factory();
})(globalThis, () => {
  const DB_KEY = 'smart_library_demo_db_v1';
  const DAY_MS = 24 * 60 * 60 * 1000;
  const MAX_COVER_LENGTH = 600000;

  function fail(status, message) {
    throw Object.assign(new Error(message), { status });
  }

  // กติกาเดียวกับ normalizeCoverImage ใน src/app.js
  function normalizeCoverImage(value) {
    if (value === undefined || value === null || value === '') return null;
    const isImage =
      typeof value === 'string' &&
      value.length <= MAX_COVER_LENGTH &&
      /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
    if (!isImage) fail(400, 'รูปหน้าปกต้องเป็นไฟล์ JPG, PNG หรือ WebP และมีขนาดไม่เกินกำหนด');
    return value;
  }

  // YYYY-MM-DD HH:MM:SS (เวลาท้องถิ่น) เหมือน formatSqlDateTime ใน src/db.js
  function formatDateTime(date) {
    const pad = (n) => String(n).padStart(2, '0');
    return (
      `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
      `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    );
  }

  const toRows = (keys, rows) =>
    rows.map((row) => Object.fromEntries(keys.map((key, i) => [key, row[i]])));

  // ข้อมูลตั้งต้นตรงกับ database/seed.sql
  function createSeed() {
    return {
      categories: toRows(['category_id', 'category_name', 'description'], [
        [1, 'เทคโนโลยีสารสนเทศ', 'การเขียนโปรแกรม เครือข่าย และระบบฐานข้อมูล'],
        [2, 'การพัฒนาตนเอง', 'ทักษะชีวิต การทำงาน และการบริหารเวลา'],
        [3, 'วิทยาศาสตร์', 'ฟิสิกส์ ชีววิทยา และความรู้ทางวิทยาศาสตร์'],
        [4, 'วรรณกรรม', 'นวนิยาย เรื่องสั้น และวรรณกรรมร่วมสมัย'],
      ]),
      // demo_password มีเฉพาะบัญชีตัวอย่าง ส่วนบัญชีที่สมัครใหม่เก็บเป็น password_hash
      users: toRows(
        ['user_id', 'username', 'demo_password', 'full_name', 'email', 'phone', 'role', 'created_at'],
        [
          [1, 'somchai', '123456', 'สมชาย ใจดี', 'somchai@example.com', '081-234-5678', 'member', '2026-12-01 09:00:00'],
          [2, 'suda', '123456', 'สุดา รักเรียน', 'suda@example.com', '082-345-6789', 'member', '2026-12-02 10:30:00'],
          [3, 'wichai', '123456', 'วิชัย มุ่งมั่น', 'wichai@example.com', '083-456-7890', 'member', '2026-12-03 14:15:00'],
          [4, 'admin', 'admin1234', 'ผู้ดูแลระบบ ห้องสมุด', 'admin@library.local', '02-000-1111', 'admin', '2026-11-30 08:00:00'],
        ]
      ),
      books: toRows(
        ['book_id', 'isbn', 'title', 'author', 'category_id', 'cover_color', 'status', 'created_at'],
        [
          [1, '978-616-111-001-1', 'พื้นฐานการพัฒนาแอปบนอุปกรณ์เคลื่อนที่', 'ดร.ปิยะ เทคโนโลยี', 1, '#2563eb', 'available', '2026-12-01 08:00:00'],
          [2, '978-616-111-002-8', 'การออกแบบฐานข้อมูลเชิงสัมพันธ์และ SQL', 'ผศ.กิตติ ดาต้าเบส', 1, '#0d9488', 'borrowed', '2026-12-01 08:05:00'],
          [3, '978-616-111-003-5', 'Atomic Habits: พลังของนิสัยเล็กๆ', 'James Clear', 2, '#d97706', 'available', '2026-12-01 08:10:00'],
          [4, '978-616-111-004-2', 'จักรวาลในเปลือกนัท (The Universe in a Nutshell)', 'Stephen Hawking', 3, '#4f46e5', 'available', '2026-12-01 08:15:00'],
          [5, '978-616-111-005-9', 'เจ้าชายน้อย (The Little Prince)', 'Antoine de Saint-Exupéry', 4, '#e11d48', 'borrowed', '2026-12-01 08:20:00'],
          [6, '978-616-111-006-6', 'สถาปัตยกรรมเว็บสมัยใหม่และ REST API', 'ศ.นพดล ซอฟต์แวร์', 1, '#0284c7', 'available', '2026-12-01 08:25:00'],
        ]
      ).map((book) => ({ ...book, cover_image: null })),
      borrow_records: toRows(
        ['record_id', 'user_id', 'book_id', 'borrow_date', 'due_date', 'return_date', 'status'],
        [
          [1, 1, 1, '2026-12-02 10:00:00', '2026-12-09 23:59:59', '2026-12-07 15:20:00', 'returned'],
          [2, 3, 3, '2026-12-04 13:45:00', '2026-12-11 23:59:59', '2026-12-10 11:10:00', 'returned'],
          [3, 1, 2, '2026-12-14 09:30:00', '2026-12-21 23:59:59', null, 'borrowed'],
          [4, 2, 5, '2026-12-08 14:00:00', '2026-12-15 23:59:59', null, 'borrowed'],
        ]
      ),
    };
  }

  async function hashPassword(password, salt) {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
      'deriveBits',
    ]);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(salt), iterations: 100000 },
      key,
      256
    );
    return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  async function checkPassword(user, password) {
    if (user.password_hash) {
      return (await hashPassword(password, user.password_salt)) === user.password_hash;
    }
    return user.demo_password === password;
  }

  function publicUser(user) {
    const { password_hash, password_salt, demo_password, ...rest } = user;
    return rest;
  }

  const nextId = (rows, key) => rows.reduce((max, row) => Math.max(max, row[key]), 0) + 1;
  const includesText = (value, q) => value.toLowerCase().includes(q.toLowerCase());

  function createDemoApi(storage) {
    function load() {
      try {
        const db = JSON.parse(storage.getItem(DB_KEY));
        if (db && ['users', 'categories', 'books', 'borrow_records'].every((t) => Array.isArray(db[t]))) {
          return db;
        }
      } catch {
        // ข้อมูลเสียหาย: เริ่มใหม่จากข้อมูลตัวอย่าง
      }
      return createSeed();
    }

    function save(db) {
      try {
        storage.setItem(DB_KEY, JSON.stringify(db));
      } catch {
        fail(507, 'บันทึกไม่สำเร็จ พื้นที่เก็บข้อมูลของเบราว์เซอร์เต็มหรือถูกปิดกั้น');
      }
    }

    async function handle(url, { method = 'GET', token, body = {} }) {
      const { pathname, searchParams } = new URL(url, 'http://demo.local');
      const route = `${method.toUpperCase()} ${pathname}`;
      const q = (searchParams.get('q') || '').trim();
      const db = load();

      const findBook = (id) => db.books.find((b) => b.book_id === id);
      const findUser = (id) => db.users.find((u) => u.user_id === id);
      const categoryName = (id) => db.categories.find((c) => c.category_id === id).category_name;
      const requireUser = (message) =>
        findUser(Number(/^demo\.(\d+)$/.exec(token || '')?.[1])) || fail(401, message);
      const session = (user) => ({ user: publicUser(user), token: `demo.${user.user_id}` });
      const withBook = (record) => {
        const { isbn, title, author, cover_color, cover_image, category_id } = findBook(record.book_id);
        return {
          ...record,
          isbn,
          title,
          author,
          cover_color,
          cover_image,
          category_name: categoryName(category_id),
          is_overdue: Number(
            record.status === 'borrowed' && record.due_date < formatDateTime(new Date())
          ),
        };
      };

      if (pathname.startsWith('/api/admin/')) {
        const user = requireUser('กรุณาเข้าสู่ระบบผู้ดูแลระบบ');
        if (user.role !== 'admin') fail(403, 'เฉพาะผู้ดูแลระบบเท่านั้นที่เข้าถึงข้อมูลส่วนนี้ได้');
      }

      switch (route) {
        case 'GET /api/health': {
          const available = db.books.filter((b) => b.status === 'available').length;
          return {
            ok: true,
            stats: {
              total_books: db.books.length,
              available_books: available,
              borrowed_books: db.books.length - available,
              total_members: db.users.filter((u) => u.role === 'member').length,
              total_categories: db.categories.length,
              total_records: db.borrow_records.length,
            },
          };
        }

        case 'GET /api/schema-info':
          return {
            counts: Object.fromEntries(
              ['users', 'categories', 'books', 'borrow_records'].map((t) => [t, db[t].length])
            ),
          };

        case 'GET /api/categories':
          return {
            categories: db.categories.map((c) => ({
              ...c,
              book_count: db.books.filter((b) => b.category_id === c.category_id).length,
            })),
          };

        case 'GET /api/books': {
          const categoryId = searchParams.get('categoryId');
          const status = searchParams.get('status');
          const books = db.books
            .filter((b) => !q || [b.title, b.author, b.isbn].some((v) => includesText(v, q)))
            .filter((b) => !categoryId || categoryId === 'all' || b.category_id === Number(categoryId))
            .filter((b) => !['available', 'borrowed'].includes(status) || b.status === status)
            .map((b) => ({
              ...b,
              category_name: categoryName(b.category_id),
              active_due_date:
                db.borrow_records.find((r) => r.book_id === b.book_id && r.status === 'borrowed')
                  ?.due_date ?? null,
            }))
            .sort((a, b) => b.book_id - a.book_id);
          return { books };
        }

        case 'POST /api/auth/register': {
          const username = String(body.username || '').trim();
          const password = String(body.password || '');
          const full_name = String(body.full_name || '').trim();
          const email = String(body.email || '').trim().toLowerCase();
          const phone = String(body.phone || '').trim();

          if (!username || !password || !full_name || !email || !phone) {
            fail(400, 'กรุณากรอกข้อมูลให้ครบทุกช่อง');
          }
          if (username.length < 3) fail(400, 'ชื่อผู้ใช้ต้องมีความยาวอย่างน้อย 3 ตัวอักษร');
          if (password.length < 6) fail(400, 'รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร');
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'รูปแบบอีเมลไม่ถูกต้อง');

          const password_salt = crypto.randomUUID();
          const password_hash = await hashPassword(password, password_salt);
          // โหลดใหม่หลัง await เพื่อไม่ให้ทับข้อมูลที่แท็บอื่นเพิ่งบันทึก
          const fresh = load();
          if (fresh.users.some((u) => u.username === username || u.email === email)) {
            fail(409, 'ชื่อผู้ใช้หรืออีเมลนี้ถูกใช้งานแล้ว');
          }
          const user = {
            user_id: nextId(fresh.users, 'user_id'),
            username,
            password_salt,
            password_hash,
            full_name,
            email,
            phone,
            role: 'member',
            created_at: formatDateTime(new Date()),
          };
          fresh.users.push(user);
          save(fresh);
          return session(user);
        }

        case 'POST /api/auth/login': {
          const username = String(body.username || '').trim();
          const password = String(body.password || '');
          const portal = String(body.portal || 'member');
          if (!username || !password) fail(400, 'กรุณากรอกชื่อผู้ใช้และรหัสผ่าน');

          const user = db.users.find(
            (u) => u.username === username || u.email === username.toLowerCase()
          );
          if (!user || !(await checkPassword(user, password))) {
            fail(401, 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
          }
          if (portal === 'admin' && user.role !== 'admin') {
            fail(403, 'บัญชีนี้ไม่มีสิทธิ์ผู้ดูแลระบบ (Admin)');
          }
          if (portal === 'member' && user.role === 'admin') {
            fail(403, 'กรุณาเข้าสู่ระบบผ่านหน้าเข้าสู่ระบบผู้ดูแลระบบ (Admin)');
          }
          return session(user);
        }

        case 'GET /api/auth/me':
          return { user: publicUser(requireUser('กรุณาเข้าสู่ระบบก่อนใช้งาน')) };

        case 'POST /api/borrow': {
          const user = requireUser('กรุณาเข้าสู่ระบบสมาชิกก่อนทำการยืมหนังสือ');
          const bookId = Number(body.bookId);
          const days = Math.min(30, Math.max(1, Number(body.days) || 7));
          if (!Number.isInteger(bookId) || bookId <= 0) fail(400, 'รหัสหนังสือไม่ถูกต้อง');

          const book = findBook(bookId) || fail(404, 'ไม่พบหนังสือในระบบ');
          if (book.status !== 'available') {
            fail(409, 'หนังสือเล่มนี้ถูกยืมไปแล้ว ไม่สามารถยืมซ้ำได้');
          }
          const now = new Date();
          const due = new Date(now.getTime() + days * DAY_MS);
          due.setHours(23, 59, 59, 0);
          const record = {
            record_id: nextId(db.borrow_records, 'record_id'),
            user_id: user.user_id,
            book_id: bookId,
            borrow_date: formatDateTime(now),
            due_date: formatDateTime(due),
            return_date: null,
            status: 'borrowed',
          };
          book.status = 'borrowed';
          db.borrow_records.push(record);
          save(db);
          return { message: 'บันทึกการยืมหนังสือสำเร็จ', record: withBook(record) };
        }

        case 'POST /api/return': {
          const user = requireUser('กรุณาเข้าสู่ระบบก่อนทำการคืนหนังสือ');
          const recordId = Number(body.recordId) || null;
          const bookId = Number(body.bookId) || null;
          if (!recordId && !bookId) fail(400, 'กรุณาระบุรายการยืมหรือรหัสหนังสือที่ต้องการคืน');

          const record =
            db.borrow_records.find(
              (r) =>
                r.status === 'borrowed' &&
                (recordId ? r.record_id === recordId : r.book_id === bookId)
            ) || fail(404, 'ไม่พบรายการหนังสือที่กำลังยืมอยู่');
          if (record.user_id !== user.user_id && user.role !== 'admin') {
            fail(403, 'คุณไม่มีสิทธิ์คืนหนังสือรายการของสมาชิกท่านอื่น');
          }
          record.status = 'returned';
          record.return_date = formatDateTime(new Date());
          findBook(record.book_id).status = 'available';
          save(db);
          return { message: 'บันทึกการคืนหนังสือสำเร็จ', record: withBook(record) };
        }

        case 'GET /api/my/borrowed': {
          const user = requireUser('กรุณาเข้าสู่ระบบก่อนดูรายการหนังสือที่ยืม');
          const records = db.borrow_records
            .filter((r) => r.user_id === user.user_id && r.status === 'borrowed')
            .sort((a, b) => b.borrow_date.localeCompare(a.borrow_date))
            .map(withBook);
          return { records };
        }

        case 'GET /api/my/history': {
          const user = requireUser('กรุณาเข้าสู่ระบบก่อนดูประวัติการยืมคืน');
          const status = searchParams.get('status');
          const records = db.borrow_records
            .filter((r) => r.user_id === user.user_id)
            .filter((r) => !['borrowed', 'returned'].includes(status) || r.status === status)
            .sort((a, b) => b.record_id - a.record_id)
            .map(withBook);
          return { records };
        }

        case 'GET /api/admin/members': {
          const members = db.users
            .filter((u) => u.role === 'member')
            .filter((u) => !q || [u.full_name, u.username, u.email].some((v) => includesText(v, q)))
            .map((u) => {
              const records = db.borrow_records.filter((r) => r.user_id === u.user_id);
              return {
                ...publicUser(u),
                active_borrows: records.filter((r) => r.status === 'borrowed').length,
                total_borrows: records.length,
              };
            });
          return { members };
        }

        case 'POST /api/admin/books': {
          const isbn = String(body.isbn || '').trim();
          const title = String(body.title || '').trim();
          const author = String(body.author || '').trim();
          const category_id = Number(body.category_id);
          const color = String(body.cover_color || '').trim();
          if (!isbn || !title || !author || !Number.isInteger(category_id) || category_id <= 0) {
            fail(400, 'กรุณากรอกรหัส ISBN ชื่อหนังสือ ผู้แต่ง และหมวดหมู่ให้ครบถ้วน');
          }
          if (!db.categories.some((c) => c.category_id === category_id)) {
            fail(400, 'ไม่พบหมวดหมู่หนังสือที่เลือก');
          }
          if (db.books.some((b) => b.isbn === isbn)) fail(409, 'รหัส ISBN นี้มีอยู่ในระบบแล้ว');

          const book = {
            book_id: nextId(db.books, 'book_id'),
            isbn,
            title,
            author,
            category_id,
            cover_color: /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#2563eb',
            status: 'available',
            created_at: formatDateTime(new Date()),
            cover_image: normalizeCoverImage(body.cover_image),
          };
          db.books.push(book);
          save(db);
          return {
            message: 'เพิ่มรายการหนังสือใหม่สำเร็จ',
            book: { ...book, category_name: categoryName(category_id) },
          };
        }

        case 'PUT /api/admin/books/cover': {
          const cover_image = normalizeCoverImage(body.cover_image);
          const book = findBook(Number(body.bookId)) || fail(404, 'ไม่พบหนังสือในระบบ');
          book.cover_image = cover_image;
          save(db);
          return { message: cover_image ? 'บันทึกรูปหน้าปกแล้ว' : 'ลบรูปหน้าปกแล้ว' };
        }

        case 'GET /api/admin/borrowed':
        case 'GET /api/admin/history': {
          const records = db.borrow_records.map((r) => {
            const { username, full_name, phone } = findUser(r.user_id);
            return { ...withBook(r), username, borrower_name: full_name, borrower_phone: phone };
          });
          if (pathname.endsWith('/history')) {
            return { records: records.sort((a, b) => b.record_id - a.record_id) };
          }
          return {
            borrowed: records
              .filter((r) => r.status === 'borrowed')
              .sort((a, b) => a.due_date.localeCompare(b.due_date)),
          };
        }

        default:
          return fail(404, 'ไม่พบ API Endpoint ที่ร้องขอ');
      }
    }

    return { handle };
  }

  return { createDemoApi, createSeed };
});
