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
async function startServer(directory) {
  const child = spawn(process.execPath, ['server.js'], {
    cwd: directory,
    env: { ...process.env, NODE_PATH: path.join(root, 'node_modules'),
      PORT: '0', DATABASE_URL: '', JWT_SECRET: 'test-only-learning-key' },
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

test('SQLite 实际练习、错词重练、到期排序及重启后的进度', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'cet6dash-learning-'));
  let server;
  t.after(async () => {
    try { if (server) await server.stop(); }
    finally { await fs.rm(directory, { recursive: true, force: true }); }
  });
  for (const name of await fs.readdir(root)) {
    if (name.endsWith('.js')) await fs.copyFile(path.join(root, name), path.join(directory, name));
  }
  server = await startServer(directory);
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
  const stats = () => request('/api/stats');
  const answerWord = (id, mode, answer, status) =>
    request('/api/words/answer', { word_id: id, mode, answer }, status);
  const credentials = { username: 'learning-test', password: 'learning-test-password' };
  token = (await request('/api/auth/register', credentials)).token;
  assert.ok(token);
  const user = await request('/api/auth/me');
  const dbFile = path.join(directory, 'data.db');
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
  await server.stop();
  server = null;

  // Bring both deadlines into the past without waiting days for the clock.
  const db = new SQL.Database(await fs.readFile(dbFile));
  try {
    const result = db.exec('SELECT correct_count + wrong_count FROM passage_progress WHERE user_id = ? AND passage_id = ?',
      [user.id, passage.id]);
    assert.deepEqual(result[0].values, [[2]]);
    db.run("UPDATE progress SET next_review = '2000-01-01 00:00:00' WHERE user_id = ?", [user.id]);
    await fs.writeFile(dbFile, db.export());
  } finally { db.close(); }
  server = await startServer(directory);
  const restored = await stats();
  assert.equal(restored.mastered, 1);
  assert.equal(restored.dueReview, 1);
  assert.equal(restored.todayDone, afterPassage.todayDone);
  const [due] = await request('/api/words/challenge?mode=cn2en&count=1');
  assert.equal(due.id, sentenceId);
  assert.equal((await answerWord(due.id, 'cn2en', due.word)).isCorrect, true);
  assert.equal((await stats()).dueReview, 0);
});
