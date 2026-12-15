/**
 * 语音识别链路自检（在服务器上直接跑，不经过小程序）
 *
 * 用法：cd /opt/ledger-server && node test-asr.js
 *
 * 会依次验证：
 *   1. .env 配置是否读到
 *   2. AccessKey 能否换到 NLS Token
 *   3. 一段 1 秒静音 wav 能否被一句话识别接口接收
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// 读取 .env
const envFile = path.join(__dirname, '.env');
if (!fs.existsSync(envFile)) {
    console.error('找不到 .env');
    process.exit(1);
}
fs.readFileSync(envFile, 'utf8').split('\n').forEach(function (line) {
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

const AK_ID = process.env.ALI_AK_ID;
const AK_SECRET = process.env.ALI_AK_SECRET;
const APPKEY = process.env.NLS_APPKEY;

console.log('=== 1. 配置检查 ===');
console.log('ALI_AK_ID   :', AK_ID ? AK_ID.slice(0, 6) + '****' + AK_ID.slice(-4) + '（长度 ' + AK_ID.length + '）' : '❌ 未配置');
console.log('ALI_AK_SECRET:', AK_SECRET ? '已配置，长度 ' + AK_SECRET.length : '❌ 未配置');
console.log('NLS_APPKEY  :', APPKEY || '❌ 未配置');

if (!AK_ID || !AK_SECRET || !APPKEY) {
    console.log('\n配置不全，先补齐 .env 再跑。');
    process.exit(1);
}

function percentEncode(value) {
    return encodeURIComponent(String(value))
        .replace(/\+/g, '%20')
        .replace(/\*/g, '%2A')
        .replace(/%7E/g, '~');
}

function signRpc(params, secret) {
    const sorted = Object.keys(params).sort();
    const canonical = sorted
        .map(function (key) {
            return percentEncode(key) + '=' + percentEncode(params[key]);
        })
        .join('&');
    return crypto
        .createHmac('sha1', secret + '&')
        .update('GET&%2F&' + percentEncode(canonical))
        .digest('base64');
}

async function createToken() {
    const params = {
        AccessKeyId: AK_ID,
        Action: 'CreateToken',
        Format: 'JSON',
        RegionId: 'cn-shanghai',
        SignatureMethod: 'HMAC-SHA1',
        SignatureNonce: crypto.randomUUID(),
        SignatureVersion: '1.0',
        Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
        Version: '2019-02-28',
    };
    params.Signature = signRpc(params, AK_SECRET);

    const query = Object.keys(params)
        .map(function (k) {
            return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]);
        })
        .join('&');

    const res = await fetch('https://nls-meta.cn-shanghai.aliyuncs.com/?' + query);
    const text = await res.text();
    return { status: res.status, body: text };
}

// 生成 1 秒静音 wav（16kHz / 16bit / 单声道）
function makeSilentWav(seconds) {
    const sampleRate = 16000;
    const numSamples = sampleRate * seconds;
    const dataSize = numSamples * 2;
    const buffer = Buffer.alloc(44 + dataSize);

    buffer.write('RIFF', 0);
    buffer.writeUInt32LE(36 + dataSize, 4);
    buffer.write('WAVE', 8);
    buffer.write('fmt ', 12);
    buffer.writeUInt32LE(16, 16);
    buffer.writeUInt16LE(1, 20);
    buffer.writeUInt16LE(1, 22);
    buffer.writeUInt32LE(sampleRate, 24);
    buffer.writeUInt32LE(sampleRate * 2, 28);
    buffer.writeUInt16LE(2, 32);
    buffer.writeUInt16LE(16, 34);
    buffer.write('data', 36);
    buffer.writeUInt32LE(dataSize, 40);
    return buffer;
}

(async function main() {
    console.log('\n=== 2. 获取 NLS Token ===');
    try {
        const result = await createToken();
        console.log('HTTP 状态:', result.status);
        let parsed = null;
        try {
            parsed = JSON.parse(result.body);
        } catch (e) {}
        if (parsed && parsed.Token && parsed.Token.Id) {
            console.log('✅ Token 获取成功');
            console.log('   Token 长度:', parsed.Token.Id.length);
            console.log('   过期时间戳:', parsed.Token.ExpireTime, '（', new Date(parsed.Token.ExpireTime * 1000).toLocaleString('zh-CN'), '）');
            await testAsr(parsed.Token.Id);
        } else {
            console.log('❌ Token 获取失败，原始返回：');
            console.log(result.body.slice(0, 400));
        }
    } catch (error) {
        console.log('❌ 请求异常:', error.message);
    }
})();

async function testAsr(token) {
    console.log('\n=== 3. 调用一句话识别（1 秒静音 wav）===');
    const audio = makeSilentWav(1);
    console.log('音频大小:', Math.round(audio.length / 1024), 'KB');

    const url =
        'https://nls-gateway-cn-shanghai.aliyuncs.com/stream/v1/asr' +
        '?appkey=' + encodeURIComponent(APPKEY) +
        '&format=wav&sample_rate=16000' +
        '&enable_punctuation_prediction=true' +
        '&enable_inverse_text_normalization=true';

    const startedAt = Date.now();
    try {
        const res = await fetch(url, {
            method: 'POST',
            headers: {
                'X-NLS-Token': token,
                'Content-Type': 'application/octet-stream',
            },
            body: audio,
        });
        const text = await res.text();
        console.log('HTTP 状态:', res.status, '| 耗时:', Date.now() - startedAt, 'ms');
        console.log('返回内容:', text.slice(0, 400));
        console.log('');
        console.log('判读：');
        console.log('  status 20000000            → 接口通了（静音识别为空是正常的）');
        console.log('  status 40000001 / 鉴权错误  → Token 与 Appkey 不匹配');
        console.log('  status 40000002 / 参数错误  → 格式或采样率不对');
        console.log('  41010104 / 模型不支持       → 项目模型需换成「通用」');
    } catch (error) {
        console.log('❌ 请求异常:', error.message);
    }
}
