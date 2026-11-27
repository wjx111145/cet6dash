/* One unfinished round per account and word-practice mode on this browser. */
function isWordRound(mode) {
  return ['en2cn', 'cn2en', 'mistakes'].includes(mode);
}

function newAttemptId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
}

class RoundStore {
  constructor(user) {
    this.prefix = 'cet6.round.v1.' + user.id + '.' + encodeURIComponent(user.username) + ':';
  }

  read(mode) {
    if (!isWordRound(mode)) return null;
    const raw = localStorage.getItem(this.prefix + mode);
    if (!raw) return null;
    let round;
    try { round = JSON.parse(raw); } catch { return null; }
    if (!round || round.mode !== mode || typeof round.roundId !== 'string' ||
        !Number.isInteger(round.revision) || !Array.isArray(round.words) ||
        !round.words.length || round.words.length > 120 || round.totalCount !== round.words.length ||
        !Number.isInteger(round.currentIndex) || round.currentIndex < 0 || round.currentIndex >= round.totalCount ||
        !round.words.every(word => word && Number.isInteger(word.id) && typeof word.word === 'string')) return null;
    return round;
  }

  save(state) {
    const saved = this.read(state.mode);
    // A freshly started round intentionally replaces the previous one after loading.
    if (state.revision && (!saved || saved.roundId !== state.roundId || saved.revision !== state.revision)) return false;
    const next = { revision: state.revision + 1 };
    for (const key of ['roundId', 'mode', 'words', 'currentIndex', 'totalCount',
      'correctCount', 'wrongCount', 'assistedCount', 'correctStreak', 'hintLevel',
      'attemptId', 'pendingAnswer', 'lastResult', 'draft', 'answered', 'testComplete']) next[key] = state[key];
    localStorage.setItem(this.prefix + state.mode, JSON.stringify(next));
    state.revision = next.revision;
    return true;
  }

  finish(state) {
    const saved = this.read(state.mode);
    if (saved && saved.roundId === state.roundId && saved.revision === state.revision) {
      localStorage.removeItem(this.prefix + state.mode);
    }
  }
}
