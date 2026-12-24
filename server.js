require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const path = require('path');
const { createHash, randomBytes } = require('node:crypto');
const { initDb, all, get, run, runBatch } = process.env.DATABASE_URL
  ? require('./db-pg') : require('./db');
const { seedAll } = require('./seed-all');
const { gradeAnswer, normalizeMode } = require('./grading');
const { gradeTranslation } = require('./translation');

const app = express();
let jwtSecret;
const PORT = process.env.PORT || 3000;

const corsOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map(origin => origin.trim())
  .filter(Boolean);
app.use(cors({ origin: corsOrigins.length ? corsOrigins : true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const AUTH_WINDOW_MS = 15 * 60 * 1000;
const authAttempts = new Map();
function authRateLimit(req, res, next) {
  const rawMax = process.env.AUTH_RATE_LIMIT_MAX;
  const max = rawMax === undefined ? 60 : Number(rawMax);
  if (!Number.isFinite(max) || max <= 0) return next();
  const current = Date.now();
  if (authAttempts.size > 1000) {
    for (const [ip, entry] of authAttempts) {
      if (current >= entry.resetAt) authAttempts.delete(ip);
    }
  }
  const key = req.ip || 'unknown';
  let entry = authAttempts.get(key);
  if (!entry || current >= entry.resetAt) {
    entry = { count: 0, resetAt: current + AUTH_WINDOW_MS };
    authAttempts.set(key, entry);
  }
  entry.count += 1;
  if (entry.count > max) {
    return res.status(429).json({ error: '请求过于频繁，请稍后再试' });
  }
  next();
}

function validateCredentials(body, { isRegister }) {
  if (typeof body?.username !== 'string' || typeof body?.password !== 'string') {
    return { error: '用户名和密码不能为空' };
  }
  const username = body.username.trim();
  const password = body.password;
  if (username.length < 1 || username.length > 32) {
    return { error: '用户名长度需在 1 到 32 个字符之间' };
  }
  if (isRegister) {
    if (password.length < 3 || password.length > 128) {
      return { error: '密码长度需在 3 到 128 个字符之间' };
    }
  } else if (password.length < 1 || password.length > 128) {
    return { error: '密码长度不合法' };
  }
  return { username, password };
}

function parseLimit(raw, fallback, max = 1000) {
  if (raw === undefined) return fallback;
  const text = String(raw);
  if (!/^\d+$/.test(text)) return null;
  const value = Number(text);
  if (!Number.isSafeInteger(value) || value > max) return null;
  return value;
}

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function startOfTodayUtc() {
  const rawOffset = process.env.STATS_TZ_OFFSET_MINUTES;
  const parsedOffset = rawOffset === undefined || rawOffset === '' ? 480 : Number(rawOffset);
  const offsetMinutes = Number.isInteger(parsedOffset) && parsedOffset >= -720 && parsedOffset <= 840
    ? parsedOffset : 480;
  const offsetMs = offsetMinutes * 60 * 1000;
  const localNow = new Date(Date.now() + offsetMs);
  localNow.setUTCHours(0, 0, 0, 0);
  return new Date(localNow.getTime() - offsetMs).toISOString().replace('T', ' ').slice(0, 19);
}

function asyncRoute(handler) {
  return (req, res, next) => handler(req, res).catch(next);
}

// --- Auth middleware ---
function auth(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: '未登录' });
  }
  try {
    req.user = jwt.verify(header.slice(7), jwtSecret);
    next();
  } catch {
    res.status(401).json({ error: '登录已过期' });
  }
}

function now() {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}
function addDays(dateStr, days) {
  const d = new Date(dateStr.replace(' ', 'T') + 'Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().replace('T', ' ').slice(0, 19);
}
function addHours(dateStr, hours) {
  const d = new Date(dateStr.replace(' ', 'T') + 'Z');
  d.setUTCHours(d.getUTCHours() + hours);
  return d.toISOString().replace('T', ' ').slice(0, 19);
}

// --- Auth routes ---
app.post('/api/auth/register', authRateLimit, asyncRoute(async (req, res) => {
  const validated = validateCredentials(req.body, { isRegister: true });
  if (validated.error) return res.status(400).json({ error: validated.error });
  const { username, password } = validated;
  const hash = await bcrypt.hash(password, 10);
  const result = await run(`INSERT INTO users (username, password_hash) VALUES (?, ?)
    ON CONFLICT (username) DO NOTHING`, [username, hash]);
  if (!result.changes) return res.status(400).json({ error: '用户名已存在' });
  const user = await get('SELECT id FROM users WHERE username = ?', [username]);
  const token = jwt.sign({ id: user.id, username }, jwtSecret, { expiresIn: '7d' });
  res.json({ token, username });
}));

app.post('/api/auth/login', authRateLimit, asyncRoute(async (req, res) => {
  const validated = validateCredentials(req.body, { isRegister: false });
  if (validated.error) return res.status(400).json({ error: validated.error });
  const { username, password } = validated;
  const user = await get('SELECT * FROM users WHERE username = ?', [username]);
  if (!user) return res.status(400).json({ error: '用户不存在' });
  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) return res.status(400).json({ error: '密码错误' });
  const token = jwt.sign({ id: user.id, username }, jwtSecret, { expiresIn: '7d' });
  res.json({ token, username });
}));

app.get('/api/auth/me', auth, (req, res) => {
  res.json({ id: req.user.id, username: req.user.username });
});

// --- Word challenge ---
const dueReviewCondition = 'p.next_review <= ? AND COALESCE(p.streak, 0) < 3';

app.get('/api/words/challenge', auth, asyncRoute(async (req, res) => {
  const userId = req.user.id;
  const { count, mode = 'en2cn' } = req.query;
  const limit = parseLimit(count, 30);
  if (limit === null) {
    return res.status(400).json({ error: '题数必须是不超过 1000 的非负整数' });
  }

  if (mode === 'mistakes') {
    const mistakes = await all(`
      WITH ranked AS (
        SELECT word_id, mode, created_at, id,
               ROW_NUMBER() OVER (PARTITION BY word_id ORDER BY created_at DESC, id DESC) AS recency
        FROM mistakes WHERE user_id = ?
      )
      SELECT w.*, m.mode AS mistake_mode,
             COALESCE(p.correct_count, 0) AS correct_count,
             COALESCE(p.wrong_count, 0) AS wrong_count, COALESCE(p.streak, 0) AS streak
      FROM ranked m JOIN words w ON w.id = m.word_id
      LEFT JOIN progress p ON p.word_id = w.id AND p.user_id = ?
      WHERE m.recency = 1 ORDER BY m.created_at DESC, m.id DESC LIMIT ?`, [userId, userId, limit]);
    return res.json(mistakes);
  }

  // Reserve the available places before shuffling the questions for display.
  const selected = await all(`
    WITH candidates AS (
      SELECT w.id, w.frequency, p.next_review,
             COALESCE(p.correct_count, 0) AS correct_count,
             COALESCE(p.wrong_count, 0) AS wrong_count,
             COALESCE(p.streak, 0) AS streak,
             CASE WHEN ${dueReviewCondition} THEN 1
                  WHEN p.word_id IS NULL THEN 2
                  WHEN p.next_review IS NOT NULL AND COALESCE(p.streak, 0) < 3
                       AND p.wrong_count > p.correct_count THEN 3 END AS priority
      FROM words w LEFT JOIN progress p ON p.word_id = w.id AND p.user_id = ?
    )
    SELECT w.*, c.correct_count, c.wrong_count, c.streak
    FROM candidates c JOIN words w ON w.id = c.id
    WHERE c.priority IS NOT NULL
    ORDER BY c.priority, CASE WHEN c.priority = 1 THEN c.next_review END,
             CASE WHEN c.priority = 2 THEN c.frequency END DESC,
             CASE WHEN c.priority = 3 THEN c.wrong_count - c.correct_count END DESC,
             RANDOM()
    LIMIT ?`, [now(), userId, limit]);

  for (let i = selected.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [selected[i], selected[j]] = [selected[j], selected[i]];
  }
  res.json(selected);
}));

// --- Sentence challenge (use word sentences) ---
app.get('/api/sentences/challenge', auth, asyncRoute(async (req, res) => {
  const n = parseLimit(req.query.count, 10);
  if (n === null) {
    return res.status(400).json({ error: '题数必须是不超过 1000 的非负整数' });
  }

  // Get words that have proper sentence data
  const sentences = await all(`
    SELECT w.id, w.word, w.sentence_en, w.sentence_cn, w.definition_cn
    FROM words w
    WHERE w.sentence_en IS NOT NULL AND w.sentence_en != '' AND w.sentence_cn IS NOT NULL AND w.sentence_cn != ''
    ORDER BY RANDOM() LIMIT ?`, [n]);

  res.json(sentences);
}));

const readAttempt = 'SELECT request_hash, response_json FROM word_attempts WHERE user_id = ? AND attempt_id = ?';

function replayAttempt(res, receipt, requestHash) {
  const recorded = JSON.parse(receipt.response_json);
  if (receipt.request_hash !== requestHash) {
    return res.status(409).json({ error: '这次提交已用于另一份答案', recorded });
  }
  return res.json(recorded);
}

function validAttemptId(id) {
  return id === undefined || (typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id));
}

function requestFingerprint(fields, decision) {
  if (decision !== undefined) fields.push(decision);
  return createHash('sha256').update(JSON.stringify(fields)).digest('hex');
}

function resolveTranslation(grade, decision) {
  if (decision === undefined) return grade;
  if (!grade.needsReview || !['equivalent', 'incorrect'].includes(decision)) {
    return { error: '这道题无法使用该核对结果' };
  }
  return { ...grade, isCorrect: decision === 'equivalent', needsReview: false,
    partial: false, reviewed: true, reason: '' };
}

async function recordAnswer(res, statements, response, userId, attemptId, fingerprint) {
  const claim = attemptId && [
    `INSERT INTO word_attempts (user_id, attempt_id, request_hash, response_json) VALUES (?, ?, ?, ?)
      ON CONFLICT (user_id, attempt_id) DO NOTHING`,
    [userId, attemptId, fingerprint, JSON.stringify(response)]
  ];
  if (!await runBatch(statements, { claim })) {
    return replayAttempt(res, await get(readAttempt, [userId, attemptId]), fingerprint);
  }
  return res.json(response);
}

// --- Passage routes ---
app.get('/api/passages/challenge', auth, asyncRoute(async (req, res) => {
  const n = parseLimit(req.query.count, 5);
  if (n === null) {
    return res.status(400).json({ error: '题数必须是不超过 1000 的非负整数' });
  }
  const passages = await all('SELECT * FROM passages ORDER BY RANDOM() LIMIT ?', [n]);
  res.json(passages);
}));

app.post('/api/passages/answer', auth, asyncRoute(async (req, res) => {
  const userId = req.user.id;
  const { passage_id, answer, direction, attempt_id, review_decision } = req.body;
  if (!validAttemptId(attempt_id)) return res.status(400).json({ error: '无效的提交编号' });
  const isEn2Cn = direction !== 'cn2en';

  if (typeof answer !== 'string' || !answer.trim()) return res.status(400).json({ error: '请先输入答案' });
  const fingerprint = requestFingerprint(['passage', passage_id, direction, answer], review_decision);
  if (attempt_id) {
    const receipt = await get(readAttempt, [userId, attempt_id]);
    if (receipt) return replayAttempt(res, receipt, fingerprint);
  }
  const passage = await get('SELECT * FROM passages WHERE id = ?', [passage_id]);
  if (!passage) return res.status(404).json({ error: '段落不存在' });

  const userAnswer = answer.trim();
  const reference = isEn2Cn ? passage.passage_cn : passage.passage_en;

  const grade = resolveTranslation(gradeTranslation(reference, userAnswer, !isEn2Cn), review_decision);
  if (grade.error) return res.status(400).json({ error: grade.error });
  const wordTexts = (passage.word_ids || '').split(',').map(function(s) { return s.trim(); }).filter(Boolean);
  var placeholders = wordTexts.map(function() { return '?'; }).join(',');
  var keyWords = wordTexts.length > 0
    ? await all('SELECT id, word, definition_cn FROM words WHERE word IN (' + placeholders + ') ORDER BY id', wordTexts)
    : [];

  // A seed keyword may have a different translation in this particular passage.
  // Count only entries that the reference itself would satisfy.
  function includesKeyword(text, kw) {
    if (!isEn2Cn) return text.toLowerCase().includes(kw.word.toLowerCase().slice(0, 4));
    const senses = kw.definition_cn.split(/[，,、；;：:]/).map(s => s.trim()).filter(Boolean);
    return senses.some(sense => sense.length > 1 && text.includes(sense.slice(0, 2)));
  }
  const byWord = new Map();
  for (const kw of keyWords) {
    if (!byWord.has(kw.word) && includesKeyword(reference, kw)) byWord.set(kw.word, kw);
  }
  keyWords = [...byWord.values()];
  const missed = keyWords.filter(kw => !includesKeyword(userAnswer, kw));
  const keywordsFound = keyWords.length - missed.length;
  const keywordScore = keyWords.length ? keywordsFound / keyWords.length : 0;
  const lenRatio = Math.min(userAnswer.length, reference.length) / Math.max(userAnswer.length, reference.length, 1);
  // Keep the numeric field for older clients. Word coverage alone cannot establish equivalence.
  const score = grade.needsReview ? null : grade.isCorrect ? 100 : Math.min(59, Math.round((keywordScore * 0.6 + lenRatio * 0.4) * 100));
  const response = { ...grade, score, reference, passage_id: passage.id, keywordsFound, totalKeywords: keyWords.length,
    keyWords: keyWords.map(k => ({ word: k.word, definition: k.definition_cn })) };
  if (grade.needsReview) return res.json(response);
  const passed = Number(grade.isCorrect);
  const statements = [[`INSERT INTO passage_progress
    (user_id, passage_id, correct_count, wrong_count, streak, last_reviewed)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id, passage_id) DO UPDATE SET
      correct_count = passage_progress.correct_count + excluded.correct_count,
      wrong_count = passage_progress.wrong_count + excluded.wrong_count,
      streak = (passage_progress.streak + 1) * excluded.correct_count,
      last_reviewed = excluded.last_reviewed`, [userId, passage.id, passed, 1 - passed, passed, now()]]];
  if (isEn2Cn && !grade.isCorrect) {
    for (const kw of missed) {
      statements.push([
        'INSERT INTO mistakes (user_id, word_id, wrong_answer, mode) VALUES (?, ?, ?, ?)',
        [userId, kw.id, '', 'en2cn']
      ]);
    }
  }
  await recordAnswer(res, statements, response, userId, attempt_id, fingerprint);
}));

// --- Submit answer ---
app.post('/api/words/answer', auth, asyncRoute(async (req, res) => {
  const userId = req.user.id;
  const { word_id, answer = '', outcome = 'answer', attempt_id, review_decision } = req.body || {};
  const mode = normalizeMode(req.body?.mode);
  if (!Number.isSafeInteger(word_id) || word_id <= 0) {
    return res.status(400).json({ error: '无效的单词编号' });
  }
  if (!mode) return res.status(400).json({ error: '未知的题型' });
  if (!['answer', 'unknown', 'revealed'].includes(outcome) || typeof answer !== 'string') {
    return res.status(400).json({ error: '无效的作答内容' });
  }
  let requestHash;
  if (attempt_id !== undefined) {
    if (!validAttemptId(attempt_id)) {
      return res.status(400).json({ error: '无效的提交编号' });
    }
    requestHash = requestFingerprint([word_id, mode, answer, outcome], review_decision);
    const receipt = await get(readAttempt, [userId, attempt_id]);
    if (receipt) return replayAttempt(res, receipt, requestHash);
  }

  const word = await get('SELECT * FROM words WHERE id = ?', [word_id]);
  if (!word) return res.status(404).json({ error: '单词不存在' });
  const assisted = outcome !== 'answer';
  const grade = resolveTranslation(gradeAnswer(word, mode, answer, assisted), review_decision);
  if (grade.error) return res.status(400).json({ error: grade.error });
  const response = {
    ...grade, word_id, mode, assisted,
    word: {
      word: word.word, phonetic: word.phonetic, pos: word.pos,
      definition_cn: word.definition_cn, definition_en: word.definition_en,
      sentence_en: word.sentence_en, sentence_cn: word.sentence_cn,
    }
  };
  if (grade.needsReview) return res.json(response);
  const { isCorrect } = grade;

  const reviewed = now();
  const correct = Number(isCorrect);
  const dueAfterCorrect = process.env.DATABASE_URL
    ? "excluded.last_reviewed + LEAST(progress.streak + 1, 7) * INTERVAL '1 day'"
    : "datetime(excluded.last_reviewed, '+' || MIN(progress.streak + 1, 7) || ' days')";
  const statements = [[`INSERT INTO progress
    (user_id, word_id, correct_count, wrong_count, streak, last_reviewed, next_review)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id, word_id) DO UPDATE SET
      correct_count = progress.correct_count + excluded.correct_count,
      wrong_count = progress.wrong_count + excluded.wrong_count,
      streak = (progress.streak + 1) * excluded.correct_count,
      last_reviewed = excluded.last_reviewed,
      next_review = CASE WHEN excluded.correct_count = 1 THEN ${dueAfterCorrect}
        ELSE excluded.next_review END`,
    [userId, word_id, correct, Number(!isCorrect && !assisted), correct, reviewed,
      isCorrect ? addDays(reviewed, 1) : addHours(reviewed, 1)]]];
  if (!isCorrect) statements.push([
    'INSERT INTO mistakes (user_id, word_id, wrong_answer, mode) VALUES (?, ?, ?, ?)',
    [userId, word_id, answer, mode]
  ]);
  await recordAnswer(res, statements, response, userId, attempt_id, requestHash);
}));

// --- Hints ---
app.get('/api/words/:id/hints', auth, asyncRoute(async (req, res) => {
  const word = await get('SELECT * FROM words WHERE id = ?', [req.params.id]);
  if (!word) return res.status(404).json({ error: '单词不存在' });
  res.json({
    level1: '词性: ' + word.pos,
    level2: '释义: ' + (word.definition_en || word.definition_cn.slice(0, 3) + '...'),
    level3: '例句: ' + (word.sentence_en || '').replace(new RegExp(escapeRegExp(word.word), 'gi'), '_'.repeat(word.word.length)),
    level4: '中文: ' + word.definition_cn,
  });
}));

// --- Stats ---
app.get('/api/stats', auth, asyncRoute(async (req, res) => {
  const userId = req.user.id;
  const startOfDay = startOfTodayUtc();

  const inventory = await get(`
    SELECT COUNT(*) AS total,
           COUNT(CASE WHEN sentence_en != '' AND sentence_cn != '' THEN 1 END) AS sentences,
           (SELECT COUNT(*) FROM passages) AS passages
    FROM words`);
  const progress = await get(`
    SELECT COUNT(CASE WHEN p.correct_count > 0 THEN 1 END) AS learned,
           COUNT(CASE WHEN p.streak >= 3 THEN 1 END) AS mastered,
           COUNT(CASE WHEN ${dueReviewCondition} THEN 1 END) AS due,
           COUNT(CASE WHEN p.last_reviewed >= ? THEN 1 END) AS today,
           COALESCE(MAX(p.streak), 0) AS max_streak,
           COALESCE(SUM(p.correct_count), 0) AS correct,
           COALESCE(SUM(p.wrong_count), 0) AS wrong
    FROM progress p JOIN words w ON w.id = p.word_id WHERE p.user_id = ?`, [now(), startOfDay, userId]);
  const passageProgress = await get(`
    SELECT COUNT(CASE WHEN last_reviewed >= ? THEN 1 END) AS today,
           COALESCE(MAX(streak), 0) AS max_streak
    FROM passage_progress WHERE user_id = ?`, [startOfDay, userId]);
  const mistakes = await all(`
    SELECT w.word, w.definition_cn, COUNT(*) AS times, COUNT(*) OVER () AS total_words
    FROM mistakes m JOIN words w ON w.id = m.word_id
    WHERE m.user_id = ?
    GROUP BY w.id, w.word, w.definition_cn ORDER BY times DESC, w.id LIMIT 10`, [userId]);
  const correct = Number(progress.correct);
  const attempts = correct + Number(progress.wrong);
  const total = Number(inventory.total);
  res.json({
    total, totalWords: total, sentencesCount: Number(inventory.sentences), passageCount: Number(inventory.passages),
    learned: Number(progress.learned), mastered: Number(progress.mastered), dueReview: Number(progress.due),
    todayDone: Number(progress.today) + Number(passageProgress.today),
    maxStreak: Math.max(Number(progress.max_streak), Number(passageProgress.max_streak)),
    accuracy: attempts ? Math.round(100 * correct / attempts) : 0,
    mistakes: mistakes.length ? Number(mistakes[0].total_words) : 0,
    wrongWords: mistakes.map(({ word, definition_cn, times }) => ({ word, definition_cn, times: Number(times) })),
  });
}));

// --- SPA fallback ---
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  console.error(error.message);
  res.status(error.status || 500).json({ error: '请求未完成，请重试' });
});

// --- Start ---
async function start() {
  await initDb();
  jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    let row = await get("SELECT value FROM app_settings WHERE name = 'jwt_secret'");
    if (!row) {
      await run("INSERT INTO app_settings (name, value) VALUES ('jwt_secret', ?) ON CONFLICT (name) DO NOTHING",
        [randomBytes(32).toString('hex')]);
      row = await get("SELECT value FROM app_settings WHERE name = 'jwt_secret'");
    }
    jwtSecret = row.value;
  }
  await seedAll();
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log('🚀 CET-6 突击站已启动 → http://localhost:' + server.address().port);
  });
}

start().catch(err => { console.error('启动失败:', err); process.exit(1); });
