const test = require('node:test');
const assert = require('node:assert/strict');
const { gradeAnswer, normalizeMode } = require('../grading');

const word = {
  word: 'consequence', definition_cn: '结果，后果',
  sentence_en: 'Global warming has serious consequences for the planet.',
  sentence_cn: '全球变暖对地球有严重的后果。',
};

test('单词中译英按完整拼写判分，长词和旧段落错词能答对', () => {
  for (const mode of ['cn2en', 'passage']) {
    const grade = gradeAnswer(word, mode, '  CONSEQUENCE  ');
    assert.equal(grade.isCorrect, true);
    assert.equal(grade.correctAnswer, 'consequence');
    assert.equal(gradeAnswer(word, mode, word.sentence_en).isCorrect, false);
  }
  assert.equal(normalizeMode('passage'), 'cn2en');
});

test('拼词支持对调、缺字等近似提示，重复字母不能凑分', () => {
  for (const typo of ['consequnece', 'consequenxe', 'consequnce', 'consequennce']) {
    const grade = gradeAnswer(word, 'cn2en', typo);
    assert.equal(grade.isCorrect, false);
    assert.equal(grade.partial, true);
  }
  assert.equal(gradeAnswer(word, 'cn2en', 'eeeeeeeeeee').partial, false);
});

test('词库完整释义可任选，词义片段和相反意思不能算对', () => {
  for (const answer of ['结果', ' 后果。 ', '结果，后果']) {
    assert.equal(gradeAnswer(word, 'en2cn', answer).isCorrect, true);
  }
  for (const answer of ['果', '没有结果', '结果，年龄']) {
    assert.equal(gradeAnswer(word, 'en2cn', answer).isCorrect, false);
  }
  assert.equal(gradeAnswer({ definition_cn: '忍，忍受' }, 'en2cn', '忍').isCorrect, true);
});

test('两种句译题正确返回各自的参考句，英译中兼容旧题型', () => {
  for (const mode of ['sentence_en2cn', 'sentence']) {
    const grade = gradeAnswer(word, mode, '全球变暖，对地球有严重的后果！');
    assert.equal(grade.isCorrect, true);
    assert.equal(grade.correctAnswer, word.sentence_cn);
    assert.equal(gradeAnswer(word, mode, '后果').isCorrect, false);
  }
  assert.equal(normalizeMode('sentence'), 'sentence_en2cn');
  const grade = gradeAnswer(word, 'sentence_cn2en', word.sentence_en.toUpperCase());
  assert.equal(grade.isCorrect, true);
  assert.equal(grade.correctAnswer, word.sentence_en);
  assert.equal(gradeAnswer(word, 'sentence_cn2en', 'consequences').isCorrect, false);
});

test('句译不能仅凭长度或关键词前缀通过，数量、否定错误也不能获判正确', () => {
  const grade = gradeAnswer(word, 'sentence_cn2en', 'These conservative dogs really enjoy chasing after toys.');
  assert.equal(grade.isCorrect, false);
  assert.equal(grade.partial, false);
  assert.equal(gradeAnswer(word, 'sentence_en2cn', '全球变暖对地球没有严重的后果').isCorrect, false);
  assert.equal(gradeAnswer({ sentence_en: 'They have over 500 employees at the new plant.' },
    'sentence_cn2en', 'They have over 100 employees at the new plant.').isCorrect, false);
});

test('空答案、纯标点、未知题型和缺少例句均返回错误', () => {
  for (const answer of ['', '\t', '。？！', undefined, 2, {}]) {
    assert.ok(gradeAnswer(word, 'en2cn', answer).error);
  }
  assert.ok(gradeAnswer(word, 'mistakes', 'consequence').error);
  assert.ok(gradeAnswer({ sentence_cn: '' }, 'sentence_en2cn', '后果').error);
});
