const crypto = require('crypto');
const express = require('express');

const router = express.Router();

const NLS_REGION = 'cn-shanghai';

/**
 * 读 wav 头里的真实参数，用来判断录音格式是否符合接口要求
 */
function readWavInfo(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 44) {
        return null;
    }
    if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
        return { valid: false, reason: '不是 RIFF/WAVE 格式', head: buffer.slice(0, 12).toString('hex') };
    }
    const fmtIndex = buffer.indexOf('fmt ');
    const dataIndex = buffer.indexOf('data');
    if (fmtIndex < 0 || dataIndex < 0) {
        return { valid: false, reason: '缺少 fmt 或 data 块' };
    }
    return {
        valid: true,
        channels: buffer.readUInt16LE(fmtIndex + 10),
        sampleRate: buffer.readUInt32LE(fmtIndex + 12),
        bitsPerSample: buffer.readUInt16LE(fmtIndex + 22),
        dataSize: buffer.readUInt32LE(dataIndex + 4),
        durationSec: +(buffer.readUInt32LE(dataIndex + 4) / (buffer.readUInt32LE(fmtIndex + 12) * buffer.readUInt16LE(fmtIndex + 10) * (buffer.readUInt16LE(fmtIndex + 22) / 8))).toFixed(2),
    };
}

// Node 的 fetch 默认没有超时，对面不响应会一直挂着
async function fetchWithTimeout(url, options, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(function () {
        controller.abort();
    }, timeoutMs);
    try {
        const opts = Object.assign({}, options || {}, { signal: controller.signal });
        return await fetch(url, opts);
    } finally {
        clearTimeout(timer);
    }
}
const TOKEN_URL = 'https://nls-meta.cn-shanghai.aliyuncs.com/';
const ASR_URL = 'https://nls-gateway-cn-shanghai.aliyuncs.com/stream/v1/asr';

// Token 有效期 24 小时，这里缓存到过期前 10 分钟
let cached = { token: '', expireAt: 0 };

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
    const stringToSign = 'GET&%2F&' + percentEncode(canonical);
    return crypto
        .createHmac('sha1', secret + '&')
        .update(stringToSign)
        .digest('base64');
}

async function fetchToken() {
    const id = process.env.ALI_AK_ID;
    const secret = process.env.ALI_AK_SECRET;
    if (!id || !secret) {
        throw new Error('missing_access_key');
    }

    const params = {
        AccessKeyId: id,
        Action: 'CreateToken',
        Format: 'JSON',
        RegionId: NLS_REGION,
        SignatureMethod: 'HMAC-SHA1',
        SignatureNonce: crypto.randomUUID(),
        SignatureVersion: '1.0',
        Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
        Version: '2019-02-28',
    };
    params.Signature = signRpc(params, secret);

    const query = Object.keys(params)
        .map(function (key) {
            return encodeURIComponent(key) + '=' + encodeURIComponent(params[key]);
        })
        .join('&');

    const response = await fetchWithTimeout(TOKEN_URL + '?' + query, {}, 8000);
    const data = await response.json();

    if (!data.Token || !data.Token.Id) {
        throw new Error('token_failed:' + JSON.stringify(data).slice(0, 200));
    }

    return { token: data.Token.Id, expireAt: data.Token.ExpireTime * 1000 };
}

async function getToken() {
    const now = Date.now();
    if (cached.token && cached.expireAt - now > 10 * 60 * 1000) {
        return cached.token;
    }
    const fresh = await fetchToken();
    cached = fresh;
    return fresh.token;
}

/**
 * POST /api/asr
 * body: 原始音频二进制（wav / pcm，16kHz 单声道）
 * 返回: { ok: true, text: '识别结果' }
 */
router.post('/', async function (req, res) {
    const appkey = process.env.NLS_APPKEY;
    if (!appkey) {
        res.status(500).json({ ok: false, error: 'not_configured' });
        return;
    }
    if (!Buffer.isBuffer(req.body) || !req.body.length) {
        res.status(400).json({ ok: false, error: 'empty_audio' });
        return;
    }

    try {
        // 优先按 wav 头判断；没有头就当作 16k/16bit/单声道裸 PCM
        const info = readWavInfo(req.body);
        let audioFormat;
        let rate;
        let seconds;

        if (info && info.valid) {
            audioFormat = 'wav';
            rate = info.sampleRate === 8000 ? 8000 : 16000;
            seconds = info.durationSec;
            console.log(
                '[asr] wav ' + Math.round(req.body.length / 1024) + ' KB' +
                ' | ' + info.sampleRate + 'Hz ' + info.bitsPerSample + 'bit ' + info.channels + '声道' +
                ' 时长' + info.durationSec + 's'
            );
        } else {
            audioFormat = 'pcm';
            rate = 16000;
            seconds = +(req.body.length / (16000 * 2)).toFixed(2);
            console.log(
                '[asr] pcm ' + Math.round(req.body.length / 1024) + ' KB' +
                ' | 按 16kHz/16bit/单声道 推算时长' + seconds + 's' +
                (info && info.reason ? '（原判读：' + info.reason + '）' : '')
            );
        }

        if (seconds < 0.4) {
            console.error('[asr] 音频过短', seconds + 's');
            res.status(422).json({ ok: false, error: 'too_short', detail: '录音只有 ' + seconds + ' 秒' });
            return;
        }

        const token = await getToken();
        const url =
            ASR_URL +
            '?appkey=' + encodeURIComponent(appkey) +
            '&format=' + audioFormat +
            '&sample_rate=' + rate +
            '&enable_punctuation_prediction=true' +
            '&enable_inverse_text_normalization=true';

        const startedAt = Date.now();

        const response = await fetchWithTimeout(
            url,
            {
                method: 'POST',
                headers: {
                    'X-NLS-Token': token,
                    'Content-Type': 'application/octet-stream',
                },
                body: req.body,
            },
            12000
        );

        const data = await response.json();
        console.log(
            '[asr] status=' + data.status +
            ' 耗时=' + (Date.now() - startedAt) + 'ms' +
            ' message=' + (data.message || 'ok')
        );

        if (data.status !== 20000000 || !data.result) {
            res.status(422).json({
                ok: false,
                error: 'recognize_failed',
                detail: data.message || String(data.status),
                audio: { format: audioFormat, sampleRate: rate, duration: seconds },
            });
            return;
        }

        res.json({ ok: true, text: String(data.result).trim() });
    } catch (error) {
        const isTimeout = error && (error.name === 'AbortError' || error.code === 'ABORT_ERR');
        console.error('[asr] error', isTimeout ? '请求阿里云超时' : error.message);
        res.status(isTimeout ? 504 : 500).json({
            ok: false,
            error: isTimeout ? 'asr_timeout' : 'asr_error',
            detail: error.message,
        });
    }
});

module.exports = router;
