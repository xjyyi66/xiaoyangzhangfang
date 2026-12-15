const store = require('../../utils/store.js');
const util = require('../../utils/util.js');

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

Page({
    data: {
        month: '',
        monthLabel: '',
        canGoNext: false,
        viewMode: 'list',
        weekdays: WEEKDAYS,
        summary: {
            expenseText: '0.00',
            incomeText: '0.00',
            balanceText: '0.00',
        },
        groups: [],
        weeks: [],
        selectedDate: '',
        selectedLabel: '',
        dayItems: [],
        dayTotalText: '0.00',
        isEmpty: true,
    },

    onLoad() {
        this.categoryMap = {};
        this.monthRecords = [];
        this.setData({ month: util.currentMonth() });
    },

    onShow() {
        if (typeof this.getTabBar === 'function' && this.getTabBar()) {
            this.getTabBar().setData({ selected: 0 });
        }
        if (!this.data.month) {
            this.setData({ month: util.currentMonth() });
        }
        store.generateRecurring();
        this.refresh();

        const app = getApp();
        if (app && app.onDataSynced) {
            const self = this;
            this.syncHandler = function () {
                self.refresh();
            };
            app.onDataSynced(this.syncHandler);
        }

        // 每次回到明细页都对齐一次（app 里有 8 秒节流）
        if (app && app.runSync) {
            app.runSync();
        }
    },

    buildRow(record) {
        const category = this.categoryMap[record.categoryId] || { name: '未分类', icon: '📦' };
        return {
            id: record.id,
            icon: category.icon,
            name: category.name,
            note: record.note || '',
            amountText: util.formatMoney(record.amount),
            sign: record.type === 'income' ? '+' : '-',
            isIncome: record.type === 'income',
            isAuto: record.auto === true,
        };
    },

    refresh() {
        const month = this.data.month;
        const self = this;

        const categoryMap = {};
        store.getAllCategories().forEach(function (item) {
            categoryMap[item.id] = item;
        });
        this.categoryMap = categoryMap;

        const records = store.getRecordsByMonth(month);
        this.monthRecords = records;
        const summary = store.getMonthSummary(month);

        const groupMap = {};
        const order = [];
        records.forEach(function (record) {
            if (!groupMap[record.date]) {
                groupMap[record.date] = {
                    date: record.date,
                    label: util.dateLabel(record.date),
                    items: [],
                    expense: 0,
                };
                order.push(record.date);
            }
            const group = groupMap[record.date];
            group.items.push(self.buildRow(record));
            if (record.type === 'expense') {
                group.expense += record.amount;
            }
        });

        const groups = order.map(function (date) {
            const group = groupMap[date];
            return {
                date: group.date,
                label: group.label,
                items: group.items,
                expenseText: util.formatMoney(group.expense),
                showTotal: group.expense > 0,
            };
        });

        this.setData({
            monthLabel: util.monthLabel(month),
            canGoNext: month < util.currentMonth(),
            summary: {
                expenseText: util.formatMoney(summary.expense),
                incomeText: util.formatMoney(summary.income),
                balanceText: util.formatMoney(summary.balance),
            },
            groups: groups,
            isEmpty: groups.length === 0,
        });

        this.refreshCalendar();
    },

    refreshCalendar() {
        const month = this.data.month;
        const records = this.monthRecords;
        const today = util.todayStr();
        const parts = month.split('-');
        const year = Number(parts[0]);
        const mon = Number(parts[1]);
        const firstWeekday = new Date(year, mon - 1, 1).getDay();
        const daysInMonth = new Date(year, mon, 0).getDate();

        const totals = {};
        records.forEach(function (record) {
            if (!totals[record.date]) {
                totals[record.date] = true;
            }
        });

        let selected = this.data.selectedDate;
        const validSelected = selected && util.monthOf(selected) === month;
        if (!validSelected) {
            if (util.monthOf(today) === month) {
                selected = today;
            } else if (records.length) {
                selected = records[0].date;
            } else {
                selected = month + '-01';
            }
        }

        const cells = [];
        for (let i = 0; i < firstWeekday; i += 1) {
            cells.push({ key: 'lead-' + i, blank: true });
        }
        for (let d = 1; d <= daysInMonth; d += 1) {
            const date = month + '-' + util.pad2(d);
            cells.push({
                key: date,
                blank: false,
                day: d,
                date: date,
                has: !!totals[date],
                selected: date === selected,
            });
        }
        while (cells.length % 7 !== 0) {
            cells.push({ key: 'tail-' + cells.length, blank: true });
        }

        const weeks = [];
        for (let i = 0; i < cells.length; i += 7) {
            weeks.push({ id: 'w' + i, cells: cells.slice(i, i + 7) });
        }

        this.setData({ weeks: weeks, selectedDate: selected }, this.refreshDay);
    },

    refreshDay() {
        const date = this.data.selectedDate;
        const self = this;
        let expense = 0;
        const items = [];
        this.monthRecords.forEach(function (record) {
            if (record.date !== date) {
                return;
            }
            items.push(self.buildRow(record));
            if (record.type === 'expense') {
                expense += record.amount;
            }
        });

        this.setData({
            selectedLabel: util.dateLabel(date),
            dayItems: items,
            dayTotalText: util.formatMoney(expense),
        });
    },

    switchView(event) {
        const mode = event.currentTarget.dataset.mode;
        if (mode === this.data.viewMode) {
            return;
        }
        this.setData({ viewMode: mode }, this.refreshCalendar);
    },

    selectDay(event) {
        const date = event.currentTarget.dataset.date;
        if (!date) {
            return;
        }
        const weeks = this.data.weeks.map(function (week) {
            return {
                id: week.id,
                cells: week.cells.map(function (cell) {
                    return {
                        key: cell.key,
                        blank: cell.blank,
                        day: cell.day,
                        date: cell.date,
                        has: cell.has,
                        selected: cell.date === date,
                    };
                }),
            };
        });
        this.setData({ selectedDate: date, weeks: weeks }, this.refreshDay);
    },

    prevMonth() {
        this.setData({ month: util.shiftMonth(this.data.month, -1), selectedDate: '' }, this.refresh);
    },

    nextMonth() {
        if (!this.data.canGoNext) {
            return;
        }
        this.setData({ month: util.shiftMonth(this.data.month, 1), selectedDate: '' }, this.refresh);
    },

    goRecord() {
        wx.navigateTo({ url: '/pages/record/record' });
    },

    goSearch() {
        wx.navigateTo({ url: '/pages/search/search' });
    },

    editRecord(event) {
        const id = event.currentTarget.dataset.id;
        wx.navigateTo({ url: '/pages/record/record?id=' + id });
    },
});
