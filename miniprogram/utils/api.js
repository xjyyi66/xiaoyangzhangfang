/**
 * 接口层：微信登录 + 带 token 的请求封装
 *
 * token 存在本地，过期（401）时清掉并重新登录一次。
 * 服务器地址只有一处，备案通过后改成 https 域名即可。
 */

// 正式域名（已备案 + HTTPS）
const BASE_URL = 'https://xiaoyangjizhang.xyz';
const KEY_TOKEN = 'ledger_token_v1';
const debug = require('./debug.js');

function getToken() {
    try {
        return wx.getStorageSync(KEY_TOKEN) || '';
    } catch (error) {
        return '';
    }
}

function setToken(token) {
    try {
        wx.setStorageSync(KEY_TOKEN, token);
    } catch (error) {
        // 存不下 token 不影响主流程，下次重新登录即可
    }
}

function clearToken() {
    try {
        wx.setStorageSync(KEY_TOKEN, '');
    } catch (error) {}
}

function request(path, options) {
    const opts = options || {};
    return new Promise(function (resolve, reject) {
        wx.request({
            url: BASE_URL + path,
            method: opts.method || 'GET',
            data: opts.data || {},
            timeout: 8000,
            header: {
                'content-type': 'application/json',
                Authorization: 'Bearer ' + getToken(),
            },
            success: function (res) {
                if (res.statusCode === 401) {
                    clearToken();
                    reject({ code: 'unauthorized' });
                    return;
                }
                const body = res.data;
                if (res.statusCode >= 200 && res.statusCode < 300 && body && body.ok) {
                    resolve(body);
                    return;
                }
                reject({ code: 'server_error', status: res.statusCode, body: body });
            },
            fail: function (error) {
                debug.warn('[api] 请求失败', path, error && error.errMsg);
                reject({ code: 'network_error', error: error });
            },
        });
    });
}

/**
 * 静默登录：wx.login → 服务器换 openid → 拿回自签 token
 */
function login() {
    return new Promise(function (resolve, reject) {
        wx.login({
            success: function (res) {
                if (!res.code) {
                    reject({ code: 'no_code' });
                    return;
                }
                request('/api/auth/login', {
                    method: 'POST',
                    data: { code: res.code },
                })
                    .then(function (data) {
                        setToken(data.token);
                        resolve(data);
                    })
                    .catch(reject);
            },
            fail: function (error) {
                reject({ code: 'wx_login_failed', error: error });
            },
        });
    });
}

function ensureLogin() {
    if (getToken()) {
        return Promise.resolve();
    }
    return login();
}

/**
 * 语音识别：把音频二进制发给服务器，服务器调阿里云返回文字
 * @param {ArrayBuffer} buffer 16kHz 单声道 wav
 * @returns {Promise<string>} 识别出的文字
 */
function recognize(buffer) {
    return ensureLogin().then(function () {
        return new Promise(function (resolve, reject) {
            wx.request({
                url: BASE_URL + '/api/asr',
                method: 'POST',
                data: buffer,
                timeout: 20000,
                header: {
                    'content-type': 'application/octet-stream',
                    Authorization: 'Bearer ' + getToken(),
                },
                success: function (res) {
                    const body = res.data;
                    if (res.statusCode === 200 && body && body.ok) {
                        resolve(String(body.text || '').trim());
                        return;
                    }
                    debug.warn('[api] 识别失败', res.statusCode, body);
                    reject({ code: 'recognize_failed', status: res.statusCode, body: body });
                },
                fail: function (error) {
                    debug.warn('[api] 识别请求失败', error && error.errMsg);
                    reject({ code: 'network_error', error: error });
                },
            });
        });
    });
}

module.exports = {
    BASE_URL: BASE_URL,
    request: request,
    login: login,
    ensureLogin: ensureLogin,
    getToken: getToken,
    clearToken: clearToken,
    recognize: recognize,
};
