/**
 * 调试日志开关
 *
 * 开发和排查时把 ENABLED 改成 true，控制台会输出完整的同步过程；
 * 提审与发布版本保持 false，避免控制台刷屏。
 */

const ENABLED = false;

function log() {
    if (!ENABLED) {
        return;
    }
    console.log.apply(console, arguments);
}

function warn() {
    if (!ENABLED) {
        return;
    }
    console.warn.apply(console, arguments);
}

module.exports = {
    ENABLED: ENABLED,
    log: log,
    warn: warn,
};
