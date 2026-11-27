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

function sentenceTokens(text, english) {
  const normalized = normalizeText(text).replace(/[’']/gu, "'");
  return english
    ? normalized.match(/[a-z]+(?:'[a-z]+)*|\d+(?:\.\d+)?/gu) || []
    : normalized.match(/\p{Script=Han}|[a-z]+|\d+(?:\.\d+)?/gu) || [];
}

// Dice overlap on adjacent pairs rewards phrases in context and clips repeated pairs.
function pairOverlap(attempt, reference) {
  if (attempt.length < 2 || reference.length < 2) return 0;
  const remaining = new Map();
  for (let i = 1; i < reference.length; i++) {
    const pair = reference[i - 1] + ' ' + reference[i];
    remaining.set(pair, (remaining.get(pair) || 0) + 1);
  }
  let matched = 0;
  for (let i = 1; i < attempt.length; i++) {
    const pair = attempt[i - 1] + ' ' + attempt[i];
    const count = remaining.get(pair) || 0;
    if (count > 0) {
      matched++;
      remaining.set(pair, count - 1);
    }
  }
  return 2 * matched / (attempt.length + reference.length - 2);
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
  if (mode === 'en2cn') {
    const acceptable = new Set(senses(correctAnswer));
    const submitted = senses(answer);
    const matches = submitted.filter(sense => acceptable.has(sense)).length;
    return { correctAnswer, isCorrect: matches > 0 && matches === submitted.length,
      partial: matches > 0 && matches < submitted.length };
  }
  if (mode === 'cn2en') {
    const reference = normalizeText(correctAnswer);
    const attempt = normalizeText(answer).replace(/[.!?]+$/u, '').trimEnd();
    const isCorrect = attempt === reference;
    return { correctAnswer, isCorrect, partial: !isCorrect && nearSpelling(attempt, reference) };
  }

  const english = mode === 'sentence_cn2en';
  const reference = sentenceTokens(correctAnswer, english);
  const attempt = sentenceTokens(answer, english);
  const exact = attempt.length > 0 && attempt.join(' ') === reference.join(' ');
  const overlap = pairOverlap(attempt, reference);
  // Negation and quantities may change a translation's meaning even at high overlap.
  const keyTokens = tokens => tokens.filter(token =>
    /^(?:\d|不$|未$|无$|没$|非$|勿$|no$|not$|never$|without$)|n't$/u.test(token)
  ).join(' ');
  const isCorrect = exact || (overlap >= 0.8 && keyTokens(attempt) === keyTokens(reference));
  return { correctAnswer, isCorrect, partial: !isCorrect && overlap >= 0.4 };
}

module.exports = { gradeAnswer, normalizeMode };
