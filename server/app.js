const express = require('express');
const fs = require('fs');
const path = require('path');

// 极简 .env 读取，避免多一个依赖
function loadEnv() {
    const file = path.join(__dirname, '.env');
    if (!fs.existsSync(file)) {
        return;
    }
    fs.readFileSync(file, 'utf8').split('\n').forEach(function (line) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.charAt(0) === '#') {
            return;
        }
        const idx = trimmed.indexOf('=');
        if (idx < 0) {
            return;
        }
        const key = trimmed.slice(0, idx).trim();
        const value = trimmed.slice(idx + 1).trim();
        if (key && process.env[key] === undefined) {
            process.env[key] = value;
        }
    });
}

loadEnv();

if (!process.env.JWT_SECRET) {
    console.error('缺少 JWT_SECRET，请在 .env 中配置');
    process.exit(1);
}
if (!process.env.WX_APPID || !process.env.WX_SECRET) {
    console.warn('警告：未配置 WX_APPID / WX_SECRET，登录接口将不可用');
}

const authRouter = require('./routes/auth');
const syncRouter = require('./routes/sync');
const asrRouter = require('./routes/asr');
const auth = require('./middleware/auth');

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', function (req, res) {
    res.json({ ok: true, time: new Date().toISOString() });
});

app.use('/api/auth', authRouter);
app.use('/api/sync', auth, syncRouter);

// 语音识别：请求体是原始音频二进制，单独挂载 raw 解析器
app.use(
    '/api/asr',
    auth,
    express.raw({ type: 'application/octet-stream', limit: '4mb' }),
    asrRouter
);

app.use(function (req, res) {
    res.status(404).json({ ok: false, error: 'not_found' });
});

app.use(function (error, req, res, next) {
    console.error('unhandled', error);
    res.status(500).json({ ok: false, error: 'server_error' });
});

const port = Number(process.env.PORT || 3000);
app.listen(port, '0.0.0.0', function () {
    console.log('小羊记账服务已启动：http://0.0.0.0:' + port);
});
