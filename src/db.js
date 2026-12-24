const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DEFAULT_DB_PATH = path.join(__dirname, '..', 'database', 'library.db');
const SCHEMA_PATH = path.join(__dirname, '..', 'database', 'schema.sql');
const SEED_PATH = path.join(__dirname, '..', 'database', 'seed.sql');

/**
 * Formats a Date object as local SQLite datetime string `YYYY-MM-DD HH:MM:SS`.
 * @param {Date} date
 * @returns {string}
 */
function formatSqlDateTime(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

/**
 * Opens the SQLite database, ensures schema is created, and seeds initial records if empty.
 * @param {string} [dbPath]
 * @returns {DatabaseSync}
 */
function initDatabase(dbPath = DEFAULT_DB_PATH) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');

  const schemaSql = fs.readFileSync(SCHEMA_PATH, 'utf8');
  db.exec(schemaSql);

  // Upgrade databases created before cover images were supported.
  const bookColumns = db.prepare('PRAGMA table_info(books)').all();
  if (!bookColumns.some((column) => column.name === 'cover_image')) {
    db.exec('ALTER TABLE books ADD COLUMN cover_image TEXT DEFAULT NULL;');
  }

  const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  if (userCount === 0) {
    const seedSql = fs.readFileSync(SEED_PATH, 'utf8');
    db.exec(seedSql);
  }

  return db;
}

/**
 * Executes a callback inside a SQLite BEGIN IMMEDIATE / COMMIT / ROLLBACK transaction.
 * @template T
 * @param {DatabaseSync} db
 * @param {() => T} fn
 * @returns {T}
 */
function runInTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

module.exports = {
  DEFAULT_DB_PATH,
  initDatabase,
  runInTransaction,
  formatSqlDateTime,
};
