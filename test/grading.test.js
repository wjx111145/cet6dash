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

test('decline 例句中英双向均能识别涨跌译反，原句和同向改写仍可通过', () => {
  const entry = require('../seed-words').words.find(item => item.w === 'decline');
  const fixture = { sentence_cn: entry.sc, sentence_en: entry.se };
  for (const [mode, reference, original, equivalent, opposite] of [
    ['sentence_en2cn', entry.sc, '下降', '下跌', '上升'],
    ['sentence_cn2en', entry.se, 'declined', 'decreased', 'increased'],
  ]) {
    assert.ok(reference.includes(original));
    assert.equal(gradeAnswer(fixture, mode, reference).isCorrect, true);
    assert.equal(gradeAnswer(fixture, mode, reference.replace(original, equivalent)).isCorrect, true);
    const reversed = gradeAnswer(fixture, mode, reference.replace(original, opposite));
    assert.equal(reversed.isCorrect, false);
    assert.equal(reversed.partial, false);
  }
});

const { gradeTranslation } = require('../translation');
const delay = require('../seed-extra').words.find(entry => entry.w === 'delay');

test('释义接受同一英文词条的核验义项，保留词性边界与独立拼写', () => {
  assert.equal(gradeAnswer({ word: delay.w, definition_cn: delay.cn }, 'en2cn', '延误').isCorrect, true);
  assert.equal(gradeAnswer({ word: 'fundamental', definition_cn: '基本的，根本的' }, 'en2cn', '基础的').isCorrect, true);
  assert.equal(gradeAnswer({ word: 'discipline', definition_cn: '纪律；训练' }, 'en2cn', '学科').isCorrect, true);
  assert.equal(gradeAnswer({ word: 'organize', definition_cn: '组织' }, 'en2cn', '机构').isCorrect, false);
  assert.equal(gradeAnswer({ word: 'delay' }, 'cn2en', 'postpone').isCorrect, false);
});

test('同义句、因果换序和有明确施事者的主动被动转换可以自动判对', () => {
  for (const [reference, answer, english] of [
    [delay.sc, '天气不好，航班延误了。', false],
    ['会议被推迟了。', '会议延期了。', false],
    [delay.se, 'Because of poor weather, the flight was postponed.', true],
    [delay.se, 'Bad weather delayed the flight.', true],
    ['The plan was rejected by the council.', 'The council rejected the plan.', true],
    ['会议被推迟了。政府计划将碳排放减少50%。', '会议延期了。政府计划将碳排放减少百分之五十。', false],
    ['It fell to -20%.', 'It dropped to negative twenty percent.', true],
  ]) {
    assert.equal(gradeTranslation(reference, answer, english).isCorrect, true, answer);
  }
});

test('拒绝主客交换、漏译、反义、数量或单位错误，词面相似不自动给分', () => {
  for (const [reference, answer, english] of [
    ['小王帮助了小李。', '小李帮助了小王。', false],
    ['John helped Mary.', 'Mary helped John.', true],
    ['The flight was delayed due to bad weather.', 'The flight was delayed.', true],
    ['政府批准了这项计划。', '政府拒绝了这项计划。', false],
    ['政府计划将碳排放减少50%。', '政府计划将碳排放减少50。', false],
    ['从零下五度升到十度。', '从五度升到十度。', false],
    ['Its value increased sharply. The cost was eight million dollars.', 'Its value increased sharply.', true],
    ['John visited his sister.', '他探望了妹妹。', true],
  ]) {
    const grade = gradeTranslation(reference, answer, english);
    assert.equal(grade.isCorrect, false, answer);
    assert.equal(grade.needsReview, false, answer);
  }
});

test('无法确认的改写交给复核，包括几乎没有共同字词的合理译法', () => {
  for (const [reference, answer, english] of [
    [delay.sc, '受天气影响，这班飞机晚起飞了。', false],
    ['着火了！', '发生火灾。', false],
    ['He is quite wealthy.', 'The man has ample resources.', true],
    ['The teacher praised the child.', 'The teacher praised child.', true],
    ['会议已经结束。', '该场讨论现已告终。', false],
  ]) assert.equal(gradeTranslation(reference, answer, english).needsReview, true, answer);
  assert.equal(gradeAnswer({ word: 'evidence', definition_cn: '证据' }, 'en2cn', '佐证材料').needsReview, true);
});

test('同一数量的汉字、混合单位和小数百分比可以自动判对', () => {
  const allocate = require('../seed-extra').words.find(entry => entry.w === 'allocate');
  for (const amount of ['1000万', '1千万', '0.1亿', '10,000,000']) {
    const answer = allocate.sc.replace('一千万', amount);
    assert.equal(gradeTranslation(allocate.sc, answer, false).isCorrect, true, answer);
  }
  for (const [reference, answer, english] of [
    ['增长了百分之二点五。', '增长了2.5%。', false],
    ['增长了百分之2.50。', '增长了2.5%。', false],
    ['增长了百分之2.50.', '增长了2.5%。', false],
    ['增长了2.50%。', '增长了百分之二点五。', false],
    ['增长了1.25万公里。', '增长了一万两千五百公里。', false],
    ['It increased by 2.5%.', 'It increased by two point five percent.', true],
    ['It increased by 2.50%.', 'It increased by two point five zero per cent.', true],
    ['It cost 1,125,000 dollars.', 'It cost one point one two five million dollars.', true],
  ]) assert.equal(gradeTranslation(reference, answer, english).isCorrect, true, answer);
});

test('数字规范化仍保留不同数值、百分比、货币和计量单位的区别', () => {
  for (const [reference, answer, english] of [
    ['政府拨款一千万美元用于救灾。', '政府拨款100万美元用于救灾。', false],
    ['政府拨款一千万美元用于救灾。', '政府拨款1000万元用于救灾。', false],
    ['增长了百分之二点五。', '增长了百分之二点六。', false],
    ['增长了百分之二点五。', '增长了2.5。', false],
    ['距离为1.25万公里。', '距离为12500米。', false],
    ['It increased by 2.5%.', 'It increased by two point six percent.', true],
    ['It cost 1,125,000 dollars.', 'It cost one point one two five million euros.', true],
  ]) assert.equal(gradeTranslation(reference, answer, english).isCorrect, false, answer);
});
