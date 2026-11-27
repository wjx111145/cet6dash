const { gradeTranslation, wordAliases } = require('./translation');

const modes = new Map([
  ['en2cn', 'en2cn'],
  ['cn2en', 'cn2en'],
  ['sentence_en2cn', 'sentence_en2cn'],
  ['sentence_cn2en', 'sentence_cn2en'],
  ['sentence', 'sentence_en2cn'],
  ['passage', 'cn2en'],
]);

const referenceFields = {
  en2cn: 'definition_cn', cn2en: 'word',
  sentence_en2cn: 'sentence_cn', sentence_cn2en: 'sentence_en',
};

function normalizeMode(mode) {
  return modes.get(mode);
}

function normalizeText(text) {
  return text.normalize('NFKC').toLowerCase().trim();
}

function senses(text) {
  return normalizeText(text).split(/[,、;:。！？!?/]+/u)
    .map(sense => sense.trim().replace(/\s+/gu, ''))
    .filter(Boolean);
}

// Report a single insertion, deletion, substitution or adjacent transposition as close.
function nearSpelling(attempt, reference) {
  if (reference.length < 3 || Math.abs(attempt.length - reference.length) > 1) return false;
  let i = 0;
  while (i < attempt.length && attempt[i] === reference[i]) i++;
  if (attempt.length < reference.length) return attempt.slice(i) === reference.slice(i + 1);
  if (attempt.length > reference.length) return attempt.slice(i + 1) === reference.slice(i);
  if (attempt.slice(i + 1) === reference.slice(i + 1)) return true;
  return attempt[i] === reference[i + 1] && attempt[i + 1] === reference[i]
    && attempt.slice(i + 2) === reference.slice(i + 2);
}

// Preserve all attested senses for a headword appearing in several seed lists.
const seedSenses = new Map();
for (const entry of [...require('./seed-words').words, ...require('./seed-extra').words, ...require('./seed-hard-words').words]) {
  const headword = entry.w || entry[0];
  const entries = seedSenses.get(headword) || new Set();
  for (const sense of senses(entry.cn || entry[3])) {
    entries.add(sense);
  }
  seedSenses.set(headword, entries);
}

function gradeMeaning(word, answer) {
  const correctAnswer = word.definition_cn;
  const attested = [...senses(correctAnswer), ...(seedSenses.get(word.word) || [])];
  const adjective = /adj\./u.test(word.pos || '') || attested.some(s => s.length > 2 && s.endsWith('的'));
  const senseKey = text => adjective && text.length > 2 ? text.replace(/的$/u, '') : text;
  const accepted = new Set([...attested, ...(wordAliases.get(word.word) || [])].map(senseKey));
  const submitted = senses(answer).map(senseKey);
  const missing = submitted.filter(s => !accepted.has(s));
  if (submitted.length && !missing.length) return { correctAnswer, isCorrect: true, partial: false };
  const uncertain = missing.length > 0 && missing.every(s => /\p{Script=Han}/u.test(s)
    && !/^(?:的|不会|不知道|乱填|乱写)$/u.test(s)
    && ![...accepted].some(key => key.includes(s) || s === '不' + key || s === '没有' + key || s === '非' + key));
  return { correctAnswer, isCorrect: false, partial: uncertain || missing.length < submitted.length,
    needsReview: uncertain, reason: uncertain ? '词库尚未收录这个说法，请对照释义。' : '请核对单词的完整释义。' };
}

function gradeAnswer(word, mode, answer, assisted = false) {
  mode = normalizeMode(mode);
  if (!mode) return { error: '未知的题型' };
  const correctAnswer = word[referenceFields[mode]];
  if (!correctAnswer || !correctAnswer.trim()) return { error: '这道题缺少参考译文' };
  if (assisted) return { correctAnswer, isCorrect: false, partial: false };
  if (typeof answer !== 'string' || !/[\p{L}\p{N}]/u.test(answer)) {
    return { error: '请先输入答案' };
  }
  if (mode === 'en2cn') return gradeMeaning(word, answer);
  if (mode === 'cn2en') {
    const reference = normalizeText(correctAnswer);
    const attempt = normalizeText(answer).replace(/[.!?]+$/u, '').trimEnd();
    const isCorrect = attempt === reference;
    return { correctAnswer, isCorrect, partial: !isCorrect && nearSpelling(attempt, reference) };
  }

  return { correctAnswer, ...gradeTranslation(correctAnswer, answer, mode === 'sentence_cn2en') };
}

module.exports = { gradeAnswer, normalizeMode };
