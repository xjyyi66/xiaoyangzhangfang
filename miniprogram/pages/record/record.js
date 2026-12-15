const store = require('../../utils/store.js');
const util = require('../../utils/util.js');

Page({
    data: {
        isEdit: false,
        recordId: '',
        type: 'expense',
        amountText: '0',
        amountEmpty: true,
        categories: [],
        categoryId: '',
        suggestions: [],
        date: '',
        dateLabel: '',
        note: '',
        maxDate: '',
        saveLabel: '保存',
    },

    onLoad(options) {
        const today = util.todayStr();
        this.noteDraft = '';

        if (options && options.id) {
            const record = store.getRecord(options.id);
            if (!record) {
                wx.showToast({ title: '记录不存在', icon: 'none' });
                setTimeout(function () {
                    wx.navigateBack();
                }, 600);
                return;
            }
            this.noteDraft = record.note || '';
            this.setData(
                {
                    isEdit: true,
                    recordId: record.id,
                    type: record.type,
                    amountText: util.amountInputFromCents(record.amount),
                    amountEmpty: false,
                    categoryId: record.categoryId,
                    date: record.date,
                    dateLabel: util.dateLabel(record.date),
                    note: record.note || '',
                    maxDate: today,
                    saveLabel: '保存修改',
                },
                this.loadCategories
            );
            return;
        }

        this.setData(
            {
                type: 'expense',
                date: today,
                dateLabel: util.dateLabel(today),
                maxDate: today,
            },
            this.loadCategories
        );
    },

    loadCategories() {
        const type = this.data.type;
        const list = store.getCategories(type);
        const self = this;
        const currentId = this.data.categoryId;
        let nextId = currentId;

        const exists = list.some(function (item) {
            return item.id === currentId;
        });
        if (!exists) {
            const last = store.getLastCategory(type);
            const lastExists = list.some(function (item) {
                return item.id === last;
            });
            if (lastExists) {
                nextId = last;
            } else {
                nextId = list.length ? list[0].id : '';
            }
        }

        const categories = list.map(function (item) {
            return {
                id: item.id,
                name: item.name,
                icon: item.icon,
                active: item.id === nextId,
            };
        });

        self.setData({ categories: categories, categoryId: nextId }, function () {
            self.buildSuggestions();
        });
    },

    buildSuggestions() {
        const type = this.data.type;
        const categoryId = this.data.categoryId;
        if (!categoryId) {
            this.setData({ suggestions: [] });
            return;
        }

        const seen = {};
        const list = [];
        store.getRecords().forEach(function (record) {
            if (list.length >= 3) {
                return;
            }
            if (record.type !== type || record.categoryId !== categoryId) {
                return;
            }
            if (seen[record.amount]) {
                return;
            }
            seen[record.amount] = true;
            const text = util.formatMoney(record.amount).replace(/\.00$/, '');
            list.push({ amount: record.amount, text: text });
        });

        this.setData({ suggestions: list });
    },

    applySuggestion(event) {
        const amount = Number(event.currentTarget.dataset.amount);
        if (!amount) {
            return;
        }
        this.setData({
            amountText: util.amountInputFromCents(amount),
            amountEmpty: false,
        });
    },

    switchType(event) {
        const type = event.currentTarget.dataset.type;
        if (type === this.data.type) {
            return;
        }
        this.setData({ type: type, categoryId: '' }, this.loadCategories);
    },

    selectCategory(event) {
        const id = event.currentTarget.dataset.id;
        const categories = this.data.categories.map(function (item) {
            return {
                id: item.id,
                name: item.name,
                icon: item.icon,
                active: item.id === id,
            };
        });
        store.setLastCategory(this.data.type, id);
        this.setData({ categoryId: id, categories: categories }, this.buildSuggestions);
    },

    pressKey(event) {
        const key = event.currentTarget.dataset.key;
        let text = this.data.amountText === '0' ? '' : this.data.amountText;

        if (key === 'del') {
            text = text.slice(0, -1);
        } else if (key === '.') {
            if (text.indexOf('.') >= 0) {
                return;
            }
            text = text ? text + '.' : '0.';
        } else if (text.indexOf('.') >= 0) {
            const parts = text.split('.');
            if (parts[1] && parts[1].length >= 2) {
                return;
            }
            text = text + key;
        } else {
            if (text === '0') {
                text = key;
            } else if (text.length >= 7) {
                return;
            } else {
                text = text + key;
            }
        }

        this.setData({
            amountText: text || '0',
            amountEmpty: !text,
        });
    },

    onDateChange(event) {
        const date = event.detail.value;
        this.setData({ date: date, dateLabel: util.dateLabel(date) });
    },

    onNoteInput(event) {
        this.noteDraft = event.detail.value;
        this.setData({ note: event.detail.value });
    },

    save() {
        if (this.saving) {
            return;
        }

        const cents = util.parseAmountToCents(this.data.amountText);
        if (cents <= 0) {
            wx.showToast({ title: '请输入金额', icon: 'none' });
            return;
        }
        if (!this.data.categoryId) {
            wx.showToast({ title: '请选择分类', icon: 'none' });
            return;
        }

        const payload = {
            amount: cents,
            type: this.data.type,
            categoryId: this.data.categoryId,
            date: this.data.date,
            note: this.noteDraft || '',
        };

        this.saving = true;
        const self = this;
        const backToPrev = function () {
            setTimeout(function () {
                wx.navigateBack({
                    delta: 1,
                    fail: function () {
                        self.saving = false;
                    },
                });
            }, 550);
        };

        if (this.data.isEdit) {
            store.updateRecord(this.data.recordId, payload);
            wx.showToast({ title: '已保存', icon: 'success', duration: 1000 });
            this.syncAfterSave();
            backToPrev();
            return;
        }

        store.addRecord(payload);
        store.setLastCategory(this.data.type, this.data.categoryId);
        wx.showToast({ title: '已记一笔', icon: 'success', duration: 1000 });
        this.syncAfterSave();
        backToPrev();
    },

    // 保存后立刻在后台同步一次，不等用户切页面
    syncAfterSave() {
        const app = getApp();
        if (app && app.runSync) {
            app.runSync();
        }
    },

    remove() {
        const self = this;
        wx.showModal({
            title: '删除这笔记录？',
            content: '删除后无法恢复',
            confirmText: '删除',
            confirmColor: '#d85a30',
            success(res) {
                if (res.confirm) {
                    store.deleteRecord(self.data.recordId);
                    wx.navigateBack();
                }
            },
        });
    },
});
