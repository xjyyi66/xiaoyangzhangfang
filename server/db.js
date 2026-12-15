const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const file = process.env.DB_FILE || './data/ledger.db';
const dir = path.dirname(file);
if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
}

const db = new Database(file);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
    CREATE TABLE IF NOT EXISTS users (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        openid      TEXT NOT NULL UNIQUE,
        created_at  TEXT NOT NULL,
        last_login  TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS records (
        id           TEXT NOT NULL,
        user_id      INTEGER NOT NULL,
        amount       INTEGER NOT NULL,
        type         TEXT NOT NULL,
        category_id  TEXT NOT NULL,
        date         TEXT NOT NULL,
        note         TEXT DEFAULT '',
        auto         INTEGER DEFAULT 0,
        recurring_id TEXT,
        deleted      INTEGER DEFAULT 0,
        updated_at   TEXT NOT NULL,
        PRIMARY KEY (id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_records_user_date ON records (user_id, date);
    CREATE INDEX IF NOT EXISTS idx_records_user_updated ON records (user_id, updated_at);

    CREATE TABLE IF NOT EXISTS categories (
        id         TEXT NOT NULL,
        user_id    INTEGER NOT NULL,
        name       TEXT NOT NULL,
        icon       TEXT DEFAULT '',
        kind       TEXT NOT NULL,
        sort       INTEGER DEFAULT 0,
        archived   INTEGER DEFAULT 0,
        deleted    INTEGER DEFAULT 0,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_categories_user ON categories (user_id, kind);

    CREATE TABLE IF NOT EXISTS budgets (
        id         TEXT NOT NULL,
        user_id    INTEGER NOT NULL,
        month      TEXT NOT NULL,
        amount     INTEGER NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_budgets_user_month ON budgets (user_id, month);

    CREATE TABLE IF NOT EXISTS recurring (
        id          TEXT NOT NULL,
        user_id     INTEGER NOT NULL,
        amount      INTEGER NOT NULL,
        type        TEXT NOT NULL,
        category_id TEXT NOT NULL,
        note        TEXT DEFAULT '',
        day         INTEGER NOT NULL,
        enabled     INTEGER DEFAULT 1,
        last_run    TEXT,
        updated_at  TEXT NOT NULL,
        PRIMARY KEY (id, user_id)
    );
`);

function nowIso() {
    return new Date().toISOString();
}

const stmts = {
    findByOpenid: db.prepare('SELECT * FROM users WHERE openid = ?'),
    insertUser: db.prepare('INSERT INTO users (openid, created_at, last_login) VALUES (?, ?, ?)'),
    touchUser: db.prepare('UPDATE users SET last_login = ? WHERE id = ?'),
};

function findOrCreateUser(openid) {
    const found = stmts.findByOpenid.get(openid);
    if (found) {
        stmts.touchUser.run(nowIso(), found.id);
        return found;
    }
    const info = stmts.insertUser.run(openid, nowIso(), nowIso());
    return { id: info.lastInsertRowid, openid: openid };
}

module.exports = {
    db: db,
    nowIso: nowIso,
    findOrCreateUser: findOrCreateUser,
};
