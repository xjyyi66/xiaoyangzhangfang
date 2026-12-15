const util = require('./util.js');

/**
 * 数据层（方案 A：本地存储）
 *
 * 页面只通过本文件读写数据，不直接碰 wx.getStorageSync / wx.setStorageSync。
 * 之后要切到方案 B（云开发 / 托管后端），只需要把下面这些函数
 * 改成返回 Promise 的异步实现，并在页面里补上 await / then；
 * 表结构、字段名、金额单位（整数分）保持一致，页面逻辑不用重写。
 */
const KEY = {
    records: 'ledger_records_v1',
    categories: 'ledger_categories_v1',
    budget: 'ledger_budget_v1',
    recurring: 'ledger_recurring_v1',
    lastCategory: 'ledger_last_category_v1',
};

const EXPENSE_SEED = [
    { id: 'e_food', name: '餐饮', icon: '🍜' },
    { id: 'e_veg', name: '蔬菜', icon: '🥬' },
    { id: 'e_fruit', name: '水果', icon: '🍎' },
    { id: 'e_trans', name: '交通', icon: '🚌' },
    { id: 'e_shop', name: '购物', icon: '🛍' },
    { id: 'e_daily', name: '日用', icon: '🧴' },
    { id: 'e_fun', name: '娱乐', icon: '🎬' },
    { id: 'e_home', name: '居住', icon: '🏠' },
    { id: 'e_med', name: '医疗', icon: '💊' },
    { id: 'e_social', name: '人情', icon: '🎁' },
    { id: 'e_study', name: '学习', icon: '📚' },
    { id: 'e_other', name: '其他', icon: '📦' },
];

const INCOME_SEED = [
    { id: 'i_salary', name: '工资', icon: '💼' },
    { id: 'i_bonus', name: '奖金', icon: '🎯' },
    { id: 'i_red', name: '红包', icon: '🧧' },
    { id: 'i_invest', name: '理财', icon: '📈' },
    { id: 'i_refund', name: '报销', icon: '🧾' },
    { id: 'i_other', name: '其他', icon: '✨' },
];

function readRaw(key, fallback) {
    try {
        const value = wx.getStorageSync(key);
        if (value === '' || value === null || value === undefined) {
            return fallback;
        }
        return value;
    } catch (error) {
        return fallback;
    }
}

function writeRaw(key, value) {
    try {
        wx.setStorageSync(key, value);
    } catch (error) {
        wx.showToast({ title: '本地空间不足', icon: 'none' });
    }
}

function buildDefaultCategories() {
    const list = [];
    EXPENSE_SEED.forEach(function (item, index) {
        list.push({
            id: item.id,
            name: item.name,
            icon: item.icon,
            kind: 'expense',
            sort: index,
            archived: false,
            deleted: false,
            updatedAt: stampIso(),
        });
    });
    INCOME_SEED.forEach(function (item, index) {
        list.push({
            id: item.id,
            name: item.name,
            icon: item.icon,
            kind: 'income',
            sort: index,
            archived: false,
            deleted: false,
            updatedAt: stampIso(),
        });
    });
    return list;
}

function stampIso() {
    return new Date().toISOString();
}

function uid(prefix) {
    return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function ensureDefaultCategories() {
    const list = readRaw(KEY.categories, []);
    if (!list.length) {
        writeRaw(KEY.categories, buildDefaultCategories());
        return;
    }

    const existing = {};
    list.forEach(function (item) {
        existing[item.id] = true;
    });

    let changed = false;
    buildDefaultCategories().forEach(function (seed) {
        if (existing[seed.id]) {
            return;
        }
        list.forEach(function (row) {
            if (row.kind === seed.kind && row.sort >= seed.sort) {
                row.sort += 1;
            }
        });
        list.push({
            id: seed.id,
            name: seed.name,
            icon: seed.icon,
            kind: seed.kind,
            sort: seed.sort,
            archived: false,
        });
        existing[seed.id] = true;
        changed = true;
    });

    if (changed) {
        writeRaw(KEY.categories, list);
    }
}

/**
 * 老数据补字段：同步需要 updatedAt 与 deleted，
 * 改造前写入的记录没有这两个字段，不补的话推送会被服务器拒掉。
 */
function migrateSyncFields() {
    const records = readRaw(KEY.records, []);
    let changed = false;
    records.forEach(function (item) {
        if (!item.updatedAt) {
            const base = item.createdAt || Date.now();
            item.updatedAt = new Date(base).toISOString();
            changed = true;
        }
        if (item.deleted === undefined) {
            item.deleted = false;
            changed = true;
        }
    });
    if (changed) {
        writeRaw(KEY.records, records);
    }

    const categories = readRaw(KEY.categories, []);
    let catChanged = false;
    categories.forEach(function (item) {
        if (!item.updatedAt) {
            item.updatedAt = stampIso();
            catChanged = true;
        }
        if (item.deleted === undefined) {
            item.deleted = false;
            catChanged = true;
        }
    });
    if (catChanged) {
        writeRaw(KEY.categories, categories);
    }

    return changed || catChanged;
}

function init() {
    ensureDefaultCategories();
    const migrated = migrateSyncFields();
    const records = readRaw(KEY.records, null);
    if (!records) {
        writeRaw(KEY.records, []);
    }
    const budget = readRaw(KEY.budget, null);
    if (!budget) {
        writeRaw(KEY.budget, []);
    }
    const recurring = readRaw(KEY.recurring, null);
    if (!recurring) {
        writeRaw(KEY.recurring, []);
    }
    return migrated;
}

function getAllCategories() {
    return readRaw(KEY.categories, []);
}

function getCategories(kind) {
    const list = getAllCategories().filter(function (item) {
        if (item.archived || item.deleted) {
            return false;
        }
        return kind ? item.kind === kind : true;
    });
    return list.sort(function (a, b) {
        return a.sort - b.sort;
    });
}

function getCategory(id) {
    const list = getAllCategories();
    for (let i = 0; i < list.length; i += 1) {
        if (list[i].id === id) {
            return list[i];
        }
    }
    return null;
}

function saveCategories(list) {
    writeRaw(KEY.categories, list);
}

function addCategory(name, kind) {
    const trimmed = String(name || '').trim();
    if (!trimmed) {
        return { ok: false, message: '请输入分类名称' };
    }
    const list = getAllCategories();
    const duplicated = list.some(function (item) {
        return !item.archived && item.kind === kind && item.name === trimmed;
    });
    if (duplicated) {
        return { ok: false, message: '这个分类已存在' };
    }
    const sameKind = list.filter(function (item) {
        return item.kind === kind;
    });
    list.push({
        id: uid('c'),
        name: trimmed,
        icon: '🏷',
        kind: kind,
        sort: sameKind.length,
        archived: false,
        deleted: false,
        updatedAt: stampIso(),
    });
    saveCategories(list);
    return { ok: true };
}

function renameCategory(id, name) {
    const trimmed = String(name || '').trim();
    if (!trimmed) {
        return { ok: false, message: '请输入分类名称' };
    }
    const list = getAllCategories();
    for (let i = 0; i < list.length; i += 1) {
        if (list[i].id === id) {
            list[i].name = trimmed;
            list[i].updatedAt = stampIso();
            saveCategories(list);
            return { ok: true };
        }
    }
    return { ok: false, message: '分类不存在' };
}

function archiveCategory(id) {
    const list = getAllCategories();
    const target = list.filter(function (item) {
        return item.id === id;
    })[0];
    if (!target) {
        return { ok: false, message: '分类不存在' };
    }
    const alive = list.filter(function (item) {
        return !item.archived && item.kind === target.kind;
    });
    if (alive.length <= 1) {
        return { ok: false, message: '至少保留一个分类' };
    }
    for (let i = 0; i < list.length; i += 1) {
        if (list[i].id === id) {
            list[i].archived = true;
            list[i].updatedAt = stampIso();
        }
    }
    saveCategories(list);
    return { ok: true };
}

function getLastCategory(kind) {
    const map = readRaw(KEY.lastCategory, {});
    return map[kind] || '';
}

function setLastCategory(kind, id) {
    const map = readRaw(KEY.lastCategory, {});
    map[kind] = id;
    writeRaw(KEY.lastCategory, map);
}

function sortRecords(list) {
    return list.sort(function (a, b) {
        if (a.date === b.date) {
            return (b.createdAt || 0) - (a.createdAt || 0);
        }
        return a.date < b.date ? 1 : -1;
    });
}

function getRecords() {
    return sortRecords(readRaw(KEY.records, []).filter(function (item) {
        return !item.deleted;
    }));
}

function getRecord(id) {
    const list = readRaw(KEY.records, []);
    for (let i = 0; i < list.length; i += 1) {
        if (list[i].id === id && !list[i].deleted) {
            return list[i];
        }
    }
    return null;
}

function getRecordsByMonth(month) {
    return getRecords().filter(function (item) {
        return util.monthOf(item.date) === month;
    });
}

function addRecord(payload) {
    const list = readRaw(KEY.records, []);
    const record = {
        id: uid('r'),
        amount: Math.round(Number(payload.amount) || 0),
        type: payload.type === 'income' ? 'income' : 'expense',
        categoryId: payload.categoryId,
        date: payload.date || util.todayStr(),
        note: payload.note || '',
        createdAt: Date.now(),
        updatedAt: stampIso(),
        deleted: false,
    };
    list.push(record);
    writeRaw(KEY.records, list);
    return record;
}

function updateRecord(id, payload) {
    const list = readRaw(KEY.records, []);
    for (let i = 0; i < list.length; i += 1) {
        if (list[i].id === id) {
            list[i].amount = Math.round(Number(payload.amount) || 0);
            list[i].type = payload.type === 'income' ? 'income' : 'expense';
            list[i].categoryId = payload.categoryId;
            list[i].date = payload.date || list[i].date;
            list[i].note = payload.note || '';
            list[i].updatedAt = stampIso();
            writeRaw(KEY.records, list);
            return true;
        }
    }
    return false;
}

function deleteRecord(id) {
    // 软删除：保留行并打标记，否则另一台设备的旧缓存同步回来会「复活」这条记录
    const list = readRaw(KEY.records, []);
    for (let i = 0; i < list.length; i += 1) {
        if (list[i].id === id) {
            list[i].deleted = true;
            list[i].updatedAt = stampIso();
            writeRaw(KEY.records, list);
            return;
        }
    }
}

function getMonthSummary(month) {
    const list = getRecordsByMonth(month);
    let expense = 0;
    let income = 0;
    list.forEach(function (item) {
        if (item.type === 'income') {
            income += item.amount;
        } else {
            expense += item.amount;
        }
    });
    return {
        expense: expense,
        income: income,
        balance: income - expense,
        count: list.length,
    };
}

function getRecordsByYear(year) {
    const prefix = String(year);
    return getRecords().filter(function (item) {
        return item.date.slice(0, 4) === prefix;
    });
}

function getYearSummary(year) {
    const list = getRecordsByYear(year);
    const months = [];
    for (let i = 0; i < 12; i += 1) {
        months.push(0);
    }
    let expense = 0;
    let income = 0;
    list.forEach(function (item) {
        const monthIndex = Number(item.date.slice(5, 7)) - 1;
        if (item.type === 'income') {
            income += item.amount;
        } else {
            expense += item.amount;
            if (monthIndex >= 0 && monthIndex < 12) {
                months[monthIndex] += item.amount;
            }
        }
    });
    return {
        expense: expense,
        income: income,
        balance: income - expense,
        count: list.length,
        months: months,
    };
}

function getRecordsByDate(date) {
    return getRecords().filter(function (item) {
        return item.date === date;
    });
}

function getDaySummary(date) {
    const list = getRecordsByDate(date);
    let expense = 0;
    let income = 0;
    list.forEach(function (item) {
        if (item.type === 'income') {
            income += item.amount;
        } else {
            expense += item.amount;
        }
    });
    return {
        expense: expense,
        income: income,
        balance: income - expense,
        count: list.length,
    };
}

function getLifetimeSummary() {
    // 必须过滤软删除：被删掉的账不应计入累计支出与笔数
    const list = getRecords();
    let expense = 0;
    const days = {};
    list.forEach(function (item) {
        if (item.type === 'expense') {
            expense += item.amount;
        }
        days[item.date] = true;
    });
    return {
        count: list.length,
        expense: expense,
        days: Object.keys(days).length,
    };
}

function readBudgetRows() {
    const raw = readRaw(KEY.budget, []);
    if (Array.isArray(raw)) {
        return raw;
    }
    // 旧格式 { '2026-11': 300000 } 迁移为行数组
    const rows = [];
    Object.keys(raw || {}).forEach(function (month) {
        const amount = Math.round(Number(raw[month]) || 0);
        if (!amount) {
            return;
        }
        rows.push({ id: month, month: month, amount: amount, updatedAt: stampIso(), deleted: false });
    });
    writeRaw(KEY.budget, rows);
    return rows;
}

function getBudget(month) {
    const rows = readBudgetRows();
    const hit = rows.filter(function (row) {
        return row.month === month && !row.deleted;
    })[0];
    return hit ? Math.round(Number(hit.amount) || 0) : 0;
}

function setBudget(month, cents) {
    const rows = readBudgetRows();
    const amount = Math.round(Number(cents) || 0);
    let found = false;
    for (let i = 0; i < rows.length; i += 1) {
        if (rows[i].month === month) {
            rows[i].amount = amount;
            rows[i].deleted = false;
            rows[i].updatedAt = stampIso();
            found = true;
            break;
        }
    }
    if (!found) {
        rows.push({ id: month, month: month, amount: amount, updatedAt: stampIso(), deleted: false });
    }
    writeRaw(KEY.budget, rows);
}

function resetAll() {
    // 不能直接清空数组：那样删除动作不会同步到服务器，下次拉取会全部复活。
    // 改为软删除并打时间戳，让删除本身成为一次可同步的变更。
    const stamp = stampIso();

    const records = readRaw(KEY.records, []);
    records.forEach(function (item) {
        if (!item.deleted) {
            item.deleted = true;
            item.updatedAt = stamp;
        }
    });
    writeRaw(KEY.records, records);

    const budgets = readRaw(KEY.budget, []);
    if (Array.isArray(budgets)) {
        budgets.forEach(function (row) {
            row.deleted = true;
            row.updatedAt = stamp;
        });
        writeRaw(KEY.budget, budgets);
    } else {
        writeRaw(KEY.budget, []);
    }

    writeRaw(KEY.lastCategory, {});

    const recurring = readRaw(KEY.recurring, []);
    recurring.forEach(function (item) {
        item.lastRun = '';
    });
    writeRaw(KEY.recurring, recurring);
}

function queryRecords(options) {
    const opts = options || {};
    const keyword = String(opts.keyword || '').trim();
    const type = opts.type || 'all';
    const categoryId = opts.categoryId || '';
    const from = opts.from || '';
    const to = opts.to || '';
    const categoryMap = {};
    getAllCategories().forEach(function (item) {
        categoryMap[item.id] = item;
    });

    return getRecords().filter(function (record) {
        if (type !== 'all' && record.type !== type) {
            return false;
        }
        if (categoryId && record.categoryId !== categoryId) {
            return false;
        }
        if (from && record.date < from) {
            return false;
        }
        if (to && record.date > to) {
            return false;
        }
        if (keyword) {
            const category = categoryMap[record.categoryId];
            const haystack =
                (record.note || '') +
                ' ' +
                (category ? category.name : '') +
                ' ' +
                (record.amount / 100).toFixed(2) +
                ' ' +
                util.formatMoney(record.amount);
            if (haystack.indexOf(keyword) < 0) {
                return false;
            }
        }
        return true;
    });
}

function getRecurringList() {
    return readRaw(KEY.recurring, []).filter(function (item) {
        return !item.deleted;
    });
}

function saveRecurring(list) {
    writeRaw(KEY.recurring, list);
}

function addRecurring(payload) {
    const list = readRaw(KEY.recurring, []);
    const item = {
        id: uid('t'),
        amount: Math.round(Number(payload.amount) || 0),
        type: payload.type === 'income' ? 'income' : 'expense',
        categoryId: payload.categoryId,
        note: payload.note || '',
        day: Math.min(28, Math.max(1, Number(payload.day) || 1)),
        enabled: payload.enabled !== false,
        lastRun: '',
        deleted: false,
        updatedAt: stampIso(),
    };
    list.push(item);
    saveRecurring(list);
    return item;
}

function updateRecurring(id, payload) {
    const list = readRaw(KEY.recurring, []);
    for (let i = 0; i < list.length; i += 1) {
        if (list[i].id === id) {
            if (payload.amount !== undefined) {
                list[i].amount = Math.round(Number(payload.amount) || 0);
            }
            if (payload.type !== undefined) {
                list[i].type = payload.type === 'income' ? 'income' : 'expense';
            }
            if (payload.categoryId !== undefined) {
                list[i].categoryId = payload.categoryId;
            }
            if (payload.note !== undefined) {
                list[i].note = payload.note;
            }
            if (payload.day !== undefined) {
                list[i].day = Math.min(28, Math.max(1, Number(payload.day) || 1));
            }
            if (payload.enabled !== undefined) {
                list[i].enabled = !!payload.enabled;
            }
            list[i].updatedAt = stampIso();
            saveRecurring(list);
            return true;
        }
    }
    return false;
}

function deleteRecurring(id) {
    const list = readRaw(KEY.recurring, []);
    for (let i = 0; i < list.length; i += 1) {
        if (list[i].id === id) {
            list[i].deleted = true;
            list[i].updatedAt = stampIso();
            saveRecurring(list);
            return;
        }
    }
}

function generateRecurring() {
    const list = readRaw(KEY.recurring, []);
    if (!list.length) {
        return 0;
    }
    const today = util.todayStr();
    const month = util.currentMonth();
    const dayOfMonth = Number(today.slice(8, 10));
    const records = readRaw(KEY.records, []);
    let created = 0;

    list.forEach(function (item) {
        if (!item.enabled || item.lastRun === month) {
            return;
        }
        if (item.day > dayOfMonth) {
            return;
        }
        records.push({
            id: uid('r'),
            amount: item.amount,
            type: item.type,
            categoryId: item.categoryId,
            date: month + '-' + util.pad2(item.day),
            note: item.note || '',
            createdAt: Date.now() + created,
            auto: true,
            recurringId: item.id,
            // 自动生成的记录同样需要同步元信息，否则永远不会被推送
            deleted: false,
            updatedAt: stampIso(),
        });
        item.lastRun = month;
        item.updatedAt = stampIso();
        created += 1;
    });

    if (created > 0) {
        writeRaw(KEY.records, records);
        saveRecurring(list);
    }
    return created;
}

function loadDemoData() {
    const demo = [
        { d: 0, cat: 'e_food', amount: 2800, note: '午饭 拉面' },
        { d: 0, cat: 'e_trans', amount: 600, note: '地铁' },
        { d: 1, cat: 'e_daily', amount: 4590, note: '纸巾 洗衣液' },
        { d: 1, cat: 'e_food', amount: 3500, note: '和同事吃饭' },
        { d: 2, cat: 'e_shop', amount: 32900, note: '换季外套' },
        { d: 3, cat: 'e_food', amount: 1800, note: '早餐 包子豆浆' },
        { d: 3, cat: 'e_fun', amount: 6000, note: '电影票' },
        { d: 5, cat: 'e_home', amount: 260000, note: '本月房租' },
        { d: 4, cat: 'e_fruit', amount: 3280, note: '苹果和香蕉' },
        { d: 6, cat: 'e_food', amount: 4200, note: '超市买菜' },
        { d: 7, cat: 'e_veg', amount: 1860, note: '青菜 番茄' },
        { d: 7, cat: 'e_study', amount: 9900, note: '技术书两本' },
        { d: 8, cat: 'e_trans', amount: 2400, note: '打车' },
        { d: 9, cat: 'e_med', amount: 6800, note: '感冒药' },
        { d: 10, cat: 'e_food', amount: 2600, note: '午饭' },
        { d: 12, cat: 'e_social', amount: 20000, note: '同事生日礼物' },
        { d: 14, cat: 'e_daily', amount: 12900, note: '洗护套装' },
        { d: 16, cat: 'e_food', amount: 3800, note: '朋友聚餐 AA' },
        { d: 18, cat: 'e_trans', amount: 1200, note: '地铁月卡补差价' },
        { d: 21, cat: 'e_fun', amount: 4500, note: 'livehouse 门票' },
        { d: 26, cat: 'e_food', amount: 3100, note: '火锅' },
        { d: 33, cat: 'e_shop', amount: 15900, note: '运动鞋' },
        { d: 38, cat: 'e_home', amount: 260000, note: '上月房租' },
        { d: 41, cat: 'e_food', amount: 5600, note: '周末brunch' },
    ];
    const incomeDemo = [
        { d: 9, cat: 'i_salary', amount: 1200000, note: '月薪' },
        { d: 4, cat: 'i_refund', amount: 32000, note: '差旅报销' },
        { d: 22, cat: 'i_red', amount: 20000, note: '家里给的红包' },
    ];
    const list = [];
    demo.concat(incomeDemo).forEach(function (item, index) {
        const isIncome = item.cat.indexOf('i_') === 0;
        list.push({
            id: 'demo_' + index,
            amount: item.amount,
            type: isIncome ? 'income' : 'expense',
            categoryId: item.cat,
            date: util.daysAgoStr(item.d),
            note: item.note,
            createdAt: Date.now() - index * 1000,
        });
    });
    writeRaw(KEY.records, list);
    const month = util.currentMonth();
    setBudget(month, 800000);
}

/**
 * 取出本地在 since 之后更新的行，供同步推送
 */
function getDirtyRows(sinceIso) {
    const since = sinceIso || '';
    function pick(list) {
        return list.filter(function (item) {
            return !since || (item.updatedAt || '') > since;
        });
    }
    return {
        records: pick(readRaw(KEY.records, [])),
        categories: pick(readRaw(KEY.categories, [])),
        budgets: pick(readBudgetRows()),
        recurring: pick(readRaw(KEY.recurring, [])),
    };
}

function mergeList(key, remoteRows) {
    if (!remoteRows || !remoteRows.length) {
        return false;
    }
    const list = readRaw(key, []);
    const index = {};
    list.forEach(function (row, i) {
        index[row.id] = i;
    });

    let changed = false;
    remoteRows.forEach(function (row) {
        const at = index[row.id];
        if (at === undefined) {
            list.push(row);
            index[row.id] = list.length - 1;
            changed = true;
            return;
        }
        const localAt = list[at].updatedAt || '';
        const remoteAt = row.updatedAt || '';
        if (remoteAt > localAt) {
            list[at] = row;
            changed = true;
        }
    });

    if (changed) {
        writeRaw(key, list);
    }
    return changed;
}

/**
 * 合并服务器下发的数据，按 updatedAt 后写覆盖
 * 返回是否有变化（有变化时页面需要刷新）
 */
function applyRemote(incoming) {
    if (!incoming) {
        return false;
    }
    const a = mergeList(KEY.records, incoming.records);
    const b = mergeList(KEY.categories, incoming.categories);
    const c = mergeList(KEY.budget, incoming.budgets);
    const d = mergeList(KEY.recurring, incoming.recurring);
    return a || b || c || d;
}

/**
 * 本地各表实际行数（含已删除行），用于和服务器对账
 */
function countLocalRows() {
    return {
        records: readRaw(KEY.records, []).length,
        categories: readRaw(KEY.categories, []).length,
    };
}

module.exports = {
    init: init,
    getAllCategories: getAllCategories,
    getCategories: getCategories,
    getCategory: getCategory,
    addCategory: addCategory,
    renameCategory: renameCategory,
    archiveCategory: archiveCategory,
    getLastCategory: getLastCategory,
    setLastCategory: setLastCategory,
    getRecords: getRecords,
    getRecord: getRecord,
    getRecordsByMonth: getRecordsByMonth,
    queryRecords: queryRecords,
    addRecord: addRecord,
    updateRecord: updateRecord,
    deleteRecord: deleteRecord,
    getMonthSummary: getMonthSummary,
    getRecordsByYear: getRecordsByYear,
    getYearSummary: getYearSummary,
    getRecordsByDate: getRecordsByDate,
    getDaySummary: getDaySummary,
    getLifetimeSummary: getLifetimeSummary,
    getBudget: getBudget,
    setBudget: setBudget,
    getRecurringList: getRecurringList,
    addRecurring: addRecurring,
    updateRecurring: updateRecurring,
    deleteRecurring: deleteRecurring,
    generateRecurring: generateRecurring,
    resetAll: resetAll,
    loadDemoData: loadDemoData,
    getDirtyRows: getDirtyRows,
    applyRemote: applyRemote,
    countLocalRows: countLocalRows,
};
