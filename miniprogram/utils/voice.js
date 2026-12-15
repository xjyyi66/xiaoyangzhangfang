/**
 * 语音记账公共逻辑：录音 / 上传识别 / 文本解析
 * 记账页（手动记账里的麦克风）和快记页（独立语音页）共用。
 */

const api = require('./api.js');

let recorder = null;
let onStopHandler = null;
let onErrorHandler = null;

function ensureRecorder() {
    if (recorder) {
        return recorder;
    }
    recorder = wx.getRecorderManager();
    recorder.onStop(function (res) {
        if (onStopHandler) {
            onStopHandler(res && res.tempFilePath);
        }
    });
    recorder.onError(function () {
        if (onErrorHandler) {
            onErrorHandler();
        }
    });
    return recorder;
}

/**
 * 开始录音：16kHz 单声道 wav（阿里云一句话识别不支持 mp3）
 */
function start(options) {
    const opts = options || {};
    onStopHandler = opts.onStop || null;
    onErrorHandler = opts.onError || null;

    ensureRecorder().start({
        duration: 30000,
        sampleRate: 16000,
        numberOfChannels: 1,
        encodeBitRate: 48000,
        format: 'PCM',
    });
}

function stop() {
    if (recorder) {
        recorder.stop();
    }
}

/**
 * 上传录音并返回识别文字
 */
function recognize(tempFilePath) {
    if (!tempFilePath) {
        return Promise.reject({ code: 'no_audio' });
    }
    let buffer = null;
    try {
        buffer = wx.getFileSystemManager().readFileSync(tempFilePath);
    } catch (error) {
        return Promise.reject({ code: 'read_failed' });
    }
    return api.recognize(buffer);
}

const CN_DIGIT = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const CN_UNIT = { 十: 10, 百: 100, 千: 1000, 万: 10000 };

/**
 * 中文数字转数值：「十五」→15、「二十三」→23、「一百」→100
 */
function cnToNumber(text) {
    let total = 0;
    let section = 0;
    let number = 0;
    let hasValue = false;

    for (let i = 0; i < text.length; i += 1) {
        const ch = text.charAt(i);
        if (CN_DIGIT[ch] !== undefined) {
            number = CN_DIGIT[ch];
            hasValue = true;
        } else if (CN_UNIT[ch]) {
            const unit = CN_UNIT[ch];
            hasValue = true;
            if (unit === 10000) {
                section = (section + number) * unit;
                total += section;
                section = 0;
            } else {
                section += (number || 1) * unit;
            }
            number = 0;
        }
    }

    if (!hasValue) {
        return -1;
    }
    return total + section + number;
}

/**
 * 口语省略：「一百二」=120、「一千二」=1200、「二十五」=25
 */
function cnToNumberSmart(text) {
    const match = text.match(/^(.*[十百千])([一二三四五六七八九])$/);
    if (match) {
        const base = cnToNumber(match[1]);
        const lastUnit = match[1].replace(/[^十百千]/g, '').slice(-1);
        const unit = CN_UNIT[lastUnit];
        if (base >= 0 && unit) {
            return base + CN_DIGIT[match[2]] * (unit / 10);
        }
    }
    return cnToNumber(text);
}

/**
 * 中文金额：「五块」→500 分，「五块五」→550 分，「两块」→200 分，「五毛」→50 分
 */
function parseChineseAmount(source) {
    const match = source.match(/([零一二三四五六七八九十百千万两]+)(?:[块元圆])([零一二三四五六七八九])?(?:[毛角])?/);
    if (match) {
        const yuan = cnToNumberSmart(match[1]);
        if (yuan >= 0) {
            let cents = yuan * 100;
            if (match[2]) {
                cents += CN_DIGIT[match[2]] * 10;
            }
            return { cents: cents, matched: match[0] };
        }
    }

    // 句尾中文数字，如「打车二十五」
    const tail = source.match(/([零一二三四五六七八九十百千万两]{2,})$/);
    if (tail) {
        const value = cnToNumberSmart(tail[1]);
        if (value > 0) {
            return { cents: value * 100, matched: tail[0] };
        }
    }

    // 只有角：「五毛」「三毛」
    const jiao = source.match(/([一二三四五六七八九])[毛角]/);
    if (jiao) {
        return { cents: CN_DIGIT[jiao[1]] * 10, matched: jiao[0] };
    }

    return null;
}

/**
 * 把识别结果拆成金额（分）和备注
 * 支持「35」「35.5」「23块5」（23 元 5 角），以及「三十五」「五块五」等中文说法
 */
function parse(text) {
    const source = String(text || '').trim();
    const match = source.match(/(\d+)(?:\.(\d{1,2}))?(?:[块元](\d))?/);

    let cents = 0;
    let matchedText = '';

    if (match) {
        cents = parseInt(match[1], 10) * 100;
        if (match[2]) {
            cents += parseInt(match[2].length === 1 ? match[2] + '0' : match[2], 10);
        }
        if (match[3]) {
            cents += parseInt(match[3], 10) * 10;
        }
        matchedText = match[0];
    } else {
        const cn = parseChineseAmount(source);
        if (cn) {
            cents = cn.cents;
            matchedText = cn.matched;
        }
    }

    if (!cents) {
        return { amount: 0, note: source };
    }

    const note = source
        .replace(matchedText, ' ')
        .replace(/[元块圆钱毛角¥￥]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    return { amount: cents, note: note };
}

/**
 * 从一句话里猜支出分类，猜不到返回空串
 * 只返回调用方给的可选分类 id，避免猜到已被停用的分类
 */
const CATEGORY_WORDS = [
    { id: 'e_trans', words: ['打车', '滴滴', '地铁', '公交', '出租', '高铁', '火车', '机票', '加油', '停车', '车费', '机票'] },
    { id: 'e_veg', words: ['蔬菜', '青菜', '番茄', '土豆', '白菜', '菠菜', '黄瓜', '萝卜', '买菜'] },
    { id: 'e_fruit', words: ['水果', '苹果', '香蕉', '橙子', '西瓜', '葡萄', '草莓', '梨'] },
    {
        id: 'e_food',
        words: ['早饭', '午饭', '晚饭', '早餐', '午餐', '晚餐', '外卖', '奶茶', '咖啡', '火锅', '烧烤', '食堂', '零食', '吃饭', '夜宵', '快餐', '面', '米饭'],
    },
    { id: 'e_home', words: ['房租', '水费', '电费', '物业', '宽带', '燃气', '水电', '房贷'] },
    { id: 'e_med', words: ['药', '医院', '挂号', '体检', '门诊', '看病'] },
    { id: 'e_study', words: ['书', '课程', '学费', '培训', '考试', '网课'] },
    { id: 'e_fun', words: ['电影', '游戏', '门票', '演出', 'KTV', 'ktv', '唱歌', '娱乐'] },
    { id: 'e_daily', words: ['纸巾', '洗发', '洗衣', '日用', '清洁', '牙膏', '超市', '快递'] },
    { id: 'e_social', words: ['红包', '礼物', '请客', '份子', '随礼', '聚会'] },
    { id: 'e_shop', words: ['淘宝', '京东', '衣服', '鞋', '数码', '购物', '买单', '网购'] },
];

function guessCategoryId(text, availableIds) {
    const source = String(text || '');
    if (!source) {
        return '';
    }
    const available = availableIds || [];
    for (let i = 0; i < CATEGORY_WORDS.length; i += 1) {
        const entry = CATEGORY_WORDS[i];
        if (available.length && available.indexOf(entry.id) < 0) {
            continue;
        }
        for (let j = 0; j < entry.words.length; j += 1) {
            if (source.indexOf(entry.words[j]) >= 0) {
                return entry.id;
            }
        }
    }
    return '';
}

/**
 * 把接口错误翻译成人话
 */
function describeError(error) {
    if (!error) {
        return '识别失败，请重试';
    }
    if (error.code === 'network_error') {
        return '网络不通，请检查网络后重试';
    }
    if (error.code === 'read_failed' || error.code === 'no_audio') {
        return '录音读取失败，请重试';
    }
    if (error.body && error.body.error === 'asr_timeout') {
        return '识别超时，请再说一次';
    }
    if (error.status === 422) {
        return '没听清，请再说一次';
    }
    if (error.status === 504) {
        return '识别超时，请再说一次';
    }
    return '识别失败，请重试';
}

module.exports = {
    describeError: describeError,
    start: start,
    stop: stop,
    recognize: recognize,
    parse: parse,
    guessCategoryId: guessCategoryId,
};
