const store = require('../../utils/store.js');
const util = require('../../utils/util.js');
const voice = require('../../utils/voice.js');

const MIN_DURATION = 700;

Page({
    data: {
        recording: false,
        busy: false,
        statusText: '按住下方按钮，说一句话',
        amountText: '0.00',
        hasAmount: false,
        note: '',
        categories: [],
        categoryId: '',
        categoryName: '',
    },

    onLoad() {
        const list = store.getCategories('expense').map(function (item) {
            return { id: item.id, name: item.name, icon: item.icon };
        });
        const last = store.getLastCategory('expense');
        const exists = list.some(function (item) {
            return item.id === last;
        });
        const categoryId = exists ? last : list.length ? list[0].id : '';

        this.result = null;
        this.saving = false;
        this.recordStartAt = 0;

        this.setData({
            categories: list,
            categoryId: categoryId,
            categoryName: this.nameOf(list, categoryId),
        });
    },

    onShow() {
        if (typeof this.getTabBar === 'function' && this.getTabBar()) {
            this.getTabBar().setData({ selected: 2 });
        }
    },

    onHide() {
        if (this.data.recording) {
            voice.stop();
            this.setData({ recording: false });
        }
    },

    nameOf(list, id) {
        const hit = list.filter(function (item) {
            return item.id === id;
        })[0];
        return hit ? hit.name : '';
    },

    // 按下开始录音
    onVoiceStart() {
        if (this.data.busy || this.data.recording) {
            return;
        }
        const self = this;
        this.recordStartAt = Date.now();
        this.result = null;

        this.setData({
            recording: true,
            statusText: '正在听… 松开结束',
            hasAmount: false,
            amountText: '0.00',
            note: '',
        });

        voice.start({
            onStop: function (path) {
                const duration = Date.now() - self.recordStartAt;
                self.setData({ recording: false });
                if (duration < MIN_DURATION) {
                    self.setData({ statusText: '说话时间太短，请按住多说一会儿' });
                    return;
                }
                self.setData({ busy: true, statusText: '正在识别…' });
                self.handleAudio(path);
            },
            onError: function () {
                self.setData({
                    recording: false,
                    busy: false,
                    statusText: '无法使用麦克风，请在设置中允许录音',
                });
            },
        });
    },

    // 松手结束并识别
    onVoiceEnd() {
        if (!this.data.recording) {
            return;
        }
        this.setData({ recording: false, statusText: '正在识别…' });
        voice.stop();
    },

    handleAudio(tempFilePath) {
        const self = this;
        voice
            .recognize(tempFilePath)
            .then(function (text) {
                if (!text) {
                    self.setData({ busy: false, statusText: '没听清，再按住说一次' });
                    return;
                }
                self.applyText(text);
            })
            .catch(function (error) {
                self.setData({ busy: false, statusText: voice.describeError(error) });
            });
    },

    applyText(text) {
        const parsed = voice.parse(text);
        const patch = { busy: false };

        if (parsed.amount) {
            patch.hasAmount = true;
            patch.amountText = util.formatMoney(parsed.amount);
            this.result = { amount: parsed.amount, note: parsed.note };
        } else {
            patch.hasAmount = false;
            patch.amountText = '0.00';
            this.result = null;
        }
        patch.note = parsed.note;

        // 语音判断分类，直接覆盖当前选项
        const ids = this.data.categories.map(function (item) {
            return item.id;
        });
        const guessed = voice.guessCategoryId(text, ids);
        if (guessed) {
            patch.categoryId = guessed;
            patch.categoryName = this.nameOf(this.data.categories, guessed);
        }

        if (!parsed.amount) {
            patch.statusText = '听到「' + text + '」，但没听到金额';
        } else if (guessed) {
            patch.statusText = '「' + text + '」→ ' + patch.categoryName;
        } else {
            patch.statusText = '已识别：「' + text + '」';
        }

        this.setData(patch);
    },

    selectCategory(event) {
        const id = event.currentTarget.dataset.id;
        this.setData({
            categoryId: id,
            categoryName: this.nameOf(this.data.categories, id),
        });
    },

    save() {
        if (this.saving) {
            return;
        }
        if (!this.result || !this.result.amount) {
            wx.showToast({ title: '还没听到金额', icon: 'none' });
            return;
        }

        this.saving = true;
        const categoryId = this.data.categoryId || 'e_other';

        store.addRecord({
            amount: this.result.amount,
            type: 'expense',
            categoryId: categoryId,
            date: util.todayStr(),
            note: this.result.note || '',
        });
        store.setLastCategory('expense', categoryId);

        const app = getApp();
        if (app && app.runSync) {
            app.runSync();
        }

        wx.showToast({
            title: '已记 ' + this.data.categoryName + ' ¥' + this.data.amountText,
            icon: 'none',
        });

        this.result = null;
        this.saving = false;
        this.setData({
            hasAmount: false,
            amountText: '0.00',
            note: '',
            statusText: '已记一笔，继续按住说话',
        });
    },
});
