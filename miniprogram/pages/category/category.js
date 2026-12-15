const store = require('../../utils/store.js');

Page({
    data: {
        kind: 'expense',
        list: [],
    },

    onShow() {
        this.refresh();
    },

    refresh() {
        const kind = this.data.kind;
        const list = store.getCategories(kind).map(function (item) {
            return {
                id: item.id,
                name: item.name,
                icon: item.icon,
            };
        });
        this.setData({ list: list });
    },

    switchKind(event) {
        const kind = event.currentTarget.dataset.kind;
        if (kind === this.data.kind) {
            return;
        }
        this.setData({ kind: kind }, this.refresh);
    },

    addCategory() {
        const self = this;
        wx.showModal({
            title: '新增分类',
            editable: true,
            placeholderText: '例如 宠物',
            confirmText: '添加',
            success(res) {
                if (!res.confirm) {
                    return;
                }
                const result = store.addCategory(res.content, self.data.kind);
                if (!result.ok) {
                    wx.showToast({ title: result.message, icon: 'none' });
                    return;
                }
                self.refresh();
            },
        });
    },

    renameCategory(event) {
        const id = event.currentTarget.dataset.id;
        const name = event.currentTarget.dataset.name;
        const self = this;
        wx.showModal({
            title: '重命名',
            editable: true,
            placeholderText: name,
            confirmText: '保存',
            success(res) {
                if (!res.confirm) {
                    return;
                }
                const result = store.renameCategory(id, res.content);
                if (!result.ok) {
                    wx.showToast({ title: result.message, icon: 'none' });
                    return;
                }
                self.refresh();
            },
        });
    },

    removeCategory(event) {
        const id = event.currentTarget.dataset.id;
        const name = event.currentTarget.dataset.name;
        const self = this;
        wx.showModal({
            title: '停用「' + name + '」？',
            content: '已记录的历史账单不受影响，只是不再出现在记账页。',
            confirmText: '停用',
            confirmColor: '#c0392b',
            success(res) {
                if (!res.confirm) {
                    return;
                }
                const result = store.archiveCategory(id);
                if (!result.ok) {
                    wx.showToast({ title: result.message, icon: 'none' });
                    return;
                }
                self.refresh();
            },
        });
    },
});
