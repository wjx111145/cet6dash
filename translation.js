// Only the listed equivalents and grammatical rewrites can award an automatic
// pass. Lexical overlap helps route uncertain translations to review.
// Keep word-level aliases tied to their English headword. An overlapping
// Chinese sense of a different word does not license its other meanings.
const wordAliases = new Map([
  ['delay postpone', '延期 延后 推延 延误 延迟 推迟'],
  ['assess evaluate', '评估 评定 评价 评判'], ['estimate', '估算 估计'],
  ['forecast predict', '预测 预报 预估'], ['anticipate', '预料 预期'],
  ['distinguish differentiate', '区分 区别 辨别 分辨'], ['discern', '识别 辨认'],
  ['apparent obvious', '明显 显而易见'], ['appropriate suitable', '适当 恰当 合适 适宜'],
  ['fundamental basic', '基本 根本 基础'], ['duration', '时长 持续时长 持续时间'],
  ['annual', '每年 年度 一年一度'], ['category', '类别 类型 种类'],
  ['approach method', '方法 办法 方式'], ['component', '部件 构件 组成部分'],
  ['characteristic feature', '特征 特点 特性'], ['benefit', '好处 益处 裨益'],
  ['enormous immense', '巨大 庞大'], ['crucial vital', '关键 至关重要 极其重要'],
  ['verify confirm', '核实 证实 确认'], ['capacity ability', '能力 本领'],
  ['accumulate', '积累 积聚 累积'], ['adopt', '采用 采纳'],
  ['assist help aid', '帮助 协助 帮忙 援助'], ['appreciate', '感谢 感激'],
  ['suggest propose', '建议 提议'], ['provide supply', '提供 供给'],
  ['accomplish achieve', '完成 达成 实现'], ['approve agree', '同意 赞同'],
  ['advocate', '倡导 提倡'], ['maintain', '维持 保持 维护'],
  ['establish found', '建立 创立 设立'], ['purchase buy', '购买 买 买入'],
  ['increase', '增加 增长'], ['decline', '下降 下跌 衰退 拒绝 谢绝'],
  ['decrease', '减少 下降'], ['sufficient adequate', '足够 充足 充分'],
  ['necessary essential', '必要 必需 必不可少'], ['inevitable', '不可避免 难以避免'],
  ['rapid swift', '快速 迅速'], ['feasible', '可行 切实可行'],
  ['eliminate', '消除 排除 淘汰'], ['hesitate', '犹豫 迟疑'],
  ['implement', '实施 施行 执行'], ['modify alter', '改变 更改 修改'],
  ['encourage', '鼓励 鼓舞'], ['participate', '参与 参加'],
  ['replace substitute', '代替 替代 取代'], ['convey', '传达 传递'],
  ['convenient', '方便 便利'], ['prohibit ban', '禁止 严禁'],
  ['barrier obstacle', '障碍 阻碍 障碍物'], ['unique', '独特 特有'],
  ['controversy', '争议 争论'], ['commitment', '承诺 诺言'],
  ['elicit trigger', '引发 引起'], ['remove', '去除 移除'],
  ['advantage merit', '优点 长处 优势'], ['drawback disadvantage', '缺点 短处 弊端'],
  ['adapt', '适应 改编'],
  ['obtain acquire', '获得 取得 获取'], ['cooperate', '合作 协作 配合'],
  ['deficit', '赤字 亏空 逆差'], ['opportunity', '机会 机遇'],
].flatMap(([headwords, senses]) => headwords.split(' ').map(word => [word, senses.split(' ')])));

function lookupPattern(groups, english) {
  const aliases = new Map();
  for (const line of groups) {
    const [canonical, ...variants] = line.split('|');
    for (const variant of variants) aliases.set(variant, canonical);
  }
  const alternatives = [...aliases.keys()].sort((a, b) => b.length - a.length)
    .map(key => key.replace(/[.*+?^$()|[\]\\]/g, '\\$&')).join('|');
  const match = new RegExp(english ? '\\b(?:' + alternatives + ')\\b' : alternatives, 'gu');
  return text => text.replace(match, key => aliases.get(key));
}

const cnPhrases = lookupPattern([
  '天气恶劣|恶劣天气|坏天气|恶劣的天气|糟糕的天气|糟糕天气|天气糟糕|天气不好|天气很差|天气很糟',
  '延期|推迟|延迟|延后|延误|晚点', '因为|由于', '所以|因此|因而',
  '迅速|快速|飞快', '急剧|大幅度|大幅', '增长|上升|上涨', '减少|降低|下降|下跌',
  '维持|保持', '显著|明显', '十分|非常', '许多|很多|诸多', '目前|当前|现阶段',
  '缺乏|缺少|短缺', '充足|充裕|足够', '影响|影响到',
  '公司|企业', '创建|创办|创立', '支持|给予支持',
  '该国|这个国家|这个国度', '合作|协作', '数目|数量', '航班|班机',
  '项目|工程项目', '环境保护|环保', '薪水|工资|薪资', '开始|着手',
  '创新|革新', '改进|改善', '感谢|感激', '目的|意图',
  '解释|阐释', '禁止|严禁', '一起|一道',
], false);

const enPhrases = lookupPattern([
  'because of|due to|owing to|as a result of|on account of|as a consequence of',
  'because|given that', 'although|even though', 'in order to|so as to',
  'many|a large number of|a great number of|numerous', 'a lot of|lots of',
  'bad weather|adverse weather|poor weather|bad weather conditions|severe weather conditions',
  'delayed|postponed|put off', 'cancelled|canceled|called off',
  'constructed|built', 'purchased|bought', 'required|needed', 'assisted|helped',
  'quickly|rapidly|swiftly', 'sharply|steeply', 'currently|at present|at the moment',
  'companies|firms', 'company|firm', 'people|individuals', 'children|kids',
  'every year|each year|annually|yearly',
  'declined|decreased|fell|dropped', 'decreases|declines|falls', 'increased|rose',
  'increases|rises', 'before|prior to', 'after|subsequent to',
  "cannot|can't|can not", "did not|didn't", "does not|doesn't", "was not|wasn't",
  "were not|weren't", "is not|isn't", "are not|aren't", "will not|won't",
], true);

const cnDigit = '零一二三四五六七八九';
function chineseNumber(text) {
  const digits = text.replace(/两/g, '二').replace(/〇/g, '零');
  if (!/[十百千万亿]/u.test(digits)) return [...digits].map(x => cnDigit.indexOf(x)).join('');
  let value = 0, section = 0, digit = 0;
  for (const ch of digits) {
    if (cnDigit.includes(ch)) digit = cnDigit.indexOf(ch);
    else if (ch === '万' || ch === '亿') {
      value += (section + digit) * (ch === '万' ? 10000 : 100000000);
      section = digit = 0;
    } else {
      section += (digit || 1) * ({ 十: 10, 百: 100, 千: 1000 })[ch];
      digit = 0;
    }
  }
  return String(value + section + digit);
}

// Shift the decimal point using strings, not floating point multiplication.
function decimalQuantity(text, places = 0) {
  const [whole, fraction = ''] = text.split('.');
  const digits = whole + fraction;
  const split = whole.length + places;
  const integer = digits.slice(0, split).padEnd(split, '0').replace(/^0+(?=\d)/u, '');
  const remainder = digits.slice(split).replace(/0+$/u, '');
  return integer + (remainder ? '.' + remainder : '');
}

const cnScales = { 十: 1, 百: 2, 千: 3, 万: 4, 十万: 5, 百万: 6, 千万: 7, 亿: 8 };
const cnIntegerPattern = '[零〇一二两三四五六七八九十百千万亿]+';
const cnFractionPattern = '[零〇一二两三四五六七八九]+';
const cnScalePattern = '(?:[十百千]?万|[十百千亿])';
const cnQuantityPattern = '(?:\\d+(?:\\.\\d+)?' + cnScalePattern + '?|' +
  cnIntegerPattern + '(?:点' + cnFractionPattern + cnScalePattern + '?)?)';
// Match a complete numeral, not the suffix of an unsupported mixed expression.
const cnMeasurement = new RegExp('(?<![\\d零〇一二两三四五六七八九十百千万亿点.])(' +
  cnQuantityPattern + ')(?=年|月|天|周|小时|分钟|人|家|名|个|元|美元|次|倍|公里|公斤|岁|度)', 'gu');
const cnPercent = new RegExp('百分之(' + cnQuantityPattern +
  ')(?![\\d零〇一二两三四五六七八九十百千万亿点]|\\.\\d)', 'gu');

function chineseQuantity(text) {
  const arabic = text.match(/^(\d+(?:\.\d+)?)([十百千]?万|[十百千亿])?$/u);
  if (arabic) return decimalQuantity(arabic[1], cnScales[arabic[2]] || 0);
  const decimal = text.match(/^(.+)点([零〇一二两三四五六七八九]+)([十百千]?万|[十百千亿])?$/u);
  if (decimal) return decimalQuantity(chineseNumber(decimal[1]) + '.' +
    chineseNumber(decimal[2]), cnScales[decimal[3]] || 0);
  return chineseNumber(text);
}

const commonNumbers = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const tens = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const compoundNumber = new RegExp('\\b(' + tens.join('|') + ')(?:[- ](' + commonNumbers.slice(1, 10).join('|') + '))?\\b', 'gu');
function clean(text, english) {
  let value = text.normalize('NFKC').toLowerCase().replace(/[’‘]/gu, "'").replace(/−/gu, '-');
  value = value.replace(/(?<=\d),(?=\d{3}(?:\D|$))/gu, '');
  if (english) {
    value = enPhrases(value);
    value = value.replace(compoundNumber, (_, ten, one) => String(10 * (tens.indexOf(ten) + 2) + (one ? commonNumbers.indexOf(one) : 0)));
    value = value.replace(/\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)\b/gu,
      n => String(commonNumbers.indexOf(n)));
    // Number words are already digits; a spelled decimal's fractional
    // digits must be spoken individually and followed by a scale or percent.
    value = value.replace(/\b(\d+) point (\d(?: +\d)*)(?= +(?:percent|per cent|hundred|thousand|million|billion)\b)/gu,
      (_, whole, fraction) => whole + '.' + fraction.replace(/ /gu, ''));
    const scales = { hundred: 2, thousand: 3, million: 6, billion: 9 };
    value = value.replace(/\b(\d+(?:\.\d+)?) (hundred|thousand|million|billion)\b/gu,
      (_, digits, scale) => decimalQuantity(digits, scales[scale]));
    value = value.replace(/\b(?:roughly|about) (?=\d)/gu, 'approximately ');
    value = value.replace(/(\d+(?:\.\d+)?)\s*(?:(?:percent|per cent)\b|%)/gu, (_, n) => decimalQuantity(n) + '%');
    value = value.replace(/\b(?:minus|negative)\s+(?=\d)/gu, '-').replace(/\bpositive\s+(?=\d)/gu, '');
  } else {
    value = cnPhrases(value);
    // A numeral only becomes a quantity in a measuring/counting context.
    value = value.replace(cnPercent, (_, n) => chineseQuantity(n) + '%');
    value = value.replace(cnMeasurement, chineseQuantity);
    value = value.replace(/(\d+(?:\.\d+)?)\s*%/gu, (_, n) => decimalQuantity(n) + '%');
    value = value.replace(/(?:负|零下)(?=\d)/gu, '-').replace(/正(?=\d)/gu, '');
    value = value.replace(/被(延期|取消|推翻|禁止|撤销)/gu, '$1')
      .replace(/(?:已经|已)(?=延期|取消)/gu, '')
      .replace(/了(?=$|[，。！？,;.!?])/gu, '');
  }
  return value.trim();
}

function tokens(text, english) {
  const pattern = english
    ? /[a-z]+(?:'[a-z]+)*|-?\d+(?:\.\d+)?%?|[$€£¥<>]/gu
    : /\p{Script=Han}|[a-z]+|-?\d+(?:\.\d+)?%?|[$€£¥<>]/gu;
  return text.match(pattern) || [];
}

function sentenceForms(text, english) {
  const forms = [text];
  if (english) {
    // The agent in an explicit "by" phrase can safely be restored as subject.
    const passive = text.match(/^(.+?) (?:was|were) (delayed|cancelled|constructed|purchased|assisted|approved|rejected|signed|supported|selected) by (.+)$/u);
    if (passive) forms.push(passive[3] + ' ' + passive[2] + ' ' + passive[1]);
    const reasonLast = text.match(/^(.+?) because of (.+)$/u);
    if (reasonLast) {
      forms.push('because of ' + reasonLast[2] + ', ' + reasonLast[1]);
      const effect = reasonLast[1].match(/^(.+?) (?:was|were) (delayed|cancelled)$/u);
      if (effect) forms.push(reasonLast[2] + ' ' + effect[2] + ' ' + effect[1]);
    }
    const reasonFirst = text.match(/^because of (.+?)[,;]\s*(.+)$/u);
    if (reasonFirst) forms.push(reasonFirst[2] + ' because of ' + reasonFirst[1]);
  } else {
    const reason = text.match(/^(.+?)(?:因为|因)(.+?)而(.+)$/u);
    if (reason) {
      const [, subject, cause, effect] = reason;
      forms.push(cause + ',' + subject + effect, '因为' + cause + ',所以' + subject + effect,
        '因为' + cause + ',' + subject + effect);
    }
    const first = text.match(/^因为(.+?)[,，;；]\s*(?:所以)?(.+)$/u);
    if (first) forms.push(first[1] + ',' + first[2], '因为' + first[1] + ',所以' + first[2]);
    const passive = text.match(/^(.+?)被(.+?)(支持|帮助|击败|批评|表扬|批准|拒绝|选中)$/u);
    if (passive) forms.push(passive[2] + passive[3] + passive[1]);
  }
  return forms.map(form => tokens(form, english));
}

const opposites = [
  [/\b(?:increased|increase|increases|increasing|rise|rising)\b|增长|增加/u, /\b(?:declined|decline|decrease|declining|decreasing|decreases|falling)\b|减少/u],
  [/\b(?:agree|agreed|approve|approved|accept|accepted)\b|赞成|同意|接受|批准/u, /\b(?:disagree|disagreed|reject|rejected|oppose|opposed)\b|反对|拒绝|驳回/u],
  [/\bimports?\b|进口/u, /\bexports?\b|出口/u],
  [/\b(?:before|earlier)\b|之前|以前/u, /\b(?:after|later)\b|之后|以后/u],
  [/\b(?:more|higher|above)\b|高于|超过|大于/u, /\b(?:less|lower|below|fewer)\b|低于|少于|小于/u],
];
function wrong(reason) { return { isCorrect: false, partial: false, needsReview: false, reason }; }
function correct() { return { isCorrect: true, partial: false, needsReview: false }; }
function review(reason) { return { isCorrect: false, partial: false, needsReview: true, reason }; }

function swappedArguments(reference, attempt, english) {
  const action = english
    ? /\b(helped|helps|assisted|supports?|supported|criticized|defeated|thanked|praised|replaced|replaces|hired|taught|gave|chased|follows?|followed|loves?|sees?|saw|likes?|visited|visits?|hit|hits|bites?|bit|attacks?|attacked|called)\b/gu
    : /(?:帮助|支持|批评|击败|感谢|表扬|取代|雇用|聘请|追赶|跟随|喜欢|看见|看到|拜访|打|攻击|咬|爱)(?:了)?/gu;
  for (const match of reference.matchAll(action)) {
    const subject = reference.slice(0, match.index).trim();
    const object = reference.slice(match.index + match[0].length).trim();
    if (!subject || !object) continue;
    const gap = english ? ' ' : '';
    if (attempt === [object, match[0], subject].join(gap)) return true;
  }
  return false;
}

function orderedSubset(full, part) {
  let i = 0;
  for (const token of full) if (token === part[i]) i++;
  return i === part.length;
}

function compareSentence(reference, attempt, english) {
  const gap = english ? ' ' : '';
  const left = sentenceForms(reference, english), right = sentenceForms(attempt, english);
  const ref = left[0], ans = right[0];
  if ((english && !/[a-z]/u.test(attempt) && /[a-z]/u.test(reference)) ||
      (!english && !/\p{Script=Han}/u.test(attempt) && /\p{Script=Han}/u.test(reference))) {
    return wrong(english ? '请用英文作答。' : '请用中文作答。');
  }
  if (english && /\p{Script=Han}/u.test(attempt) && !/\p{Script=Han}/u.test(reference)) {
    return review('译文中同时出现了两种语言，请核对表达。');
  }
  if (!ans.length) return wrong('请写出译文。');
  const variants = new Set(left.map(form => form.join(' ')));
  if (right.some(form => variants.has(form.join(' ')))) return correct();
  const refText = ref.join(gap), ansText = ans.join(gap);
  const numbers = list => list.filter(t => /^-?\d/u.test(t)).join(' ');
  if (numbers(ref) && numbers(ans) && numbers(ref) !== numbers(ans)) return wrong('请核对数量、日期和百分比。');
  const negatives = /\b(?:no|not|never|without|cannot)\b|不是|不能|没有|(?:不|无|未)(?!仅|论|疑|数|来)/gu;
  const negCount = text => (text.match(negatives) || []).length;
  const shared = new Set(ans);
  const familiar = ref.filter(t => shared.has(t)).length >= ref.length * 0.7;
  if (familiar && negCount(refText) !== negCount(ansText)) return wrong('请核对原文中的肯定和否定。');
  for (const [positive, negative] of opposites) {
    const sign = text => Number(positive.test(text)) - Number(negative.test(text));
    if (sign(refText) * sign(ansText) === -1) return wrong('译文中有一处意思与原文相反。');
  }
  if (swappedArguments(refText, ansText, english)) return wrong('请核对是谁对谁做了这件事。');
  if (ans.length < ref.length && orderedSubset(ref, ans)) {
    // Dropping an article or an aspect particle isn't evidence of a missing fact.
    const optional = english ? /^(?:a|an|the)$/u : /^[的了地得啊呀呢]$/u;
    const mandatory = ref.filter(t => !optional.test(t));
    if (!orderedSubset(ans, mandatory)) return wrong('译文中漏了原文的信息。');
  }
  // Different wording can share no literal content. An unknown paraphrase must
  // not become a mistake solely because it has few words in common.
  return review('这份译文用了不同的表达，请对照原文和参考译文。');
}

function gradeTranslation(reference, answer, english) {
  if (typeof reference !== 'string' || typeof answer !== 'string') return wrong('请写出译文。');
  if (!/[\p{L}\p{N}]/u.test(answer) || /^(?:不知道|不会|乱写的|不懂|没有翻译|不知道怎么翻译|idk|i don'?t know|(?:asdf|qwerty)+)[\s.!?。！？]*$/iu.test(answer.trim())) {
    return wrong('请写出译文。');
  }
  const split = text => clean(text, english).split(/[。！？!?]+|(?<!\d)\.+|\.+(?!\d)/u)
    .map(s => s.trim()).filter(Boolean);
  const refs = split(reference), attempts = split(answer);
  if (!refs.length || !attempts.length) return wrong('请写出译文。');
  if (refs.length === attempts.length) {
    const results = refs.map((text, i) => compareSentence(text, attempts[i], english));
    const mismatch = results.find(r => !r.isCorrect && !r.needsReview);
    if (mismatch) return mismatch;
    return results.find(r => r.needsReview) || correct();
  }
  // A valid translation may split or join sentences.
  return compareSentence(refs.join(' '), attempts.join(' '), english);
}

module.exports = { gradeTranslation, wordAliases };
