// Run: node tools/test.js   (no dependencies)
const path = require('path');
const root = path.join(__dirname, '..');
['data/content-data.js', 'js/store.js', 'js/content.js', 'js/engine.js', 'js/stats.js', 'js/cases.js', 'js/config.js', 'js/ai.js', 'js/export.js']
  .forEach((f) => require(path.join(root, f)));
const L = globalThis.LSS;
const E = L.engine;

let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('  ok   ' + name); }
  else { failed++; console.log('  FAIL ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
}
const DAY = E.DAY_MS;
const T0 = Date.UTC(2026, 0, 10, 12);
const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };
const rnd = () => 0.5;

// ---------------------------------------------------------------- content
console.log('content');
const course = L.content.load();
check('123 questions', course.questions.length === 123, course.questions.length);
const counts = course.sections.map((s) => s.categories.reduce((n, c) => n + 0, 0) || s.categories.length);
check('sections 1..6 lesson counts {4,3,4,11,7,3}', JSON.stringify(course.sections.map((s) => s.categories.length)) === '[4,3,4,11,7,3]', course.sections.map((s) => s.categories.length));
check('GB-03-q0 excluded', !course.questionById['GB-03-q0']);
check('every question has a valid correct index', course.questions.every((q) => q.options.length >= 2 && q.correctIndex >= 0 && q.correctIndex < q.options.length));
check('unique question ids', new Set(course.questions.map((q) => q.id)).size === course.questions.length);
check('every lesson has >= 2 questions', course.categories.every((c) => c.questions.length >= 2), course.categories.filter((c) => c.questions.length < 2).map((c) => c.id));

// ---------------------------------------------------------------- scheduler
console.log('scheduler');
let st = E.newStat();
st = E.recordAnswer(st, true, T0);
check('first correct -> box 1, due in 1 day', st.box === 1 && st.dueAt === T0 + DAY);
const early = E.recordAnswer(st, true, T0 + 1000);
check('early correct gives no box credit', early.box === 1 && early.dueAt === st.dueAt);
const due = E.recordAnswer(st, true, T0 + DAY);
check('due correct -> box 2, due in 3 days', due.box === 2 && due.dueAt === T0 + DAY + 3 * DAY);
const wrong = E.recordAnswer({ ...due, box: 4 }, false, T0 + 5 * DAY);
check('wrong drops 2 boxes and is due now', wrong.box === 2 && wrong.dueAt === T0 + 5 * DAY && wrong.lapses === 1 && wrong.lastWrongAt === T0 + 5 * DAY);
check('box never below 0', E.recordAnswer(E.newStat(), false, T0).box === 0);
check('box capped at 5', E.recordAnswer({ ...E.newStat(), box: 5, attempts: 1 }, true, T0).box === 5);
let h = E.newStat();
for (let i = 0; i < 12; i++) h = E.recordAnswer(h, true, T0);
check('history keeps last 8', h.history.length === 8);

// ---------------------------------------------------------------- weak topics
console.log('weak topics');
const p = L.store.empty();
const c1 = course.categories[0], c2 = course.categories[1];
c1.questions.forEach((q) => { E.applyAnswer(p, q.id, false, T0); E.applyAnswer(p, q.id, false, T0 + 1); });
c2.questions.forEach((q) => { E.applyAnswer(p, q.id, true, T0); E.applyAnswer(p, q.id, true, T0 + DAY + 1); });
const weak = E.weakTopics(course, p, T0 + 2 * DAY);
check('wrong topic is weak, right topic is not', weak.some((w) => w.category.id === c1.id) && !weak.some((w) => w.category.id === c2.id));
check('untouched topic has no weakness', E.topicHealth(course.categories[5], L.store.empty(), T0).weakness === 0);
const queue = E.reviewQueue(course, p, T0 + 2 * DAY, 10, 4, rnd);
check('review queue starts with weak topic questions', queue.length > 0 && queue[0].categoryId === c1.id, queue.map((q) => q.id));
check('review queue respects per-topic cap', Object.values(queue.reduce((m, q) => ((m[q.categoryId] = (m[q.categoryId] || 0) + 1), m), {})).every((n) => n <= 4 || queue.length === course.questions.filter((q) => p.questions[q.id]).length));
const mix = E.mixInForQuiz(course, p, course.categories[3].id, T0 + 2 * DAY, 2, rnd);
check('mix-in pulls weak earlier questions, one per topic', mix.length >= 1 && new Set(mix.map((q) => q.categoryId)).size === mix.length);
check('mix-in excludes the lesson being studied', E.mixInForQuiz(course, p, c1.id, T0 + 2 * DAY, 2, rnd).every((q) => q.categoryId !== c1.id));

// ---------------------------------------------------------------- progress
console.log('progress');
const fresh = L.store.empty();
check('fresh course progress is 0', E.courseProgress(course, fresh) === 0);
E.markLessonDone(fresh, c1.id);
check('reading a lesson gives 25% of it', Math.abs(E.categoryProgress(c1, fresh) - 0.25) < 1e-9);
c1.questions.forEach((q) => { fresh.questions[q.id] = { ...E.newStat(), box: 3, attempts: 3, correct: 3, history: [true] }; });
check('mastered lesson is 100%', Math.abs(E.categoryProgress(c1, fresh) - 1) < 1e-9);
check('course progress is the mean over lessons', Math.abs(E.courseProgress(course, fresh) - 1 / course.categories.length) < 1e-9);
E.applyQuizResult(fresh, c1.id, 0.5);
check('0.5 does not pass', !E.cState(fresh, c1.id).passed);
E.applyQuizResult(fresh, c1.id, 0.67);
check('0.67 passes and best score is kept', E.cState(fresh, c1.id).passed && E.cState(fresh, c1.id).bestScore === 0.67);
check('next lesson skips passed ones', E.nextCategory(course, fresh).id !== c1.id);

// ---------------------------------------------------------------- streak
console.log('streak');
const s = L.store.empty();
E.touchStreak(s, T0); E.touchStreak(s, T0 + 1000);
check('same day counts once', s.streakDays === 1);
E.touchStreak(s, T0 + DAY);
check('next day increments', s.streakDays === 2);
check('gap of two days shows 0', E.currentStreak(s, T0 + 4 * DAY) === 0);

// ---------------------------------------------------------------- session
console.log('quiz session');
const quizQs = c1.questions.map((q) => ({ question: q, isReview: false }));
const sess = E.startSession(c1.title, c1.id, quizQs, rnd, 'category');
let guard = 0, firstWrongDone = false;
while (E.current(sess) && guard++ < 100) {
  const e = E.current(sess);
  let correct = true;
  if (!firstWrongDone && e.attempt === 0) { correct = false; firstWrongDone = true; }
  E.recordFirstTry(sess, e, correct);
  E.advance(sess, correct, rnd);
}
const res = E.sessionResult(sess);
check('session ends (wrong answers are retried)', guard < 100 && !E.current(sess));
check('only the first try counts', res.correct === quizQs.length - 1 && res.total === quizQs.length, res);
check('completed fraction reaches 1', E.completedFraction(sess) === 1);
const mixed = E.startSession('x', c1.id, [...quizQs, { question: c2.questions[0], isReview: true }], rnd, 'category');
mixed.items.forEach((it) => { mixed.firstTry[it.question.id] = it.isReview ? false : true; });
check('mixed-in review questions are excluded from the pass score', E.sessionResult(mixed).score === 1 && E.sessionResult(mixed).passed === true);

// ---------------------------------------------------------------- stats
console.log('stats');
const ms = L.stats.mistakes(course, p);
check('mistakes list has the wrong-answered topic', ms.open.length === c1.questions.length, ms.open.length);
p.questions[c1.questions[0].id] = E.recordAnswer(p.questions[c1.questions[0].id], true, T0 + 3 * DAY);
const ms2 = L.stats.mistakes(course, p);
check('a later correct answer moves a mistake to resolved', ms2.resolved.length === 1 && ms2.open.length === c1.questions.length - 1);
const ov = L.stats.overview(course, p, T0 + 3 * DAY);
check('overview accuracy is a fraction', ov.accuracy > 0 && ov.accuracy < 1);
check('section stats cover all sections', L.stats.sectionStats(course, p).length === 6);

// ---------------------------------------------------------------- business cases
console.log('business cases');
const LIB = L.cases.LIBRARY;
const known = new Set(course.categories.map((c) => c.id));
check('exactly 10 cases', LIB.length === 10);
check('unique case ids', new Set(LIB.map((c) => c.id)).size === 10);
LIB.forEach((c) => {
  const errs = L.cases.validate(c, known);
  check(c.id + ' is valid and its tags exist in the course', errs.length === 0, errs);
});
check('every case has 2 decisions and 5 key points', LIB.every((c) => c.steps.length === 2 && c.written.keyPoints.length === 5));
check('correct answers are not always the same position', new Set(LIB.flatMap((c) => c.steps.map((s) => s.answer))).size >= 2);
const full = L.cases.scoreAttempt(LIB[0], LIB[0].steps.map((x) => x.answer), [1, 1, 1, 1, 1]);
check('perfect attempt scores 7/7', full.points === 7 && full.max === 7 && full.score === 1);
const half = L.cases.scoreAttempt(LIB[0], [LIB[0].steps[0].answer, 99], [1, 0, 0, 1, 0]);
check('partial attempt records misses', half.points === 3 && half.missedSteps.length === 1 && half.missedPoints.join() === '1,2,4', half);
check('tag scores add up to the max points (tags may repeat)', Object.values(full.tagScores).every(([e, a]) => e === a));
const cs0 = L.cases.nextCase(L.store.empty());
check('first case for a new learner is CASE-01', cs0.id === 'CASE-01');
const st2 = L.store.empty();
LIB.forEach((c, i) => { st2.cases[c.id] = { attempts: [{ t: T0 + i, score: i === 4 ? 0.2 : 0.9 }] }; });
check('after all are done, the weakest case is offered again', L.cases.nextCase(st2).id === 'CASE-05');
st2.cases['CASE-01'] = { attempts: [{ t: T0, score: 0.9, tagScores: { 'GB-06': [1, 2] }, missedPoints: [0] }] };
const cst = L.stats.caseStats(LIB, course, st2);
check('case stats find weak skill areas and gaps', cst.completed === 10 && cst.skillAreas[0].tag === 'GB-06' && cst.gaps.length === 1, cst.skillAreas[0]);

// ---------------------------------------------------------------- export
console.log('export');
const X = L.exporter;
const xs = L.store.empty();
xs.answers.push({ t: T0, q: course.questions[0].id, c: 1, k: 'quiz' });
E.applyAnswer(xs, course.questions[0].id, true, T0);
xs.cases['CASE-01'] = { attempts: [{ t: T0, score: 0.5, points: 3, max: 7, text: 'a, "quoted"\nline', tagScores: { 'GB-06': [1, 2] } }] };
const xt = X.build(course, xs, T0);
check('export has all 9 tables with column definitions', Object.keys(xt.tables).every((k) => X.COLUMNS[k]) && Object.keys(xt.tables).length === 9);
check('dimension tables are complete', xt.tables.categories.length === 32 && xt.tables.questions.length === 123);
check('answer row is linked to its lesson', xt.tables.answers[0].category_id === course.questions[0].categoryId && xt.tables.answers[0].correct === 1);
check('case tag scores are flattened', xt.tables.case_tag_scores.length === 1 && xt.tables.case_tag_scores[0].available === 2);
const csv = X.toCsv(xt.tables.case_attempts, X.COLUMNS.case_attempts);
check('CSV escapes commas, quotes and newlines', csv.includes('"a, ""quoted""\nline"'), csv);
check('JSON export is self-describing', xt.json.app === 'lss-green-belt-web' && xt.json.schema_version === 1);
const legacy = Object.assign(L.store.empty(), { answers: undefined });
check('export tolerates states saved before the answer log existed', X.build(course, legacy, T0).tables.answers.length === 0);

// ---------------------------------------------------------------- AI cases in statistics and export
console.log('AI cases');
const aiCase = JSON.parse(JSON.stringify(LIB[2])); aiCase.id = 'AI-test-1'; aiCase.title = 'Generated case'; aiCase.source = 'ai';
const sa = L.store.empty();
sa.aiCases[aiCase.id] = aiCase;
sa.cases[aiCase.id] = { attempts: [{ t: T0, score: 0.4, points: 3, max: 7, source: 'ai', tagScores: { 'GB-15': [0, 2] }, missedPoints: [1] }] };
const ca = L.stats.caseStats(LIB, course, sa);
check('AI cases count in skill areas and gaps but not in the "x of 10" total', ca.completed === 0 && ca.aiCompleted === 1 && ca.skillAreas[0].tag === 'GB-15' && ca.gaps.length === 1 && ca.total === 10, ca);
const xa = L.exporter.build(course, sa, T0).tables.case_attempts[0];
check('export names AI cases and marks their source', xa.case_title === 'Generated case' && xa.source === 'ai', xa);
check('statistics survive an AI case that was pruned from storage', L.stats.caseStats(LIB, course, Object.assign(L.store.empty(), { cases: sa.cases })).completed === 0);
check('new states have an aiCases store', typeof L.store.empty().aiCases === 'object');

// ---------------------------------------------------------------- AI hook
console.log('AI hook');
check('AI not configured by default', L.ai.isConfigured() === false);
const bad = { id: 'X', title: 't', situation: ['s'], steps: [{ q: 'q', options: ['a'], answer: 5, why: '', tags: [] }], written: {} };
check('validator rejects a malformed AI case', L.cases.validate(bad, known).length > 3);
L.ai.getCase(L.store.empty(), course).then((c) => {
  check('getCase returns a built-in case by default', c.id === 'CASE-01' && c.source === 'library' && !c.note);
  return L.ai.getCase(L.store.empty(), course, { preferAi: true });
}).then((c) => {
  check('asking for an AI case without a generator explains why and gives a built-in case', c.source === 'library' && /not configured/.test(c.note), c.note);
  return activityTests();
}).then(() => {
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
});

// ---------------------------------------------------------------- activity log
async function activityTests() {
  console.log('activity log');
  const st = L.store.empty();
  for (let i = 0; i < 305; i++) L.store.logActivity(st, { kind: 'export', info: 'n' + i });
  check('activity log keeps the latest 300 entries', st.activity.length === 300 && st.activity[299].info === 'n304');
  L.store.logActivity({}, { kind: 'x' });
  check('logging works on an old saved state without the field', true);

  L.config.AI_ENDPOINT = 'https://example.invalid';
  const goodCase = JSON.parse(JSON.stringify(L.cases.LIBRARY[0])); goodCase.id = 'AI-test-1';
  const realFetch = globalThis.fetch;
  const timing = { embedMs: 400, generateMs: 7200, attempts: 2, totalMs: 7700, model: 'm-test' };
  globalThis.fetch = async () => ({ ok: true, status: 200, headers: { get: (h) => (h === 'X-LSS-Timing' ? JSON.stringify(timing) : null) }, json: async () => goodCase });
  const s1 = L.store.empty();
  const c1 = await L.ai.getCase(s1, course, { preferAi: true });
  const a1 = s1.activity[0];
  check('a successful AI request is logged with browser and server timings', c1.source === 'ai' && a1.kind === 'ai_request' && a1.ok === true && typeof a1.ms === 'number' && a1.server.generateMs === 7200 && a1.case_id === 'AI-test-1', a1);

  globalThis.fetch = async () => ({ ok: false, status: 502, headers: { get: () => JSON.stringify({ attempts: 1 }) }, json: async () => ({ error: 'gemini_error', message: 'The AI service failed. Try again.' }) });
  const s2 = L.store.empty();
  const c2 = await L.ai.getCase(s2, course, { preferAi: true });
  const a2 = s2.activity[0];
  check('a failed AI request is logged with code, status and message, and a built-in case is returned', c2.source === 'library' && a2.ok === false && a2.code === 'gemini_error' && a2.status === 502 && /failed/.test(a2.message) && a2.server.attempts === 1, a2);

  globalThis.fetch = async () => { throw new TypeError('network down'); };
  const s3 = L.store.empty();
  await L.ai.getCase(s3, course, { preferAi: true });
  check('an unreachable generator is logged as network', s3.activity[0].ok === false && s3.activity[0].code === 'network');

  const ex = L.exporter.build(course, s2, T0).tables.activity;
  check('activity is exported with timings and error fields', ex.length === 1 && ex[0].kind === 'ai_request' && ex[0].ok === 0 && ex[0].http_status === 502 && ex[0].error_code === 'gemini_error' && ex[0].server_total_ms === '', ex[0]);
  const ex1 = L.exporter.build(course, s1, T0).tables.activity[0];
  check('successful request export has server timings', ex1.server_embed_ms === 400 && ex1.server_generate_ms === 7200 && ex1.attempts === 2 && ex1.model === 'm-test' && ex1.case_id === 'AI-test-1', ex1);
  globalThis.fetch = realFetch; L.config.AI_ENDPOINT = null;
}
