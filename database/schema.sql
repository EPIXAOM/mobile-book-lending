-- ============================================================================
-- ฐานข้อมูลระบบการยืมคืนหนังสือบนอุปกรณ์เคลื่อนที่
-- Mobile Book Borrowing & Returning System (SQLite Schema)
-- มีทั้งหมด 4 ตาราง (เกินขั้นต่ำ 3 ตาราง) พร้อมกำหนด PK และ FK ครบถ้วน
-- ============================================================================

PRAGMA foreign_keys = ON;

-- 1. ตารางผู้ใช้งานระบบ (users): เก็บข้อมูลทั้งสมาชิก (member) และผู้ดูแลระบบ (admin)
CREATE TABLE IF NOT EXISTS users (
    user_id       INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT    NOT NULL UNIQUE,
    password_hash TEXT    NOT NULL,
    full_name     TEXT    NOT NULL,
    email         TEXT    NOT NULL UNIQUE,
    phone         TEXT    NOT NULL,
    role          TEXT    NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'admin')),
    created_at    TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- 2. ตารางหมวดหมู่หนังสือ (categories)
CREATE TABLE IF NOT EXISTS categories (
    category_id   INTEGER PRIMARY KEY AUTOINCREMENT,
    category_name TEXT    NOT NULL UNIQUE,
    description   TEXT    NOT NULL DEFAULT ''
);

-- 3. ตารางข้อมูลหนังสือ (books)
CREATE TABLE IF NOT EXISTS books (
    book_id     INTEGER PRIMARY KEY AUTOINCREMENT,
    isbn        TEXT    NOT NULL UNIQUE,
    title       TEXT    NOT NULL,
    author      TEXT    NOT NULL,
    category_id INTEGER NOT NULL,
    cover_color TEXT    NOT NULL DEFAULT '#2563eb',
    status      TEXT    NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'borrowed')),
    created_at  TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    cover_image TEXT    DEFAULT NULL, -- รูปหน้าปกแบบ data URL (NULL = ใช้ปกสีที่ระบบสร้างให้)
    FOREIGN KEY (category_id) REFERENCES categories(category_id) ON UPDATE CASCADE ON DELETE RESTRICT
);

-- 4. ตารางบันทึกการยืม-คืนหนังสือ (borrow_records)
CREATE TABLE IF NOT EXISTS borrow_records (
    record_id   INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL,
    book_id     INTEGER NOT NULL,
    borrow_date TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    due_date    TEXT    NOT NULL,
    return_date TEXT    DEFAULT NULL,
    status      TEXT    NOT NULL DEFAULT 'borrowed' CHECK (status IN ('borrowed', 'returned')),
    FOREIGN KEY (user_id) REFERENCES users(user_id) ON UPDATE CASCADE ON DELETE RESTRICT,
    FOREIGN KEY (book_id) REFERENCES books(book_id) ON UPDATE CASCADE ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_books_status ON books(status);
CREATE INDEX IF NOT EXISTS idx_books_category ON books(category_id);
CREATE INDEX IF NOT EXISTS idx_borrow_user ON borrow_records(user_id);
CREATE INDEX IF NOT EXISTS idx_borrow_book ON borrow_records(book_id);
CREATE INDEX IF NOT EXISTS idx_borrow_status ON borrow_records(status);
