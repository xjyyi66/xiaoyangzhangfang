const express = require('express');
const jwt = require('jsonwebtoken');
const { findOrCreateUser } = require('../db');

const router = express.Router();

/**
 * POST /api/auth/login
 * body: { code }  —— 小程序 wx.login 拿到的 code
 * 服务端用 code 换 openid，session_key 只留在服务端，绝不下发
 */
router.post('/login', async function (req, res) {
    const code = req.body && req.body.code;
    if (!code) {
        res.status(400).json({ ok: false, error: 'missing_code' });
        return;
    }

    const appid = process.env.WX_APPID;
    const secret = process.env.WX_SECRET;
    if (!appid || !secret) {
        res.status(500).json({ ok: false, error: 'server_not_configured' });
        return;
    }

    const url =
        'https://api.weixin.qq.com/sns/jscode2session' +
        '?appid=' + encodeURIComponent(appid) +
        '&secret=' + encodeURIComponent(secret) +
        '&js_code=' + encodeURIComponent(code) +
        '&grant_type=authorization_code';

    try {
        const response = await fetch(url);
        const data = await response.json();

        if (!data.openid) {
            // 不要把微信的原始错误码抛给前端，只记录在服务端日志
            console.error('code2session failed', data);
            res.status(401).json({ ok: false, error: 'login_failed' });
            return;
        }

        const user = findOrCreateUser(data.openid);
        const token = jwt.sign(
            { uid: user.id, oid: data.openid },
            process.env.JWT_SECRET,
            { expiresIn: process.env.JWT_EXPIRES || '30d' }
        );

        res.json({ ok: true, token: token, userId: user.id });
    } catch (error) {
        console.error('login error', error);
        res.status(500).json({ ok: false, error: 'login_error' });
    }
});

module.exports = router;
