const store = require('../../utils/store.js');
const util = require('../../utils/util.js');

const RANGES = [
    { key: 'month', label: '本月' },
    { key: '3m', label: '近三月' },
    { key: 'year', label: '今年' },
    { key: 'all', label: '全部' },
];

const TYPES = [
    { key: 'all', label: '全部' },
    { key: 'expense', label: '支出' },
    { key: 'income', label: '收入' },
];

Page({
    data: {
        keyword: '',
        type: 'all',
        range: 'month',
        categoryId: '',
        ranges: RANGES,
        types: TYPES,
        categoryOptions: [],
        groups: [],
        countText: '0',
        totalText: '0.00',
        isEmpty: true,
        applied: false,
        autoFocus: true,
        emptyTitle: '还没有记录',
        emptyDesc: '先去明细页记几笔，再来搜',
    },

    onLoad(options) {
        const opts = options || {};
        const categoryOptions = [{ id: '', name: '全部分类' }];
        store.getCategories().forEach(function (item) {
            categoryOptions.push({ id: item.id, name: item.name });
        });

        let ranges = RANGES.slice();
        let range = 'month';

        if (opts.mode && opts.y) {
            const year = Number(opts.y);
            const month = Number(opts.m || 0);
            const day = Number(opts.d || 0);
            let from = '';
            let to = '';
            let label = '';

            if (opts.mode === 'year') {
                from = year + '-01-01';
                to = year + '-12-31';
                label = year + '年';
            } else if (opts.mode === 'month') {
                const mm = util.pad2(month);
                from = year + '-' + mm + '-01';
                to = year + '-' + mm + '-' + util.pad2(util.daysInMonth(year + '-' + mm));
                label = year + '年' + month + '月';
            } else {
                const mm = util.pad2(month);
                const dd = util.pad2(day);
                from = year + '-' + mm + '-' + dd;
                to = from;
                label = month + '月' + day + '日';
            }

            this.customRange = { from: from, to: to };
            ranges = [{ key: 'custom', label: label }].concat(RANGES);
            range = 'custom';
        }

        this.setData({
            categoryOptions: categoryOptions,
            ranges: ranges,
            range: range,
            categoryId: opts.categoryId || '',
        });

        this.applySearch();
    },

    onShow() {
        this.applySearch();
    },

    onHide() {
        if (this.data.autoFocus) {
            this.setData({ autoFocus: false });
        }
    },

    onKeywordInput(event) {
        const value = event.detail.value;
        this.setData({ keyword: value });
        if (this.timer) {
            clearTimeout(this.timer);
        }
        const self = this;
        this.timer = setTimeout(function () {
            self.applySearch();
        }, 220);
    },

    clearKeyword() {
        this.setData({ keyword: '' }, this.applySearch);
    },

    selectType(event) {
        this.setData({ type: event.currentTarget.dataset.key }, this.applySearch);
    },

    selectRange(event) {
        this.setData({ range: event.currentTarget.dataset.key }, this.applySearch);
    },

    selectCategory(event) {
        this.setData({ categoryId: event.currentTarget.dataset.id }, this.applySearch);
    },

    resolveRange() {
        const range = this.data.range;
        if (range === 'custom') {
            const custom = this.customRange || { from: '', to: '' };
            return { from: custom.from, to: custom.to };
        }
        if (range === 'all') {
            return { from: '', to: '' };
        }
        if (range === 'month') {
            const month = util.currentMonth();
            return { from: month + '-01', to: month + '-31' };
        }
        if (range === '3m') {
            return { from: util.daysAgoStr(90), to: util.todayStr() };
        }
        return { from: util.todayStr().slice(0, 4) + '-01-01', to: util.todayStr() };
    },

    applySearch() {
        const bounds = this.resolveRange();
        const records = store.queryRecords({
            keyword: this.data.keyword,
            type: this.data.type,
            categoryId: this.data.categoryId,
            from: bounds.from,
            to: bounds.to,
        });

        const categoryMap = {};
        store.getAllCategories().forEach(function (item) {
            categoryMap[item.id] = item;
        });

        const groupMap = {};
        const order = [];
        let expense = 0;

        records.forEach(function (record) {
            if (!groupMap[record.date]) {
                groupMap[record.date] = {
                    date: record.date,
                    label: util.dateLabel(record.date),
                    items: [],
                };
                order.push(record.date);
            }
            const category = categoryMap[record.categoryId] || { name: '未分类', icon: '📦' };
            groupMap[record.date].items.push({
                id: record.id,
                icon: category.icon,
                name: category.name,
                note: record.note || '',
                amountText: util.formatMoney(record.amount),
                sign: record.type === 'income' ? '+' : '-',
                isIncome: record.type === 'income',
                isAuto: record.auto === true,
            });
            if (record.type === 'expense') {
                expense += record.amount;
            }
        });

        const groups = order.map(function (date) {
            const group = groupMap[date];
            return { date: group.date, label: group.label, items: group.items };
        });

        const hasFilter =
            !!String(this.data.keyword).trim() ||
            this.data.type !== 'all' ||
            !!this.data.categoryId ||
            this.data.range !== 'month';

        this.setData({
            groups: groups,
            countText: String(records.length),
            totalText: util.formatMoney(expense),
            isEmpty: groups.length === 0,
            applied: true,
            emptyTitle: hasFilter ? '没有匹配的记录' : '还没有记录',
            emptyDesc: hasFilter ? '换个关键词，或者把时间范围放宽' : '先去明细页记几笔，再来搜',
        });
    },

    editRecord(event) {
        const id = event.currentTarget.dataset.id;
        wx.navigateTo({ url: '/pages/record/record?id=' + id });
    },
});
