const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const initSqlJs = require('sql.js');

const root = path.resolve(__dirname, '..');

// Keep data.db inside a disposable copy. Only the installed packages are shared.
async function startServer(directory, envFile = false) {
  const env = { ...process.env, NODE_PATH: path.join(root, 'node_modules'),
    PORT: '0', DATABASE_URL: '', JWT_SECRET: 'test-only-learning-key' };
  if (envFile) {
    delete env.PORT;
    delete env.STATS_TZ_OFFSET_MINUTES;
    env.CORS_ORIGIN = 'https://process.example';
  }
  const child = spawn(process.execPath, ['server.js'], {
    cwd: directory,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const stopped = once(child, 'close');
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await stopped;
  };
  let log = '';
  let timer;
  try {
    const url = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('启动超时\n' + log)), 30000);
      child.stderr.on('data', data => { log += data; });
      child.stdout.on('data', data => {
        log += data;
        const match = log.match(/https?:\/\/localhost:(\d+)/);
        if (match && Number(match[1]) > 0) resolve('http://127.0.0.1:' + match[1]);
      });
      stopped.then(() => reject(new Error('服务已退出\n' + log)), reject);
    });
    return { url, stop };
  } catch (err) {
    await stop();
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function practiceServer(t, envFile = false) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'cet6dash-learning-'));
  let server;
  t.after(async () => {
    try { if (server) await server.stop(); }
    finally { await fs.rm(directory, { recursive: true, force: true }); }
  });
  for (const name of await fs.readdir(root)) {
    if (name.endsWith('.js')) await fs.copyFile(path.join(root, name), path.join(directory, name));
  }
  if (envFile) await fs.writeFile(path.join(directory, '.env'),
    'PORT=0\nSTATS_TZ_OFFSET_MINUTES=-720\nCORS_ORIGIN=https://file.example\nDATABASE_URL=unused-test-url\n');
  async function start() { server = await startServer(directory, envFile); }
  async function stop() {
    await server.stop();
    server = null;
  }
  await start();
  let token;
  async function request(route, body, status = 200) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    const response = await fetch(server.url + route, {
      method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    const text = await response.text();
    assert.equal(response.status, status, route + ': ' + text);
    return JSON.parse(text);
  }
  const credentials = { username: 'learning-test', password: 'learning-test-password' };
  token = (await request('/api/auth/register', credentials)).token;
  assert.ok(token);
  return { request, start, stop, url: server.url, dbFile: path.join(directory, 'data.db') };
}

test('SQLite 实际练习、错词重练、到期排序及重启后的进度', async t => {
  const { request, start, stop, dbFile } = await practiceServer(t);
  const stats = () => request('/api/stats');
  const answerWord = (id, mode, answer, status) =>
    request('/api/words/answer', { word_id: id, mode, answer }, status);
  const user = await request('/api/auth/me');
  const SQL = await initSqlJs();
  // Read the seeded fixture from the server's snapshot; challenge ordering is randomized.
  const snapshot = new SQL.Database(await fs.readFile(dbFile));
  let words;
  try {
    words = snapshot.exec(
      "SELECT MIN(id), word, sentence_en, sentence_cn FROM words WHERE word IN ('absorb','consequence') GROUP BY word ORDER BY word"
    )[0].values;
  } finally { snapshot.close(); }
  assert.equal(words.length, 2);
  const [[sentenceId, , english, chinese], [longId, longWord]] = words;

  assert.equal((await answerWord(longId, 'cn2en', longWord)).isCorrect, true);
  await answerWord(longId, 'en2cn', '  ', 400);
  assert.equal((await answerWord(longId, 'en2cn', '果')).isCorrect, false);
  const [mistake] = await request('/api/words/challenge?mode=mistakes&count=1');
  assert.equal(mistake.id, longId);
  assert.equal(mistake.mistake_mode, 'en2cn');
  assert.equal(mistake.correct_count, 1);
  assert.equal(mistake.wrong_count, 1);
  assert.equal((await stats()).accuracy, 50);
  assert.equal((await answerWord(mistake.id, mistake.mistake_mode, '后果')).isCorrect, true);
  for (let i = 0; i < 2; i++) await answerWord(longId, 'cn2en', longWord);
  assert.equal((await stats()).mastered, 1);

  const cnGrade = await answerWord(sentenceId, 'sentence_en2cn', chinese);
  assert.equal(cnGrade.isCorrect, true);
  assert.equal(cnGrade.correctAnswer, chinese);
  const enGrade = await answerWord(sentenceId, 'sentence_cn2en', english);
  assert.equal(enGrade.isCorrect, true);
  assert.equal(enGrade.correctAnswer, english);
  const beforePassage = await stats();
  assert.equal(beforePassage.dueReview, 0);
  const [passage] = await request('/api/passages/challenge?count=1');
  const passageGrade = await request('/api/passages/answer', {
    passage_id: passage.id, direction: 'cn2en', answer: passage.passage_en,
  });
  assert.equal(passageGrade.score, 100);
  const exactChinese = await request('/api/passages/answer', {
    passage_id: passage.id, direction: 'en2cn', answer: passage.passage_cn,
  });
  assert.equal(exactChinese.score, 100);
  assert.equal((await stats()).mistakes, beforePassage.mistakes);
  const afterPassage = await stats();
  assert.equal(afterPassage.todayDone, beforePassage.todayDone + 1);
  assert.equal(afterPassage.mastered, beforePassage.mastered);
  assert.equal(afterPassage.accuracy, beforePassage.accuracy);
  await stop();

  // Bring both deadlines into the past without waiting days for the clock.
  const db = new SQL.Database(await fs.readFile(dbFile));
  try {
    const result = db.exec('SELECT correct_count + wrong_count FROM passage_progress WHERE user_id = ? AND passage_id = ?',
      [user.id, passage.id]);
    assert.deepEqual(result[0].values, [[2]]);
    db.run("UPDATE progress SET next_review = '2000-01-01 00:00:00' WHERE user_id = ?", [user.id]);
    await fs.writeFile(dbFile, db.export());
  } finally { db.close(); }
  await start();
  const restored = await stats();
  assert.equal(restored.mastered, 1);
  assert.equal(restored.dueReview, 1);
  assert.equal(restored.todayDone, afterPassage.todayDone);
  const [due] = await request('/api/words/challenge?mode=cn2en&count=1');
  assert.equal(due.id, sentenceId);
  assert.equal((await answerWord(due.id, 'cn2en', due.word)).isCorrect, true);
  assert.equal((await stats()).dueReview, 0);
});

test('同义、错译与待核对的译文分别记账，复核重试只保存一次', async t => {
  const { request, start, stop, dbFile } = await practiceServer(t);
  const stats = () => request('/api/stats');
  const [delay] = (await request('/api/sentences/challenge?count=1000')).filter(w => w.word === 'delay');
  assert.ok(delay);
  const sentence = { word_id: delay.id, mode: 'sentence_en2cn' };
  const submit = data => request('/api/words/answer', { ...sentence, ...data });
  const synonym = await submit({ answer: '天气不好，航班延误了。' });
  assert.equal(synonym.isCorrect, true);
  const before = await stats();
  const candidate = { answer: '受天气影响，这班飞机晚起飞了。', attempt_id: 'review-sentence' };
  assert.equal((await submit(candidate)).needsReview, true);
  assert.deepEqual(await stats(), before);
  const confirmed = await submit({ ...candidate, review_decision: 'incorrect' });
  assert.equal(confirmed.reviewed, true);
  assert.equal(confirmed.isCorrect, false);
  assert.deepEqual(await submit({ ...candidate, review_decision: 'incorrect' }), confirmed);
  assert.equal((await stats()).accuracy, 50);

  await stop();
  const SQL = await initSqlJs();
  const db = new SQL.Database(await fs.readFile(dbFile));
  let passageId;
  try {
    db.run('INSERT INTO passages (title, passage_en, passage_cn) VALUES (?, ?, ?)',
      ['机场通知', delay.sentence_en, delay.sentence_cn]);
    passageId = db.exec('SELECT last_insert_rowid()')[0].values[0][0];
    await fs.writeFile(dbFile, db.export());
  } finally { db.close(); }
  await start();
  const passage = { passage_id: passageId, direction: 'en2cn', answer: candidate.answer, attempt_id: 'review-passage' };
  const response = await request('/api/passages/answer', passage);
  assert.equal(response.needsReview, true);
  const today = (await stats()).todayDone;
  const resolvePassage = () => request('/api/passages/answer', { ...passage, review_decision: 'equivalent' });
  const [one, two] = await Promise.all([resolvePassage(), resolvePassage()]);
  assert.deepEqual(one, two);
  assert.equal(one.isCorrect, true);
  assert.equal((await stats()).todayDone, today + 1);
  await request('/api/words/answer', { word_id: delay.id, mode: 'cn2en',
    answer: 'dleay', review_decision: 'equivalent' }, 400);
});

test('旧数据库可继续练习，不会和查看答案不涨掌握度，同次提交可以并发重试', async t => {
  const { request, start, stop, dbFile } = await practiceServer(t);
  const submit = (payload, status) => request('/api/words/answer', payload, status);
  const stats = () => request('/api/stats');
  const [word] = await request('/api/sentences/challenge?count=1');
  const correct = { word_id: word.id, mode: 'cn2en', answer: word.word };
  await submit(correct); // Existing clients omit outcome and attempt_id.
  await stop();
  const SQL = await initSqlJs();
  const legacy = new SQL.Database(await fs.readFile(dbFile));
  try {
    legacy.run('DROP TABLE word_attempts');
    await fs.writeFile(dbFile, legacy.export());
  } finally { legacy.close(); }
  await start();
  assert.equal((await stats()).maxStreak, 1);

  const unknown = { word_id: word.id, mode: 'cn2en', outcome: 'unknown', attempt_id: 'unknown-1' };
  const results = await Promise.all([submit(unknown), submit(unknown), submit(unknown)]);
  assert.deepEqual(results[0], results[1]);
  assert.deepEqual(results[0], results[2]);
  assert.equal(results[0].assisted, true);
  assert.equal(results[0].isCorrect, false);
  assert.equal(results[0].correctAnswer, word.word);
  assert.equal(results[0].word.sentence_cn, word.sentence_cn);
  const first = await stats();
  assert.equal(first.todayDone, 1);
  assert.equal(first.accuracy, 100);
  assert.equal(first.maxStreak, 0);
  assert.equal(first.wrongWords[0].times, 1);

  const revealed = { word_id: word.id, mode: 'sentence_en2cn', answer: word.sentence_cn,
    outcome: 'revealed', attempt_id: 'revealed-1' };
  const viewed = await submit(revealed);
  assert.equal(viewed.isCorrect, false);
  assert.equal(viewed.correctAnswer, word.sentence_cn);
  assert.equal(viewed.assisted, true);
  const conflict = await submit({ ...revealed, attempt_id: unknown.attempt_id }, 409);
  assert.deepEqual(conflict.recorded, results[0]);
  assert.equal(conflict.recorded.word_id, word.id);
  assert.equal(conflict.recorded.mode, 'cn2en');
  await submit({ ...unknown, outcome: 'invalid' }, 400);
  await submit({ ...unknown, attempt_id: '' }, 400);
  const retry = { ...correct, attempt_id: 'independent-1' };
  await Promise.all([submit(retry), submit(retry)]);
  const [record] = await request('/api/words/challenge?mode=mistakes&count=1');
  assert.equal(record.correct_count, 2);
  assert.equal(record.wrong_count, 0);
  assert.equal(record.streak, 1);
  assert.equal(record.mistake_mode, 'sentence_en2cn');
  const beforeRestart = await stats();
  assert.equal(beforeRestart.wrongWords[0].times, 2);
  await stop();
  await start();
  assert.deepEqual(await submit(unknown), results[0]);
  assert.deepEqual(await stats(), beforeRestart);
});

test('参数校验、注册边界与提示接口回归检查', async t => {
  const { request } = await practiceServer(t);

  await request('/api/sentences/challenge?count=abc', undefined, 400);
  await request('/api/passages/challenge?count=-1', undefined, 400);
  await request('/api/words/challenge?count=1001', undefined, 400);

  await request('/api/auth/register', { username: 'short-pw', password: '12' }, 400);
  await request('/api/auth/register', { username: '   ', password: 'valid-password' }, 400);
  await request('/api/auth/register', { username: 'a'.repeat(33), password: 'valid-password' }, 400);

  const [word] = await request('/api/words/challenge?count=1');
  const hints = await request(`/api/words/${word.id}/hints`);
  for (const key of ['level1', 'level2', 'level3', 'level4']) {
    assert.equal(typeof hints[key], 'string', key);
  }
});

test('混合数字量级的种子例句通过作答接口且正确记账', async t => {
  const { request } = await practiceServer(t);
  const [allocate] = (await request('/api/sentences/challenge?count=1000')).filter(w => w.word === 'allocate');
  assert.ok(allocate);
  const submit = answer => request('/api/words/answer', {
    word_id: allocate.id, mode: 'sentence_en2cn', answer,
  });
  const correct = await submit('政府拨款1000万美元用于救灾。');
  assert.equal(correct.isCorrect, true);
  assert.equal(correct.needsReview, false);
  const wrong = await submit('政府拨款100万美元用于救灾。');
  assert.equal(wrong.isCorrect, false);
  assert.equal(wrong.needsReview, false);
  const stats = await request('/api/stats');
  assert.equal(stats.accuracy, 50);
});

test('.env 配置监听端口和统计时区，已设置的进程变量优先', async t => {
  const { request, url, start, stop, dbFile } = await practiceServer(t, true);
  assert.notEqual(new URL(url).port, '3000');
  const response = await fetch(url + '/api/auth/me', {
    headers: { Origin: 'https://process.example' },
  });
  assert.equal(response.headers.get('access-control-allow-origin'), 'https://process.example');
  const otherOrigin = await fetch(url + '/api/auth/me', {
    headers: { Origin: 'https://file.example' },
  });
  assert.equal(otherOrigin.headers.get('access-control-allow-origin'), null);

  const [word] = await request('/api/sentences/challenge?count=1');
  await request('/api/words/answer', { word_id: word.id, mode: 'cn2en', answer: word.word });
  await stop();
  const SQL = await initSqlJs();
  const db = new SQL.Database(await fs.readFile(dbFile));
  const todayStart = offset => {
    const date = new Date(Date.now() + offset * 60000);
    date.setUTCHours(0, 0, 0, 0);
    return date.getTime() - offset * 60000;
  };
  const zonedStart = todayStart(-720), defaultStart = todayStart(480);
  const stamp = (zonedStart + defaultStart) / 2;
  try {
    db.run('UPDATE progress SET last_reviewed = ?', [new Date(stamp).toISOString().replace('T', ' ').slice(0, 19)]);
    await fs.writeFile(dbFile, db.export());
  } finally { db.close(); }
  await start();
  assert.equal((await request('/api/stats')).todayDone, Number(stamp >= zonedStart));
});
