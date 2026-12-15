const store = require('../../utils/store.js');
const util = require('../../utils/util.js');

Page({
    data: {
        monthExpenseText: '0.00',
        recordCountText: '0',
        dayCountText: '0',
        lifetimeText: '0.00',
        categoryCountText: '0',
    },

    onShow() {
        if (typeof this.getTabBar === 'function' && this.getTabBar()) {
            this.getTabBar().setData({ selected: 3 });
        }
        this.refresh();
    },

    refresh() {
        const month = util.currentMonth();
        const monthSummary = store.getMonthSummary(month);
        const lifetime = store.getLifetimeSummary();
        const categories = store.getCategories();

        this.setData({
            monthExpenseText: util.formatMoney(monthSummary.expense),
            recordCountText: String(lifetime.count),
            dayCountText: String(lifetime.days),
            lifetimeText: util.formatMoney(lifetime.expense),
            categoryCountText: String(categories.length),
        });
    },

    goCategory() {
        wx.navigateTo({ url: '/pages/category/category' });
    },

    goRecurring() {
        wx.navigateTo({ url: '/pages/recurring/recurring' });
    },

    goPrivacy() {
        wx.navigateTo({ url: '/pages/privacy/privacy' });
    },

    goStats() {
        wx.switchTab({ url: '/pages/stats/stats' });
    },

    exportCsv() {
        const records = store.getRecords();
        if (!records.length) {
            wx.showToast({ title: '还没有记录', icon: 'none' });
            return;
        }
        const categoryMap = {};
        store.getAllCategories().forEach(function (item) {
            categoryMap[item.id] = item;
        });
        const lines = ['日期,类型,分类,金额,备注'];
        records.forEach(function (record) {
            const category = categoryMap[record.categoryId] || { name: '未分类' };
            const typeText = record.type === 'income' ? '收入' : '支出';
            const note = String(record.note || '').replace(/,/g, '，');
            lines.push(
                record.date +
                    ',' +
                    typeText +
                    ',' +
                    category.name +
                    ',' +
                    (record.amount / 100).toFixed(2) +
                    ',' +
                    note
            );
        });
        wx.setClipboardData({
            data: lines.join('\n'),
            success() {
                wx.showModal({
                    title: '已复制到剪贴板',
                    content: '共 ' + records.length + ' 条记录，粘贴到聊天或备忘录即可保存为 CSV。',
                    showCancel: false,
                });
            },
        });
    },

    clearData() {
        const self = this;
        wx.showModal({
            title: '清空所有记录？',
            content: '记录和预算都会被删除，分类会保留。此操作无法撤销。',
            confirmText: '清空',
            confirmColor: '#c0392b',
            success(res) {
                if (!res.confirm) {
                    return;
                }
                store.resetAll();
                self.refresh();

                // 清空操作本身要同步给服务器，否则下次拉取会把记录全部带回
                const app = getApp();
                if (app && app.runSync) {
                    app.runSync();
                }

                wx.showToast({ title: '已清空', icon: 'none' });
            },
        });
    },

    about() {
        wx.showModal({
            title: '关于轻记账',
            content: '一个极简的个人记账工具。数据保存在本机，并同步一份到自建服务器用于换设备恢复，具体可见「隐私说明」。',
            showCancel: false,
        });
    },
});
