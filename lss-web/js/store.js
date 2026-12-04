/* Persistence: everything the learner does is kept in the browser (localStorage). No server, no account. */
(function (G) {
  'use strict';
  const L = (G.LSS = G.LSS || {});
  const KEY = 'lss-green-belt.web.v1';
  let memory = null; // fallback when storage is blocked (private mode, file:// in some browsers)

  function empty() {
    return {
      version: 1,
      questions: {},      // questionId -> spaced-repetition state
      categories: {},     // categoryId -> lesson/quiz state
      streakDays: 0,
      lastActiveDay: -1,
      events: [],         // chronological log: lesson quizzes, reviews, business cases
      aiCases: {},        // full text of AI-generated cases the learner started (latest 30), so statistics and retries keep working
      answers: [],        // every first-try answer: { t, q (question id), c (1 correct / 0 wrong), k (quiz|review|mistakes) }
      activity: [],       // technical log (latest 300): AI requests with timings, exports. Quizzes and cases are in `events`.
      cases: {}           // caseId -> { attempts: [...] }
    };
  }

  function load() {
    try {
      const raw = G.localStorage && G.localStorage.getItem(KEY);
      if (raw) return Object.assign(empty(), JSON.parse(raw));
    } catch (e) { /* ignore: fall back to memory */ }
    return memory || empty();
  }

  function save(state) {
    memory = state;
    try { G.localStorage && G.localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
  }

  /** Adds one entry to state.activity (kept short). Never throws. */
  function logActivity(state, entry) {
    try {
      if (!Array.isArray(state.activity)) state.activity = [];
      state.activity.push(Object.assign({ t: Date.now() }, entry));
      if (state.activity.length > 300) state.activity.splice(0, state.activity.length - 300);
    } catch (e) { /* logging must never break the app */ }
  }

  function reset() {
    memory = null;
    try { G.localStorage && G.localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
    return empty();
  }

  L.store = { load, save, reset, empty, logActivity };
})(globalThis);
