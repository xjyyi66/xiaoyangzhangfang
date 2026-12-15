const store = require('../../utils/store.js');
const util = require('../../utils/util.js');

const DAYS = [];
for (let i = 1; i <= 28; i += 1) {
    DAYS.push(String(i));
}

Page({
    data: {
        list: [],
        days: DAYS,
        formVisible: false,
        editId: '',
        formType: 'expense',
        formAmount: '',
        formNote: '',
        formDayIndex: 0,
        formDayText: '1 日',
        catNames: [],
        catIds: [],
        catIndex: 0,
        formTitle: '新增周期账单',
    },

    onShow() {
        this.refresh();
    },

    refresh() {
        const list = store.getRecurringList().map(function (item) {
            const category = store.getCategory(item.categoryId) || { name: '未分类', icon: '📦' };
            return {
                id: item.id,
                icon: category.icon,
                name: category.name,
                note: item.note || '',
                dayText: '每月 ' + item.day + ' 日',
                amountText: util.formatMoney(item.amount),
                sign: item.type === 'income' ? '+' : '-',
                isIncome: item.type === 'income',
                enabled: item.enabled,
            };
        });
        this.setData({ list: list });
    },

    buildCategoryOptions(type, selectedId) {
        const categories = store.getCategories(type);
        const names = categories.map(function (item) {
            return item.name;
        });
        const ids = categories.map(function (item) {
            return item.id;
        });
        let index = 0;
        for (let i = 0; i < ids.length; i += 1) {
            if (ids[i] === selectedId) {
                index = i;
            }
        }
        this.setData({ catNames: names, catIds: ids, catIndex: index });
    },

    openAdd() {
        const type = 'expense';
        this.buildCategoryOptions(type, '');
        const day = Math.min(28, new Date().getDate());
        this.setData({
            formVisible: true,
            editId: '',
            formType: type,
            formAmount: '',
            formNote: '',
            formDayIndex: day - 1,
            formDayText: DAYS[day - 1] + ' 日',
            formTitle: '新增周期账单',
        });
    },

    openEdit(event) {
        const id = event.currentTarget.dataset.id;
        const item = store.getRecurringList().filter(function (row) {
            return row.id === id;
        })[0];
        if (!item) {
            return;
        }
        this.buildCategoryOptions(item.type, item.categoryId);
        this.setData({
            formVisible: true,
            editId: item.id,
            formType: item.type,
            formAmount: util.amountInputFromCents(item.amount),
            formNote: item.note || '',
            formDayIndex: item.day - 1,
            formDayText: item.day + ' 日',
            formTitle: '编辑周期账单',
        });
    },

    closeForm() {
        this.setData({ formVisible: false });
    },

    switchFormType(event) {
        const type = event.currentTarget.dataset.type;
        if (type === this.data.formType) {
            return;
        }
        this.setData({ formType: type });
        this.buildCategoryOptions(type, '');
    },

    onAmountInput(event) {
        this.setData({ formAmount: event.detail.value });
    },

    onNoteInput(event) {
        this.setData({ formNote: event.detail.value });
    },

    onCategoryChange(event) {
        this.setData({ catIndex: Number(event.detail.value) });
    },

    onDayChange(event) {
        const index = Number(event.detail.value);
        this.setData({ formDayIndex: index, formDayText: DAYS[index] + ' 日' });
    },

    saveForm() {
        const cents = util.parseAmountToCents(this.data.formAmount);
        if (cents <= 0) {
            wx.showToast({ title: '请输入金额', icon: 'none' });
            return;
        }
        const categoryId = this.data.catIds[this.data.catIndex];
        if (!categoryId) {
            wx.showToast({ title: '请选择分类', icon: 'none' });
            return;
        }

        const payload = {
            amount: cents,
            type: this.data.formType,
            categoryId: categoryId,
            note: this.data.formNote,
            day: this.data.formDayIndex + 1,
        };

        if (this.data.editId) {
            store.updateRecurring(this.data.editId, payload);
        } else {
            store.addRecurring(payload);
        }

        const created = store.generateRecurring();
        this.setData({ formVisible: false });
        this.refresh();
        wx.showToast({
            title: created > 0 ? '已生成本月账单' : '已保存',
            icon: created > 0 ? 'success' : 'none',
        });
    },

    toggleEnable(event) {
        const id = event.currentTarget.dataset.id;
        store.updateRecurring(id, { enabled: event.detail.value });
        store.generateRecurring();
        this.refresh();
    },

    removeItem(event) {
        const id = event.currentTarget.dataset.id;
        const self = this;
        wx.showModal({
            title: '删除这条周期账单？',
            content: '已经生成的记录不会被删除。',
            confirmText: '删除',
            confirmColor: '#c0392b',
            success(res) {
                if (res.confirm) {
                    store.deleteRecurring(id);
                    self.refresh();
                }
            },
        });
    },
});
