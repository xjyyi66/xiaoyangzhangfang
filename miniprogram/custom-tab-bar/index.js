Component({
    data: {
        selected: 0,
        items: [
            { key: 'index', text: '明细', icon: '/assets/tab/detail.png', iconOn: '/assets/tab/detail-on.png', url: '/pages/index/index' },
            { key: 'stats', text: '统计', icon: '/assets/tab/stats.png', iconOn: '/assets/tab/stats-on.png', url: '/pages/stats/stats' },
            { key: 'voice', text: '快记', icon: '/assets/tab/voice.png', iconOn: '/assets/tab/voice-on.png', url: '/pages/voice/voice' },
            { key: 'profile', text: '我的', icon: '/assets/tab/mine.png', iconOn: '/assets/tab/mine-on.png', url: '/pages/profile/profile' },
        ],
    },

    methods: {
        switchTab(event) {
            const index = Number(event.currentTarget.dataset.index);
            const item = this.data.items[index];
            if (!item) {
                return;
            }
            this.setData({ selected: index });
            wx.switchTab({ url: item.url });
        },

        goRecord() {
            wx.navigateTo({ url: '/pages/record/record' });
        },
    },
});
