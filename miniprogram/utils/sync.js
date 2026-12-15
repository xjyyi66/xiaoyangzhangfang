/**
 * 同步引擎（本地优先）
 *
 * 读：页面永远读本地，秒开、离线可用。
 * 写：先落本地（store 负责打 updatedAt），再由本文件把增量推到服务器。
 * 拉：按服务器时间水位拉增量，按 updatedAt 后写覆盖合并进本地。
 *
 * 字段映射：本地驼峰 ↔ 服务器下划线。
 */

const api = require('./api.js');
const store = require('./store.js');
const debug = require('./debug.js');

const KEY_CURSOR = 'ledger_sync_cursor_v1';
const MIN_INTERVAL = 8000;

let running = false;
let lastRunAt = 0;

function readCursor() {
    try {
        const value = wx.getStorageSync(KEY_CURSOR);
        if (value && typeof value === 'object') {
            return { pushAt: value.pushAt || '', pullAt: value.pullAt || '' };
        }
    } catch (error) {}
    return { pushAt: '', pullAt: '' };
}

function writeCursor(cursor) {
    try {
        wx.setStorageSync(KEY_CURSOR, cursor);
    } catch (error) {}
}

const TO_SERVER = {
    records: {
        categoryId: 'category_id',
        recurringId: 'recurring_id',
        updatedAt: 'updated_at',
    },
    categories: {
        updatedAt: 'updated_at',
    },
    budgets: {
        updatedAt: 'updated_at',
    },
    recurring: {
        categoryId: 'category_id',
        lastRun: 'last_run',
        updatedAt: 'updated_at',
    },
};

const TO_LOCAL = {
    records: {
        category_id: 'categoryId',
        recurring_id: 'recurringId',
        updated_at: 'updatedAt',
    },
    categories: {
        updated_at: 'updatedAt',
    },
    budgets: {
        updated_at: 'updatedAt',
    },
    recurring: {
        category_id: 'categoryId',
        last_run: 'lastRun',
        updated_at: 'updatedAt',
    },
};

function toServer(table, row) {
    const map = TO_SERVER[table] || {};
    const out = {};
    Object.keys(row).forEach(function (key) {
        const target = map[key] || key;
        out[target] = row[key];
    });
    // SQLite 里用 0/1 表示布尔，避免驱动层类型问题
    if (table === 'records') {
        out.deleted = row.deleted ? 1 : 0;
        out.auto = row.auto ? 1 : 0;
        // 兜底：updated_at 是 NOT NULL，缺了整行会被服务器拒收
        if (!out.updated_at) {
            out.updated_at = new Date(row.createdAt || Date.now()).toISOString();
        }
        if (out.recurring_id === undefined) {
            out.recurring_id = null;
        }
    }
    if (table === 'categories') {
        out.deleted = row.deleted ? 1 : 0;
        out.archived = row.archived ? 1 : 0;
        if (!out.updated_at) {
            out.updated_at = new Date().toISOString();
        }
    }
    if (table === 'budgets') {
        out.deleted = row.deleted ? 1 : 0;
        if (!out.updated_at) {
            out.updated_at = new Date().toISOString();
        }
    }
    if (table === 'recurring') {
        out.deleted = row.deleted ? 1 : 0;
        out.enabled = row.enabled ? 1 : 0;
        if (!out.updated_at) {
            out.updated_at = new Date().toISOString();
        }
    }
    return out;
}

function toLocal(table, row) {
    const map = TO_LOCAL[table] || {};
    const out = {};
    Object.keys(row).forEach(function (key) {
        if (key === 'user_id') {
            return;
        }
        const target = map[key] || key;
        out[target] = row[key];
    });
    if (typeof out.deleted === 'number') {
        out.deleted = out.deleted === 1;
    }
    if (typeof out.archived === 'number') {
        out.archived = out.archived === 1;
    }
    if (typeof out.auto === 'number') {
        out.auto = out.auto === 1;
    }
    if (typeof out.enabled === 'number') {
        out.enabled = out.enabled === 1;
    }
    return out;
}

function push() {
    const cursor = readCursor();
    const payload = store.getDirtyRows(cursor.pushAt);
    const counts =
        payload.records.length +
        payload.categories.length +
        payload.budgets.length +
        payload.recurring.length;
    if (!counts) {
        debug.log('[sync] 无待推送数据，当前 pushAt =', cursor.pushAt || '(空)');
        return Promise.resolve();
    }

    debug.log('[sync] 待推送：记录', payload.records.length, '分类', payload.categories.length, '| pushAt =', cursor.pushAt || '(空)');

    const body = {
        records: payload.records.map(function (row) {
            return toServer('records', row);
        }),
        categories: payload.categories.map(function (row) {
            return toServer('categories', row);
        }),
        budgets: payload.budgets.map(function (row) {
            return toServer('budgets', row);
        }),
        recurring: payload.recurring.map(function (row) {
            return toServer('recurring', row);
        }),
    };

    return api.request('/api/sync/push', { method: 'POST', data: body }).then(function (res) {
        const data = res.data || {};
        const applied = data.applied || {};
        const failed = data.failed || [];
        const sentRecords = body.records.length;
        const sentCategories = body.categories.length;
        const sentBudgets = body.budgets.length;
        const sentRecurring = body.recurring.length;
        const okRecords = applied.records === undefined ? sentRecords : applied.records;
        const okCategories = applied.categories === undefined ? sentCategories : applied.categories;
        const okBudgets = applied.budgets === undefined ? sentBudgets : applied.budgets;
        const okRecurring = applied.recurring === undefined ? sentRecurring : applied.recurring;

        if (failed.length) {
            debug.warn('部分数据推送被服务器拒绝：', failed);
        }

        // 有行没被接受时不推进水位，下次会重推这批数据
        if (
            okRecords < sentRecords ||
            okCategories < sentCategories ||
            okBudgets < sentBudgets ||
            okRecurring < sentRecurring
        ) {
            debug.warn('推送未完全成功，保留水位重试', {
                sentRecords: sentRecords,
                okRecords: okRecords,
                sentCategories: sentCategories,
                okCategories: okCategories,
            });
            return;
        }

        cursor.pushAt = data.serverTime;
        writeCursor(cursor);
    });
}

function pull() {
    const cursor = readCursor();
    const query = cursor.pullAt ? '?since=' + encodeURIComponent(cursor.pullAt) : '';
    return api.request('/api/sync/pull' + query).then(function (res) {
        const data = res.data;
        const incoming = {
            records: (data.records || []).map(function (row) {
                return toLocal('records', row);
            }),
            categories: (data.categories || []).map(function (row) {
                return toLocal('categories', row);
            }),
            budgets: (data.budgets || []).map(function (row) {
                return toLocal('budgets', row);
            }),
            recurring: (data.recurring || []).map(function (row) {
                return toLocal('recurring', row);
            }),
        };
        const changed = store.applyRemote(incoming);
        cursor.pullAt = data.serverTime;

        // 对账：某张表服务器一条都没有、本地却有，说明这些行从没推成功过（水位被污染）
        const local = store.countLocalRows();
        const server = data.counts || {};
        const recordsStuck = (server.records || 0) === 0 && local.records > 0;
        const categoriesStuck = (server.categories || 0) === 0 && local.categories > 0;
        if ((recordsStuck || categoriesStuck) && cursor.pushAt) {
            debug.log(
                '[sync] 水位失效（服务器 records=' + (server.records || 0) +
                ' categories=' + (server.categories || 0) +
                '，本地 records=' + local.records +
                ' categories=' + local.categories + '），已清空水位并准备全量重推'
            );
            cursor.pushAt = '';
            writeCursor(cursor);
            return { changed: changed, recovered: true };
        }

        writeCursor(cursor);
        return { changed: changed };
    });
}

/**
 * 触发一次同步。默认 8 秒内不重复触发，force 可跳过节流。
 * 返回 Promise<{ changed: boolean }>
 */
function syncNow(force) {
    debug.log('[sync] syncNow 触发，force=', !!force);
    if (running) {
        return Promise.resolve({ changed: false });
    }
    const now = Date.now();
    if (!force && now - lastRunAt < MIN_INTERVAL) {
        return Promise.resolve({ changed: false });
    }
    running = true;
    return api
        .ensureLogin()
        .then(push)
        .then(pull)
        .then(function (result) {
            // 检出坏水位时，立刻用清空后的水位再推一次，不需要用户干预
            if (result && result.recovered) {
                debug.log('[sync] 执行自动修复：重新全量推送');
                return push()
                    .then(pull)
                    .then(function (second) {
                        return { changed: !!(second && second.changed) || result.changed, recovered: true };
                    });
            }
            return { changed: !!(result && result.changed) };
        })
        .then(function (final) {
            lastRunAt = Date.now();
            running = false;
            return final;
        })
        .catch(function (error) {
            running = false;
            lastRunAt = Date.now();
            if (error && error.code === 'unauthorized') {
                api.clearToken();
            }
            debug.warn('同步失败（不影响本地使用）：', error && error.code, error && error.status, error && error.body);
            return { changed: false, failed: true };
        });
}

/**
 * 清空同步水位，用于「清空所有记录」后强制全量对齐
 */
function resetCursor() {
    writeCursor({ pushAt: '', pullAt: '' });
}

module.exports = {
    syncNow: syncNow,
    resetCursor: resetCursor,
    readCursor: readCursor,
};
