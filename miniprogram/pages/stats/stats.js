const store = require('../../utils/store.js');
const util = require('../../utils/util.js');

const COLORS = [
    '#d85a30',
    '#e0904f',
    '#c9a44b',
    '#7e9b6b',
    '#4e8b84',
    '#6b86a8',
    '#9b7ba8',
    '#c98b7e',
    '#8c8478',
    '#b9b2a4',
];

const MODES = [
    { key: 'day', label: '日' },
    { key: 'month', label: '月' },
    { key: 'year', label: '年' },
];

Page({
    data: {
        modes: MODES,
        mode: 'month',
        navLabel: '',
        canNext: false,
        periodLabel: '本月支出',
        totalText: '0.00',
        incomeText: '0.00',
        balanceText: '0.00',
        countText: '0',
        avgLabel: '日均',
        avgText: '0.00',
        compareText: '',
        compareUp: false,
        legend: [],
        hasData: false,
        conicStyle: '',
        emptyText: '这个月没有支出',
        trendHasData: false,
        budgetSet: false,
        budgetText: '0.00',
        usedPercent: 0,
        budgetLeftText: '0.00',
        budgetOver: false,
        trend: [],
        months: [],
        dayItems: [],
        dayName: '',
        dateStr: '',
        monthStr: '',
        yearNum: 0,
        today: '',
    },

    onLoad() {
        this.categoryMap = {};
        this.setData({
            today: util.todayStr(),
            monthStr: util.currentMonth(),
            dateStr: util.todayStr(),
            yearNum: Number(util.yearOf(util.todayStr())),
        });
    },

    onShow() {
        if (typeof this.getTabBar === 'function' && this.getTabBar()) {
            this.getTabBar().setData({ selected: 1 });
        }
        store.generateRecurring();
        this.refresh();
    },

    buildConic(segments) {
        let total = 0;
        segments.forEach(function (item) {
            total += item.value;
        });
        if (total <= 0) {
            return '';
        }
        const stops = [];
        let acc = 0;
        segments.forEach(function (item, index) {
            const from = acc;
            acc += (item.value / total) * 100;
            const to = index === segments.length - 1 ? 100 : acc;
            stops.push(item.color + ' ' + from.toFixed(2) + '%');
            stops.push(item.color + ' ' + to.toFixed(2) + '%');
        });
        return 'conic-gradient(' + stops.join(', ') + ')';
    },

    buildSegments(records) {
        const categoryMap = this.categoryMap;
        const totals = {};
        records.forEach(function (record) {
            if (record.type !== 'expense') {
                return;
            }
            totals[record.categoryId] = (totals[record.categoryId] || 0) + record.amount;
        });

        const rows = Object.keys(totals)
            .map(function (key) {
                return { id: key, amount: totals[key] };
            })
            .sort(function (a, b) {
                return b.amount - a.amount;
            });

        let list = rows;
        if (rows.length > 10) {
            const head = rows.slice(0, 9);
            let tail = 0;
            rows.slice(9).forEach(function (row) {
                tail += row.amount;
            });
            head.push({ id: '__other', amount: tail, merged: true });
            list = head;
        }

        let total = 0;
        rows.forEach(function (row) {
            total += row.amount;
        });

        return list.map(function (row, index) {
            const category = categoryMap[row.id] || { name: '未分类', icon: '📦' };
            const percent = total > 0 ? (row.amount / total) * 100 : 0;
            return {
                id: row.id,
                name: row.merged ? '其他分类' : category.name,
                icon: row.merged ? '⋯' : category.icon,
                color: COLORS[index % COLORS.length],
                value: row.amount,
                amountText: util.formatMoney(row.amount),
                percentText: percent >= 1 ? Math.round(percent) + '%' : '<1%',
            };
        });
    },

    compare(prev, current, prefix) {
        if (!prev || prev <= 0) {
            return { text: '', up: false };
        }
        const raw = ((current - prev) / prev) * 100;
        const pct = Math.round(raw * 10) / 10;
        if (pct === 0) {
            return { text: prefix + ' 持平', up: false };
        }
        return {
            text: prefix + ' ' + (pct > 0 ? '+' : '') + pct + '%',
            up: pct > 0,
        };
    },

    loadCategoryMap() {
        const map = {};
        store.getAllCategories().forEach(function (item) {
            map[item.id] = item;
        });
        this.categoryMap = map;
    },

    refresh() {
        this.loadCategoryMap();
        const mode = this.data.mode;
        if (mode === 'day') {
            this.refreshDay();
        } else if (mode === 'year') {
            this.refreshYear();
        } else {
            this.refreshMonth();
        }
    },

    refreshMonth() {
        const month = this.data.monthStr;
        const summary = store.getMonthSummary(month);
        const records = store.getRecordsByMonth(month);
        const segments = this.buildSegments(records);

        const daysInMonth = util.daysInMonth(month);
        const isCurrent = month === util.currentMonth();
        const passedDays = isCurrent ? new Date().getDate() : daysInMonth;
        const avg = summary.expense > 0 ? Math.round(summary.expense / passedDays) : 0;

        const prevMonth = util.shiftMonth(month, -1);
        const prev = store.getMonthSummary(prevMonth).expense;
        const cmp = this.compare(prev, summary.expense, '较上月');

        const budget = store.getBudget(month);
        const budgetSet = budget > 0;
        const usedPercent = budgetSet ? Math.round((summary.expense / budget) * 100) : 0;
        const left = budget - summary.expense;

        const trend = [];
        for (let i = 5; i >= 0; i -= 1) {
            const item = util.shiftMonth(month, -i);
            trend.push({
                key: item,
                label: util.shortMonthLabel(item),
                value: store.getMonthSummary(item).expense,
            });
        }
        let maxTrend = 1;
        trend.forEach(function (item) {
            if (item.value > maxTrend) {
                maxTrend = item.value;
            }
        });
        const trendBars = trend.map(function (item) {
            let height = 4;
            if (item.value > 0) {
                height = Math.round((item.value / maxTrend) * 150);
                if (height < 8) {
                    height = 8;
                }
            }
            return {
                key: item.key,
                label: item.label,
                height: height,
                value: item.value,
                active: item.key === month,
            };
        });

        let trendHasData = false;
        trendBars.forEach(function (item) {
            if (item.value > 0) {
                trendHasData = true;
            }
        });

        this.setData({
            navLabel: util.monthLabel(month),
            canNext: month < util.currentMonth(),
            periodLabel: '本月支出',
            totalText: util.formatMoney(summary.expense),
            incomeText: util.formatMoney(summary.income),
            balanceText: util.formatMoney(summary.balance),
            countText: String(summary.count),
            avgLabel: '日均',
            avgText: util.formatMoney(avg),
            compareText: cmp.text,
            compareUp: cmp.up,
            legend: segments,
            hasData: segments.length > 0,
            budgetSet: budgetSet,
            budgetText: util.formatMoney(budget),
            usedPercent: usedPercent > 100 ? 100 : usedPercent,
            budgetLeftText: util.formatMoney(left > 0 ? left : 0),
            budgetOver: left < 0,
            trend: trendBars,
            trendHasData: trendHasData,
            emptyText: '这个月没有支出',
            conicStyle: this.buildConic(segments),
        });
    },

    refreshYear() {
        const year = this.data.yearNum;
        const summary = store.getYearSummary(year);
        const records = store.getRecordsByYear(year);
        const segments = this.buildSegments(records);

        const currentYear = Number(util.yearOf(util.todayStr()));
        const currentMonth = new Date().getMonth() + 1;
        const passedMonths = year === currentYear ? currentMonth : 12;
        const avg = summary.expense > 0 ? Math.round(summary.expense / passedMonths) : 0;

        const prev = store.getYearSummary(year - 1).expense;
        const cmp = this.compare(prev, summary.expense, '较去年');

        let maxMonth = 1;
        summary.months.forEach(function (value) {
            if (value > maxMonth) {
                maxMonth = value;
            }
        });
        const months = summary.months.map(function (value, index) {
            let height = 4;
            if (value > 0) {
                height = Math.round((value / maxMonth) * 150);
                if (height < 8) {
                    height = 8;
                }
            }
            return {
                key: 'm' + index,
                label: index + 1,
                month: year + '-' + util.pad2(index + 1),
                height: height,
                active: value === maxMonth && value > 0,
            };
        });

        this.setData({
            navLabel: year + ' 年',
            canNext: year < currentYear,
            periodLabel: '本年支出',
            totalText: util.formatMoney(summary.expense),
            incomeText: util.formatMoney(summary.income),
            balanceText: util.formatMoney(summary.balance),
            countText: String(summary.count),
            avgLabel: '月均',
            avgText: util.formatMoney(avg),
            compareText: cmp.text,
            compareUp: cmp.up,
            legend: segments,
            hasData: segments.length > 0,
            months: months,
            emptyText: '这一年没有支出',
            conicStyle: this.buildConic(segments),
        });
    },

    refreshDay() {
        const date = this.data.dateStr;
        const summary = store.getDaySummary(date);
        const records = store.getRecordsByDate(date);
        const segments = this.buildSegments(records);

        const avg = summary.count > 0 ? Math.round(summary.expense / summary.count) : 0;
        const prev = store.getDaySummary(util.shiftDay(date, -1)).expense;
        const cmp = this.compare(prev, summary.expense, '较前一天');

        const dayItems = records.map((record) => {
            const category = this.categoryMap[record.categoryId] || { name: '未分类', icon: '📦' };
            return {
                id: record.id,
                icon: category.icon,
                name: category.name,
                note: record.note || '',
                amountText: util.formatMoney(record.amount),
                sign: record.type === 'income' ? '+' : '-',
                isIncome: record.type === 'income',
            };
        });

        this.setData({
            navLabel: util.dateLabel(date),
            canNext: date < util.todayStr(),
            periodLabel: '当日支出',
            totalText: util.formatMoney(summary.expense),
            incomeText: util.formatMoney(summary.income),
            balanceText: util.formatMoney(summary.balance),
            countText: String(summary.count),
            avgLabel: '笔均',
            avgText: util.formatMoney(avg),
            compareText: cmp.text,
            compareUp: cmp.up,
            legend: segments,
            hasData: segments.length > 0,
            dayItems: dayItems,
            emptyText: '这一天没有支出',
            conicStyle: this.buildConic(segments),
        });
    },

    switchMode(event) {
        const mode = event.currentTarget.dataset.mode;
        if (mode === this.data.mode) {
            return;
        }

        const from = this.data.mode;
        let anchorMonth = this.data.monthStr;
        if (from === 'day') {
            anchorMonth = this.data.dateStr.slice(0, 7);
        } else if (from === 'year') {
            anchorMonth =
                this.data.yearNum === Number(util.currentMonth().slice(0, 4))
                    ? util.currentMonth()
                    : this.data.yearNum + '-01';
        }
        const anchorYear = Number(anchorMonth.slice(0, 4));

        const patch = { mode: mode };
        if (mode === 'year') {
            patch.yearNum = anchorYear;
        } else if (mode === 'month') {
            patch.monthStr = anchorMonth;
        } else {
            patch.dateStr = anchorMonth === util.currentMonth() ? util.todayStr() : anchorMonth + '-01';
        }

        this.setData(patch, this.refresh);
    },

    pickMonth(event) {
        const month = event.currentTarget.dataset.month;
        if (!month || month > util.currentMonth()) {
            return;
        }
        this.setData({ mode: 'month', monthStr: month }, this.refresh);
    },

    prevPeriod() {
        const mode = this.data.mode;
        if (mode === 'day') {
            this.setData({ dateStr: util.shiftDay(this.data.dateStr, -1) }, this.refresh);
        } else if (mode === 'year') {
            this.setData({ yearNum: this.data.yearNum - 1 }, this.refresh);
        } else {
            this.setData({ monthStr: util.shiftMonth(this.data.monthStr, -1) }, this.refresh);
        }
    },

    nextPeriod() {
        if (!this.data.canNext) {
            return;
        }
        const mode = this.data.mode;
        if (mode === 'day') {
            this.setData({ dateStr: util.shiftDay(this.data.dateStr, 1) }, this.refresh);
        } else if (mode === 'year') {
            this.setData({ yearNum: this.data.yearNum + 1 }, this.refresh);
        } else {
            this.setData({ monthStr: util.shiftMonth(this.data.monthStr, 1) }, this.refresh);
        }
    },

    onDatePick(event) {
        this.setData({ dateStr: event.detail.value }, this.refresh);
    },

    goCategoryDetail(event) {
        const id = event.currentTarget.dataset.id;
        if (!id || id === '__other') {
            return;
        }
        const mode = this.data.mode;
        let url = '/pages/search/search?categoryId=' + id + '&mode=' + mode;
        if (mode === 'day') {
            const parts = this.data.dateStr.split('-');
            url += '&y=' + parts[0] + '&m=' + Number(parts[1]) + '&d=' + Number(parts[2]);
        } else if (mode === 'year') {
            url += '&y=' + this.data.yearNum;
        } else {
            const parts = this.data.monthStr.split('-');
            url += '&y=' + parts[0] + '&m=' + Number(parts[1]);
        }
        wx.navigateTo({ url: url });
    },

    editBudget() {
        const self = this;
        const current = store.getBudget(this.data.monthStr);
        wx.showModal({
            title: '本月预算',
            editable: true,
            placeholderText: current > 0 ? '当前 ' + util.formatMoney(current) : '例如 3000',
            confirmText: '确定',
            success(res) {
                if (!res.confirm) {
                    return;
                }
                const cents = util.parseAmountToCents(res.content);
                if (cents <= 0) {
                    wx.showToast({ title: '请输入有效金额', icon: 'none' });
                    return;
                }
                store.setBudget(self.data.monthStr, cents);
                self.refresh();
            },
        });
    },

    editRecord(event) {
        const id = event.currentTarget.dataset.id;
        wx.navigateTo({ url: '/pages/record/record?id=' + id });
    },

    goRecord() {
        wx.navigateTo({ url: '/pages/record/record' });
    },
});
