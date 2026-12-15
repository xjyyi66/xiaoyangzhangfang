const store = require('./utils/store.js');
const sync = require('./utils/sync.js');
const debug = require('./utils/debug.js');

App({
    globalData: {
        appName: '轻记账',
    },

    // 同步完成后通知页面刷新（页面订阅，避免各页面各自实现）
    syncListeners: [],

    onLaunch() {
        const migrated = store.init();
        store.generateRecurring();
        debug.log('[app] onLaunch 完成，迁移标记 =', migrated);
        if (migrated) {
            // 老数据刚补上时间戳，之前的水位不可信，清空后强制全量重推
            sync.resetCursor();
            debug.log('[app] 检测到数据迁移，已清空同步水位');
        }
        this.runSync();
    },

    onShow() {
        // 从后台切回前台时对齐一次（sync.js 内部有 8 秒节流）
        this.runSync();
    },

    onDataSynced(fn) {
        if (typeof fn === 'function' && this.syncListeners.indexOf(fn) < 0) {
            this.syncListeners.push(fn);
        }
    },

    offDataSynced(fn) {
        const index = this.syncListeners.indexOf(fn);
        if (index >= 0) {
            this.syncListeners.splice(index, 1);
        }
    },

    runSync() {
        const self = this;
        sync.syncNow().then(function (result) {
            if (result && result.changed) {
                self.syncListeners.forEach(function (fn) {
                    try {
                        fn();
                    } catch (error) {
                        debug.warn('同步后的页面刷新失败', error);
                    }
                });
            }
        });
    },
});
