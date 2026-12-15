function pad2(value) {
    return value < 10 ? '0' + value : String(value);
}

function todayStr() {
    const d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

function daysAgoStr(days) {
    const d = new Date();
    d.setDate(d.getDate() - days);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

function currentMonth() {
    return todayStr().slice(0, 7);
}

function monthOf(dateStr) {
    return String(dateStr || '').slice(0, 7);
}

function monthLabel(month) {
    const parts = String(month || '').split('-');
    if (parts.length < 2) {
        return '';
    }
    return parts[0] + '年' + Number(parts[1]) + '月';
}

function shortMonthLabel(month) {
    const parts = String(month || '').split('-');
    if (parts.length < 2) {
        return '';
    }
    return Number(parts[1]) + '月';
}

function shiftMonth(month, delta) {
    const parts = String(month || currentMonth()).split('-');
    const base = new Date(Number(parts[0]), Number(parts[1]) - 1 + delta, 1);
    return base.getFullYear() + '-' + pad2(base.getMonth() + 1);
}

function shiftDay(dateStr, delta) {
    const parts = String(dateStr || todayStr()).split('-');
    const base = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]) + delta);
    return base.getFullYear() + '-' + pad2(base.getMonth() + 1) + '-' + pad2(base.getDate());
}

function daysInMonth(month) {
    const parts = String(month).split('-');
    return new Date(Number(parts[0]), Number(parts[1]), 0).getDate();
}

function yearOf(dateStr) {
    return String(dateStr || '').slice(0, 4);
}

function formatMoney(cents) {
    const value = Number(cents) || 0;
    const negative = value < 0;
    const abs = Math.abs(value);
    const yuan = Math.floor(abs / 100);
    const fen = abs % 100;
    const yuanText = String(yuan).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (negative ? '-' : '') + yuanText + '.' + pad2(fen);
}

function parseAmountToCents(input) {
    const text = String(input === undefined || input === null ? '' : input).trim();
    if (!text) {
        return 0;
    }
    const value = parseFloat(text);
    if (isNaN(value) || value < 0) {
        return 0;
    }
    return Math.round(value * 100);
}

function amountInputFromCents(cents) {
    const value = Number(cents) || 0;
    if (value % 100 === 0) {
        return String(value / 100);
    }
    return (value / 100).toFixed(2);
}

function dateLabel(dateStr) {
    const parts = String(dateStr || '').split('-');
    if (parts.length < 3) {
        return dateStr || '';
    }
    const year = Number(parts[0]);
    const month = Number(parts[1]);
    const day = Number(parts[2]);
    const target = new Date(year, month - 1, day);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diff = Math.round((today.getTime() - target.getTime()) / 86400000);
    const weeks = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    if (diff === 0) {
        return '今天 · ' + month + '月' + day + '日';
    }
    if (diff === 1) {
        return '昨天 · ' + month + '月' + day + '日';
    }
    return month + '月' + day + '日 · ' + weeks[target.getDay()];
}

module.exports = {
    pad2: pad2,
    todayStr: todayStr,
    daysAgoStr: daysAgoStr,
    currentMonth: currentMonth,
    monthOf: monthOf,
    monthLabel: monthLabel,
    shortMonthLabel: shortMonthLabel,
    shiftMonth: shiftMonth,
    shiftDay: shiftDay,
    daysInMonth: daysInMonth,
    yearOf: yearOf,
    formatMoney: formatMoney,
    parseAmountToCents: parseAmountToCents,
    amountInputFromCents: amountInputFromCents,
    dateLabel: dateLabel,
};
