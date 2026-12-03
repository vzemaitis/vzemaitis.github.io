/* Derived statistics for the Statistics / History / Mistakes pages. Pure functions, no DOM. */
(function (G) {
  'use strict';
  const L = (G.LSS = G.LSS || {});

  function overview(course, state, now) {
    const E = L.engine;
    let attempts = 0, correct = 0;
    for (const s of Object.values(state.questions)) { attempts += s.attempts; correct += s.correct; }
    return {
      courseProgress: E.courseProgress(course, state),
      lessonsPassed: E.completedCount(course.categories, state),
      lessonsTotal: course.categories.length,
      questionsAnswered: attempts,
      accuracy: attempts ? correct / attempts : null,
      streak: E.currentStreak(state, now),
      due: E.dueCount(course, state, now)
    };
  }

  function sectionStats(course, state) {
    const E = L.engine;
    return course.sections.map((sec) => {
      let attempts = 0, correct = 0;
      for (const c of sec.categories) {
        for (const q of c.questions) {
          const s = state.questions[q.id];
          if (s) { attempts += s.attempts; correct += s.correct; }
        }
      }
      return {
        section: sec,
        progress: E.sectionProgress(sec, state),
        passed: E.completedCount(sec.categories, state),
        total: sec.categories.length,
        attempts,
        accuracy: attempts ? correct / attempts : null
      };
    });
  }

  /** Questions answered wrong at least once. "open" = the latest first attempt was wrong. */
  function mistakes(course, state) {
    const open = [], resolved = [];
    for (const q of course.questions) {
      const s = state.questions[q.id];
      if (!s || s.attempts <= s.correct) continue;
      const row = {
        question: q,
        category: course.categoryById[q.categoryId],
        wrong: s.attempts - s.correct,
        attempts: s.attempts,
        lastWrongAt: s.lastWrongAt || s.lastAt
      };
      (s.history[s.history.length - 1] === false ? open : resolved).push(row);
    }
    const byRecent = (a, b) => b.lastWrongAt - a.lastWrongAt;
    return { open: open.sort(byRecent), resolved: resolved.sort(byRecent) };
  }

  const latestAttempt = (state, caseId) => {
    const c = state.cases[caseId];
    return c && c.attempts.length ? c.attempts[c.attempts.length - 1] : null;
  };

  /** Business-case statistics based on the latest attempt of each case. */
  function caseStats(library, course, state) {
    const done = [];
    const tags = {};
    const gaps = [];
    const all = library.concat(Object.values(state.aiCases || {}));     // built-in plus AI-generated cases
    for (const c of all) {
      const a = latestAttempt(state, c.id);
      if (!a) continue;
      done.push({ case: c, attempt: a });
      for (const [tag, [earned, avail]] of Object.entries(a.tagScores || {})) {
        const t = tags[tag] || (tags[tag] = { tag, earned: 0, available: 0 });
        t.earned += earned; t.available += avail;
      }
      for (const i of a.missedPoints || []) {
        const kp = c.written.keyPoints[i];
        if (kp) gaps.push({ case: c, text: kp.text, tags: kp.tags });
      }
    }
    const skillAreas = Object.values(tags)
      .map((t) => ({ ...t, pct: t.available ? t.earned / t.available : 0, category: course.categoryById[t.tag] }))
      .filter((t) => t.category)
      .sort((a, b) => a.pct - b.pct || b.available - a.available);
    const avg = done.length ? done.reduce((s, d) => s + d.attempt.score, 0) / done.length : null;
    const inLibrary = new Set(library.map((c) => c.id));
    return { completed: done.filter((d) => inLibrary.has(d.case.id)).length, total: library.length, aiCompleted: done.length - done.filter((d) => inLibrary.has(d.case.id)).length, averageScore: avg, skillAreas, gaps, done };
  }

  L.stats = { overview, sectionStats, mistakes, caseStats, latestAttempt };
})(globalThis);
