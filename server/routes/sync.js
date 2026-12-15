const express = require('express');
const { db, nowIso } = require('../db');

const router = express.Router();

const TABLES = {
    records: ['id', 'amount', 'type', 'category_id', 'date', 'note', 'auto', 'recurring_id', 'deleted'],
    categories: ['id', 'name', 'icon', 'kind', 'sort', 'archived', 'deleted'],
    budgets: ['id', 'month', 'amount'],
    recurring: ['id', 'amount', 'type', 'category_id', 'note', 'day', 'enabled', 'last_run'],
};

/**
 * GET /api/sync/pull?since=2026-11-20T00:00:00.000Z
 * 首次不带 since 则全量；带 since 则只返回该时间之后更新的行
 */
router.get('/pull', function (req, res) {
    const since = String(req.query.since || '');
    const uid = req.user.id;
    const result = {};

    Object.keys(TABLES).forEach(function (table) {
        const sql = since
            ? 'SELECT * FROM ' + table + ' WHERE user_id = ? AND updated_at > ?'
            : 'SELECT * FROM ' + table + ' WHERE user_id = ?';
        result[table] = since ? db.prepare(sql).all(uid, since) : db.prepare(sql).all(uid);
    });

    // 服务端各表实际行数，供客户端判断「是不是从没推成功过」
    result.counts = {
        records: db.prepare('SELECT COUNT(*) AS c FROM records WHERE user_id = ?').get(uid).c,
        categories: db.prepare('SELECT COUNT(*) AS c FROM categories WHERE user_id = ?').get(uid).c,
    };

    // 客户端记录的同步水位，下次原样带回
    result.serverTime = nowIso();
    res.json({ ok: true, data: result });
});

/**
 * POST /api/sync/push
 * body: { records: [], categories: [], budgets: [], recurring: [] }
 * 按 updated_at 做后写覆盖，旧数据不会覆盖新数据
 */
router.post('/push', function (req, res) {
    const uid = req.user.id;
    const payload = req.body || {};
    const summary = {};
    const failures = [];

    const apply = db.transaction(function () {
        Object.keys(TABLES).forEach(function (table) {
            const rows = payload[table];
            if (!Array.isArray(rows) || !rows.length) {
                summary[table] = 0;
                return;
            }

            const cols = TABLES[table];
            const placeholders = ['?', '?'].concat(cols.map(function () { return '?'; })).join(', ');
            const allCols = ['user_id', 'updated_at'].concat(cols);
            const updateSet = cols
                .filter(function (c) { return c !== 'id'; })
                .map(function (c) { return c + ' = excluded.' + c; })
                .join(', ');

            const sql =
                'INSERT INTO ' + table + ' (' + allCols.join(', ') + ') VALUES (' + placeholders + ') ' +
                'ON CONFLICT(id, user_id) DO UPDATE SET ' + updateSet + ', updated_at = excluded.updated_at ' +
                'WHERE excluded.updated_at > ' + table + '.updated_at';

            const stmt = db.prepare(sql);
            let count = 0;
            rows.forEach(function (row) {
                const updatedAt = row.updated_at || nowIso();
                const values = [uid, updatedAt].concat(cols.map(function (c) {
                    const v = row[c];
                    return v === undefined ? null : v;
                }));
                try {
                    stmt.run.apply(stmt, values);
                    count += 1;
                } catch (error) {
                    // 把失败原因回给客户端，方便在小程序控制台直接看到
                    failures.push({ table: table, id: row.id, message: error.message });
                    console.error('[push] row failed', table, row.id, error.message);
                }
            });
            summary[table] = count;
        });
    });

    try {
        apply();
        console.log(
            '[push] user=' + uid +
            ' records=' + (payload.records ? payload.records.length : 0) +
            '/' + (summary.records || 0) +
            ' categories=' + (payload.categories ? payload.categories.length : 0) +
            '/' + (summary.categories || 0) +
            (failures.length ? ' failures=' + failures.length : '')
        );
        res.json({ ok: true, data: { applied: summary, failed: failures, serverTime: nowIso() } });
    } catch (error) {
        console.error('[push] transaction failed', error.message);
        res.status(500).json({ ok: false, error: 'push_failed', message: error.message });
    }
});

module.exports = router;
