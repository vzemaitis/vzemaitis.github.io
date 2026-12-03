/*
 * Learning engine (no DOM, unit-testable in Node). JavaScript port of the Android Scheduler / QuizEngine.
 *
 * 1. Every question lives in a Leitner box 0..5. A correct answer to a DUE question moves it up a box
 *    (next review after 1, 3, 7, 14, 30 days); a wrong answer drops it two boxes and makes it due now.
 * 2. Every topic gets a weakness score from the recency-weighted accuracy of its questions, pulled
 *    towards 0.5 when there is little data.
 * 3. Review questions are ranked by how overdue they are, how weak their topic is, how low their box is
 *    and how often they were forgotten. Weak topics therefore come back again and again, and are also
 *    mixed into the quiz of the next lesson.
 * 4. Inside a session a wrong answer is put back after two other questions and must be answered
 *    correctly before the session ends. Only FIRST attempts are recorded as learning data.
 *
 * "progress" is the state object from store.js. Functions whose names start with apply or touch mutate it.
 */
(function (G) {
  'use strict';
  const L = (G.LSS = G.LSS || {});
  const DAY_MS = 86400000;

  const K = Object.freeze({
    MAX_BOX: 5,
    MASTERED_BOX: 3,          // fully mastered after 3 correct answers on spaced days
    PASS_SCORE: 0.65,         // first-try score to pass a lesson quiz (2 of 3 or 3 of 4)
    WEAK_THRESHOLD: 0.45,
    MIX_IN_MIN_SCORE: 0.35,
    LESSON_WEIGHT: 0.25,      // share of a lesson's progress that comes from reading it
    PRIOR_WEIGHT: 2,
    RECENCY: 0.6,
    HISTORY_SIZE: 8,
    INTERVAL_DAYS: [0, 1, 3, 7, 14, 30]
  });

  const newStat = () => ({ box: 0, attempts: 0, correct: 0, lapses: 0, lastAt: 0, dueAt: 0, lastWrongAt: 0, history: [] });
  const newCategoryState = () => ({ lessonDone: false, quizzesTaken: 0, bestScore: 0, passed: false });
  const qStat = (p, id) => p.questions[id] || newStat();
  const cState = (p, id) => p.categories[id] || newCategoryState();

  function shuffled(arr, rnd) {
    const r = rnd || Math.random;
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // ---------------------------------------------------------------- answers

  function recordAnswer(stat, correct, now) {
    const dueNow = stat.attempts === 0 || stat.dueAt <= now;
    let box;
    if (correct && dueNow) box = Math.min(K.MAX_BOX, stat.box + 1);
    else if (correct) box = stat.box;                 // answered early: no credit for cramming
    else box = Math.max(0, stat.box - 2);
    let dueAt;
    if (!correct) dueAt = now;                         // forgotten: due again immediately
    else if (!dueNow) dueAt = stat.dueAt;
    else dueAt = now + Math.round(K.INTERVAL_DAYS[box] * DAY_MS);
    return {
      box,
      attempts: stat.attempts + 1,
      correct: stat.correct + (correct ? 1 : 0),
      lapses: !correct && stat.box > 0 ? stat.lapses + 1 : stat.lapses,
      lastAt: now,
      dueAt,
      lastWrongAt: correct ? stat.lastWrongAt || 0 : now,
      history: stat.history.concat([correct]).slice(-K.HISTORY_SIZE)
    };
  }

  function applyAnswer(progress, questionId, correct, now) {
    progress.questions[questionId] = recordAnswer(qStat(progress, questionId), correct, now);
  }

  // ------------------------------------------------------------ weak topics

  function recencyWeightedAccuracy(history) {
    let value = history[0] ? 1 : 0;
    for (let i = 1; i < history.length; i++) value = K.RECENCY * (history[i] ? 1 : 0) + (1 - K.RECENCY) * value;
    return value;
  }

  function topicHealth(category, progress, now) {
    let results = 0, answered = 0, accuracySum = 0, due = 0;
    for (const q of category.questions) {
      const s = progress.questions[q.id];
      if (!s || s.history.length === 0) continue;
      answered++;
      results += s.history.length;
      accuracySum += recencyWeightedAccuracy(s.history);
      if (s.dueAt <= now) due++;
    }
    if (answered === 0) return { category, attempts: 0, accuracy: 0, weakness: 0, dueCount: 0, isWeak: false };
    const accuracy = accuracySum / answered;
    const weakness = ((1 - accuracy) * results + 0.5 * K.PRIOR_WEIGHT) / (results + K.PRIOR_WEIGHT);
    return { category, attempts: results, accuracy, weakness, dueCount: due, isWeak: weakness >= K.WEAK_THRESHOLD };
  }

  function weakTopics(course, progress, now) {
    return course.categories
      .map((c) => topicHealth(c, progress, now))
      .filter((h) => h.isWeak)
      .sort((a, b) => b.weakness - a.weakness);
  }

  function dueCount(course, progress, now) {
    return course.questions.filter((q) => {
      const s = progress.questions[q.id];
      return s && s.attempts > 0 && s.dueAt <= now;
    }).length;
  }

  // ----------------------------------------------------------- review queue

  function priority(stat, topicWeakness, now) {
    let due = 0;
    if (stat.dueAt <= now) {
      const interval = Math.max(1, K.INTERVAL_DAYS[stat.box]);
      const overdue = Math.min(1, (now - stat.dueAt) / (DAY_MS * interval));
      due = 0.6 + 0.4 * overdue;
    }
    const boxGap = 1 - Math.min(1, stat.box / K.MASTERED_BOX);
    const lapses = Math.min(stat.lapses, 3) / 3;
    return 0.4 * due + 0.35 * topicWeakness + 0.2 * boxGap + 0.05 * lapses;
  }

  /** All previously answered questions, best review candidates first. */
  function rankQuestions(course, progress, now, rnd) {
    const r = rnd || Math.random;
    const weakness = {};
    course.categories.forEach((c) => { weakness[c.id] = topicHealth(c, progress, now).weakness; });
    const out = [];
    for (const q of course.questions) {
      const s = progress.questions[q.id];
      if (!s || s.attempts === 0) continue;
      // tiny jitter so equally ranked questions do not always come in the same order
      out.push({ question: q, score: priority(s, weakness[q.categoryId], now) + r() * 0.04 });
    }
    return out.sort((a, b) => b.score - a.score);
  }

  /** "Smart review": the questions that most need practice right now, spread across topics. */
  function reviewQueue(course, progress, now, size, perCategoryCap, rnd) {
    size = size || 10; perCategoryCap = perCategoryCap || 4;
    const ranked = rankQuestions(course, progress, now, rnd);
    const picked = [];
    const perCategory = {};
    for (const r of ranked) {
      if (picked.length >= size) break;
      const n = perCategory[r.question.categoryId] || 0;
      if (n >= perCategoryCap) continue;
      perCategory[r.question.categoryId] = n + 1;
      picked.push(r.question);
    }
    for (const r of ranked) {
      if (picked.length >= size) break;
      if (!picked.includes(r.question)) picked.push(r.question);
    }
    return picked;
  }

  /** Questions from weak/due earlier topics that are mixed into the quiz of a new lesson. */
  function mixInForQuiz(course, progress, excludeCategoryId, now, count, rnd) {
    count = count === undefined ? 2 : count;
    const picked = [];
    const used = new Set();
    for (const r of rankQuestions(course, progress, now, rnd)) {
      if (picked.length >= count || r.score < K.MIX_IN_MIN_SCORE) break;
      const cid = r.question.categoryId;
      if (cid === excludeCategoryId || used.has(cid)) continue;
      used.add(cid);
      picked.push(r.question);
    }
    return picked;
  }

  // --------------------------------------------------------------- progress

  const questionMastery = (stat) => (stat ? Math.min(1, stat.box / K.MASTERED_BOX) : 0);
  const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

  /** 25% lesson read + 75% average question mastery. */
  function categoryProgress(category, progress) {
    const lesson = cState(progress, category.id).lessonDone ? 1 : 0;
    if (category.questions.length === 0) return lesson;
    const mastery = mean(category.questions.map((q) => questionMastery(progress.questions[q.id])));
    return K.LESSON_WEIGHT * lesson + (1 - K.LESSON_WEIGHT) * mastery;
  }

  const sectionProgress = (section, progress) => mean(section.categories.map((c) => categoryProgress(c, progress)));
  const courseProgress = (course, progress) => mean(course.categories.map((c) => categoryProgress(c, progress)));
  const completedCount = (categories, progress) => categories.filter((c) => cState(progress, c.id).passed).length;
  const nextCategory = (course, progress) => course.categories.find((c) => !cState(progress, c.id).passed) || null;

  function applyQuizResult(progress, categoryId, score) {
    const c = cState(progress, categoryId);
    progress.categories[categoryId] = {
      lessonDone: c.lessonDone,
      quizzesTaken: c.quizzesTaken + 1,
      bestScore: Math.max(c.bestScore, score),
      passed: c.passed || score >= K.PASS_SCORE
    };
  }

  function markLessonDone(progress, categoryId) {
    progress.categories[categoryId] = Object.assign({}, cState(progress, categoryId), { lessonDone: true });
  }

  // ----------------------------------------------------------------- streak

  const dayNumber = (now) => Math.floor((now - new Date(now).getTimezoneOffset() * 60000) / DAY_MS);

  function touchStreak(progress, now) {
    const today = dayNumber(now);
    if (progress.lastActiveDay === today) return;
    progress.streakDays = progress.lastActiveDay === today - 1 ? progress.streakDays + 1 : 1;
    progress.lastActiveDay = today;
  }

  /** Streak to display: 0 if the learner skipped yesterday and has not practiced today. */
  const currentStreak = (progress, now) => (progress.lastActiveDay >= dayNumber(now) - 1 ? progress.streakDays : 0);

  // ------------------------------------------------------------ quiz session

  function makeEntry(item, attempt, rnd) {
    const order = shuffled(item.question.options.map((_, i) => i), rnd);
    return {
      item,
      order,
      attempt,
      options: order.map((i) => item.question.options[i]),
      correctDisplayIndex: order.indexOf(item.question.correctIndex)
    };
  }

  /** items: [{ question, isReview }]. kind: 'category' | 'review' | 'mistakes' | 'practice'. */
  function startSession(title, categoryId, items, rnd, kind) {
    return {
      title,
      categoryId,
      kind: kind || (categoryId ? 'category' : 'review'),
      items,
      queue: shuffled(items, rnd).map((it) => makeEntry(it, 0, rnd)),
      firstTry: {}
    };
  }

  const current = (s) => s.queue[0] || null;

  function recordFirstTry(s, entry, correct) {
    if (entry.attempt === 0) s.firstTry[entry.item.question.id] = correct;
    return s;
  }

  function advance(s, correct, rnd) {
    const head = s.queue.shift();
    if (!correct) s.queue.splice(Math.min(2, s.queue.length), 0, makeEntry(head.item, head.attempt + 1, rnd));
    return s;
  }

  function completedFraction(s) {
    const total = s.items.length;
    if (total === 0) return 1;
    return 1 - new Set(s.queue.map((e) => e.item.question.id)).size / total;
  }

  function sessionResult(s) {
    const isCategory = s.categoryId != null && s.kind === 'category';
    const scored = isCategory ? s.items.filter((it) => !it.isReview) : s.items;
    const correct = scored.filter((it) => s.firstTry[it.question.id] === true).length;
    const score = scored.length ? correct / scored.length : 0;
    return {
      title: s.title,
      categoryId: s.categoryId,
      kind: s.kind,
      correct,
      total: scored.length,
      score,
      passed: isCategory ? score >= K.PASS_SCORE : null,
      missed: s.items.filter((it) => s.firstTry[it.question.id] === false).map((it) => it.question)
    };
  }

  L.engine = {
    K, DAY_MS, newStat, newCategoryState, qStat, cState, shuffled,
    recordAnswer, applyAnswer, topicHealth, weakTopics, dueCount,
    rankQuestions, reviewQueue, mixInForQuiz,
    questionMastery, categoryProgress, sectionProgress, courseProgress, completedCount, nextCategory,
    applyQuizResult, markLessonDone, touchStreak, currentStreak, dayNumber,
    startSession, current, recordFirstTry, advance, completedFraction, sessionResult
  };
})(globalThis);
