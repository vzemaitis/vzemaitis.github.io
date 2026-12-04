/* UI: hash routing, drawer menu, lessons, quizzes, "Test my skills", statistics, history, mistakes. */
(function (G) {
  'use strict';
  const L = G.LSS, E = L.engine, S = L.stats, C = L.cases;
  const doc = G.document;
  const $view = doc.getElementById('view');

  const course = L.content.load();
  let state = L.store.load();
  let session = null;        // active quiz session
  let lastResult = null;     // result of the last quiz
  let run = null;            // active business case run
  let lastCase = null;       // { c, attempt, result } of the last finished case
  let historyFilter = 'all';
  let logFilter = 'all';
  let aiBusy = false;        // an AI case is being generated
  let aiNote = null;         // why the last AI request fell back to a built-in case

  // ------------------------------------------------------------ helpers
  const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const pct = (x) => Math.round(x * 100) + '%';
  const save = () => L.store.save(state);
  const now = () => Date.now();
  const bar = (x, cls) => `<div class="bar ${cls || ''}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(x * 100)}"><i style="width:${Math.round(x * 100)}%"></i></div>`;
  const scoreCls = (x) => (x >= 0.7 ? '' : x >= 0.4 ? 'warn' : 'bad');
  const fmtDate = (t) => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
  const go = (hash) => { if (G.location.hash === hash) render(); else G.location.hash = hash; };

  function logEvent(ev) {
    state.events.push(Object.assign({ t: now() }, ev));
    if (state.events.length > 500) state.events = state.events.slice(-500);
  }

  // ------------------------------------------------------------ drawer
  function openMistakeCount() { return S.mistakes(course, state).open.length; }

  function renderDrawer(route) {
    const open = openMistakeCount();
    const item = (href, ico, label, extra) =>
      `<a href="${href}" ${route === href ? 'aria-current="page"' : ''}><span class="ico" aria-hidden="true">${ico}</span>${label}${extra || ''}</a>`;
    doc.getElementById('drawer').innerHTML = `
      <h2>Menu</h2>
      ${item('#/', '🏠', 'Learning Hub')}
      <hr>
      <h2>Lean Six Sigma</h2>
      ${item('#/lss', '📚', 'Course')}
      ${item('#/cases', '🧪', 'Test my skills')}
      <hr>
      ${item('#/stats', '📊', 'Statistics')}
      ${item('#/history', '🕘', 'History')}
      ${item('#/mistakes', '❗', 'Mistakes', open ? `<span class="badge">${open}</span>` : '')}
      ${item('#/log', '🧾', 'Activity log')}
      ${item('#/export', '💾', 'Export data')}
      <hr>
      <button class="link" data-act="reset"><span class="ico" aria-hidden="true">↺</span>Reset progress</button>`;
    const streak = E.currentStreak(state, now());
    doc.getElementById('topbar-streak').textContent = streak ? `🔥 ${streak}` : '';
  }

  function setDrawer(open) {
    doc.body.classList.toggle('drawer-open', open);
    const btn = doc.querySelector('[data-act="drawer"]');
    btn.setAttribute('aria-expanded', String(open));
    if (open) { const first = doc.querySelector('#drawer a'); if (first) first.focus(); } else btn.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------ views: course
  // ------------------------------------------------------------ views: Learning Hub
  const HUB_COURSES = [
    { id: 'lss', icon: '6σ', title: 'Lean Six Sigma', sub: 'Green Belt: lessons, adaptive quizzes and business cases', href: '#/lss', ready: true },
    { id: 'secplus', icon: '🛡️', title: 'CompTIA Security+', sub: 'Security fundamentals and certification prep', ready: false },
    { id: 'netplus', icon: '🌐', title: 'CompTIA Network+', sub: 'Networking concepts and certification prep', ready: false },
    { id: 'sql', icon: '🗄️', title: 'SQL', sub: 'Querying and analysing data', ready: false }
  ];

  function viewHub() {
    const cards = HUB_COURSES.map((c) => {
      const inner = `<span class="hub-icon" aria-hidden="true">${c.icon}</span>
        <div class="grow"><h3 style="margin:0">${esc(c.title)}</h3><p class="muted small" style="margin:2px 0 0">${esc(c.sub)}</p>
        ${c.ready ? `<div style="margin-top:10px">${bar(E.courseProgress(course, state))}</div><p class="muted small" style="margin:6px 0 0">${pct(E.courseProgress(course, state))} complete</p>` : ''}</div>
        ${c.ready ? '<span class="chip">Open</span>' : '<span class="chip warn">Coming Soon!</span>'}`;
      return c.ready
        ? `<a class="card link hub-card" href="${c.href}"><div class="row">${inner}</div></a>`
        : `<div class="card hub-card disabled" aria-disabled="true"><div class="row">${inner}</div></div>`;
    }).join('');
    return `<h1>Learning Hub</h1><p class="muted">Choose a course. More courses are on the way.</p>${cards}`;
  }

  function viewHome() {
    const t = now();
    const progress = E.courseProgress(course, state);
    const nextCat = E.nextCategory(course, state);
    const due = E.dueCount(course, state, t);
    const weak = E.weakTopics(course, state, t);
    const answered = Object.keys(state.questions).length > 0;

    const sections = course.sections.map((sec) => {
      const p = E.sectionProgress(sec, state);
      return `<a class="card link" href="#/section/${sec.level}">
        <div class="row"><div class="grow"><h3>${sec.level}. ${esc(sec.name)}</h3><p class="muted small" style="margin:0">${esc(sec.goal)}</p></div>
        <span class="pct">${pct(p)}</span></div>
        <div style="margin-top:10px">${bar(p)}</div>
        <p class="muted small" style="margin:8px 0 0">${E.completedCount(sec.categories, state)} of ${sec.categories.length} lessons passed</p></a>`;
    }).join('');

    return `
      <h1>${esc(course.title)}</h1>
      <div class="card">
        <div class="row"><h2 class="grow" style="margin:0">Course progress</h2><span class="pct">${pct(progress)}</span></div>
        <div style="margin:10px 0 4px">${bar(progress)}</div>
        <div class="actions">
          ${nextCat ? `<a class="btn" href="#/lesson/${nextCat.id}">${answered ? 'Continue' : 'Start'}: ${esc(nextCat.title)}</a>` : '<span class="chip">All lessons passed 🎉</span>'}
          ${answered ? `<button class="btn secondary" data-act="start-review">Smart review${due ? ` (${due} due)` : ''}</button>` : ''}
        </div>
      </div>
      ${weak.length ? `<div class="alert"><b>Weak topics:</b> ${weak.slice(0, 4).map((w) => `<a href="#/lesson/${w.category.id}">${esc(w.category.title)}</a>`).join(', ')}. They come back automatically in reviews and new quizzes.</div>` : ''}
      <a class="card link" href="#/cases"><div class="row"><span style="font-size:1.8rem" aria-hidden="true">🧪</span><div class="grow"><h3 style="margin:0">Test my skills</h3><p class="muted small" style="margin:0">Realistic business cases: apply what you learned. ${C.LIBRARY.filter((c) => C.latest(state, c.id)).length} of ${C.LIBRARY.length} done.</p></div></div></a>
      <h2>Sections</h2>${sections}`;
  }

  function viewSection(level) {
    const sec = course.sections.find((s) => s.level === Number(level));
    if (!sec) return viewNotFound();
    const next = E.nextCategory(course, state);
    const rows = sec.categories.map((c) => {
      const cs = E.cState(state, c.id), p = E.categoryProgress(c, state);
      const cls = cs.passed ? 'done' : next && next.id === c.id ? 'next' : '';
      return `<a class="card link" href="#/lesson/${c.id}"><div class="row">
        <span class="status ${cls}" aria-hidden="true">${cs.passed ? '✓' : c.id.slice(3)}</span>
        <div class="grow"><h3 style="margin:0 0 6px">${esc(c.title)}</h3>${bar(p)}</div><span class="pct">${pct(p)}</span></div></a>`;
    }).join('');
    return `<p class="crumbs"><a href="#/lss">← Course</a></p>
      <h1>${sec.level}. ${esc(sec.name)}</h1><p class="muted">${esc(sec.goal)}</p>
      <div class="card"><div class="row"><span class="grow">Section progress</span><span class="pct">${pct(E.sectionProgress(sec, state))}</span></div><div style="margin-top:8px">${bar(E.sectionProgress(sec, state))}</div></div>${rows}`;
  }

  function viewLesson(id) {
    const c = course.categoryById[id];
    if (!c) return viewNotFound();
    const sec = course.sectionOf(id);
    const cs = E.cState(state, id);
    const health = E.topicHealth(c, state, now());
    const cov = c.coverage === 'beyond' ? '<span class="chip warn">Beyond the book</span>' : c.coverage === 'partial' ? '<span class="chip warn">Partly covered by the book</span>' : '';
    return `<div class="lesson">
      <p class="crumbs"><a href="#/lss">Course</a> / <a href="#/section/${sec.level}">${esc(sec.name)}</a></p>
      <h1>${esc(c.title)}</h1>
      <p>${cs.passed ? '<span class="chip">Passed</span> ' : ''}${health.isWeak ? '<span class="chip bad">Weak topic</span> ' : ''}${cov}</p>
      <div class="card"><h2>Key topics</h2><ul>${c.topics.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>
      ${c.notes.length ? `<div class="card"><h2>Lesson notes</h2><ul>${c.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>` : ''}
      ${c.referenceTable.length ? `<div class="card"><h2>Quick reference</h2><table class="kv"><tbody>${c.referenceTable.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(Array.isArray(v) ? v.join(', ') : v)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${c.formulas.length ? `<div class="card"><h2>Formulas</h2>${c.formulas.map((f) => `<code class="f">${esc(f)}</code>`).join('')}</div>` : ''}
      ${c.bookReference ? `<p class="muted small">Source: ${esc(c.bookReference)}</p>` : ''}
      <div class="actions"><button class="btn" data-act="start-quiz" data-id="${id}">Start quiz (${c.questions.length} questions)</button></div></div>`;
  }

  // ------------------------------------------------------------ quiz
  function startQuiz(categoryId) {
    const c = course.categoryById[categoryId];
    E.markLessonDone(state, categoryId);
    const base = c.questions.map((q) => ({ question: q, isReview: false }));
    const mix = E.mixInForQuiz(course, state, categoryId, now(), 2).map((q) => ({ question: q, isReview: true }));
    session = E.startSession(c.title, categoryId, base.concat(mix), null, 'category');
    session.picked = null;
    save(); go('#/quiz');
  }
  function startReview() {
    const qs = E.reviewQueue(course, state, now(), 10, 4);
    if (!qs.length) return go('#/lss');
    session = E.startSession('Smart review', null, qs.map((q) => ({ question: q, isReview: true })), null, 'review');
    session.picked = null; go('#/quiz');
  }
  function startMistakes() {
    const qs = S.mistakes(course, state).open.slice(0, 10).map((r) => r.question);
    if (!qs.length) return go('#/mistakes');
    session = E.startSession('Practice open mistakes', null, qs.map((q) => ({ question: q, isReview: true })), null, 'mistakes');
    session.picked = null; go('#/quiz');
  }

  function viewQuiz() {
    if (!session) return viewHomeRedirect();
    const e = E.current(session);
    if (!e) return finishQuiz();
    const picked = session.picked;
    const answered = picked !== null;
    const right = answered && picked === e.correctDisplayIndex;
    const opts = e.options.map((o, i) => {
      let cls = '';
      if (answered) cls = i === e.correctDisplayIndex ? 'right' : i === picked ? 'wrong' : '';
      return `<button class="opt ${cls}" data-act="answer" data-i="${i}" ${answered ? 'disabled' : ''}><span class="key">${i + 1}</span><span>${esc(o)}</span></button>`;
    }).join('');
    const fb = answered ? `<div class="feedback ${right ? 'ok' : 'no'}"><b>${right ? 'Correct!' : 'Not quite.'}</b> ${esc(e.item.question.explanation)}${right ? '' : '<br><span class="muted small">This question will come back shortly.</span>'}</div>
      <div class="actions"><button class="btn" data-act="next" id="next-btn">Continue</button></div>` : '';
    return `<div class="quizhead"><button class="icon-btn" data-act="quit-quiz" aria-label="Quit quiz">✕</button>${bar(E.completedFraction(session))}</div>
      <p class="muted small">${esc(session.title)}</p>
      ${e.item.isReview && session.kind === 'category' ? '<p class="review-tag"><span class="chip warn">Review from an earlier topic</span></p>' : ''}
      <div class="q-text">${esc(e.item.question.text)}</div><div class="opts">${opts}</div>${fb}`;
  }

  function answerQuiz(i) {
    const e = E.current(session);
    if (!e || session.picked !== null) return;
    session.picked = i;
    const correct = i === e.correctDisplayIndex;
    if (e.attempt === 0) {
      E.applyAnswer(state, e.item.question.id, correct, now());   // learning data: first try only
      state.answers.push({ t: now(), q: e.item.question.id, c: correct ? 1 : 0, k: session.kind === 'category' ? 'quiz' : session.kind });
      if (state.answers.length > 5000) state.answers = state.answers.slice(-5000);
      E.touchStreak(state, now());
    }
    E.recordFirstTry(session, e, correct);
    session.lastCorrect = correct;
    save(); render(true);
  }
  function nextQuiz() {
    if (session.picked === null) return;
    E.advance(session, session.lastCorrect);
    session.picked = null;
    render();
  }

  function finishQuiz() {
    const r = E.sessionResult(session);
    if (r.kind === 'category') E.applyQuizResult(state, r.categoryId, r.score);
    logEvent({ type: r.kind === 'category' ? 'quiz' : r.kind, title: r.title, categoryId: r.categoryId, correct: r.correct, total: r.total, score: r.score, passed: r.passed, missed: r.missed.map((q) => q.id) });
    save();
    lastResult = r; session = null;
    go('#/result');
    return '';
  }

  function viewResult() {
    const r = lastResult;
    if (!r) return viewHomeRedirect();
    const next = E.nextCategory(course, state);
    const head = r.kind === 'category' ? (r.passed ? 'Lesson passed! 🎉' : 'Not passed yet') : 'Session complete';
    return `<div class="card center"><div class="score-ring" style="--p:${Math.round(r.score * 100)}"><span>${pct(r.score)}</span></div>
      <h1>${head}</h1><p class="muted">${r.correct} of ${r.total} correct on the first try${r.kind === 'category' ? ` · pass mark ${pct(E.K.PASS_SCORE)}` : ''}</p></div>
      ${r.missed.length ? `<div class="card"><h2>Review these</h2>${r.missed.map((q) => `<p><b>${esc(q.text)}</b><br><span class="muted small">${esc(q.explanation)}</span></p>`).join('')}</div>` : ''}
      <div class="actions">
        ${r.kind === 'category' && !r.passed ? `<button class="btn" data-act="start-quiz" data-id="${r.categoryId}">Try again</button>` : ''}
        ${r.kind === 'category' && r.passed && next ? `<a class="btn" href="#/lesson/${next.id}">Next lesson</a>` : ''}
        ${r.missed.length ? '<button class="btn secondary" data-act="start-mistakes">Practice mistakes</button>' : ''}
        <a class="btn secondary" href="#/lss">Back to course</a></div>`;
  }

  // ------------------------------------------------------------ test my skills
  function viewCases() {
    const cs = S.caseStats(C.LIBRARY, course, state);
    const rows = C.LIBRARY.map((c) => {
      const a = C.latest(state, c.id);
      const tries = state.cases[c.id] ? state.cases[c.id].attempts.length : 0;
      return `<div class="card"><div class="row wrap"><div class="grow"><h3 style="margin:0">${esc(c.id.replace('CASE-', ''))}. ${esc(c.title)}</h3>
        <p class="muted small" style="margin:2px 0 0">${esc(c.industry)} · ${esc(c.phase)} · ${'●'.repeat(c.difficulty)}${'○'.repeat(3 - c.difficulty)}</p></div>
        ${a ? `<span class="chip ${scoreCls(a.score) === '' ? '' : scoreCls(a.score)}">${pct(a.score)}${tries > 1 ? ` · ${tries}×` : ''}</span>` : '<span class="chip warn">New</span>'}
        <button class="btn secondary" data-act="start-case" data-id="${c.id}">${a ? 'Retry' : 'Start'}</button></div></div>`;
    }).join('');
    const next = C.nextCase(state);
    return `<h1>Test my skills</h1>
      <p class="muted">Each case is a realistic business situation. You make two decisions, write your own approach, compare it with a model answer and tick the key points you covered. Cases are shown one at a time.</p>
      <div class="card"><div class="row wrap"><div class="grow"><b>${cs.completed} of ${cs.total} cases done</b>${cs.averageScore !== null ? `<br><span class="muted small">Average score ${pct(cs.averageScore)}${cs.aiCompleted ? ' (including AI cases)' : ''}</span>` : ''}</div>
      <button class="btn" data-act="start-case" data-id="${next.id}">${cs.completed === 0 ? 'Start first case' : cs.completed < cs.total ? 'Next new case' : 'Retry weakest case'}</button></div>
      <div style="margin-top:10px">${bar(cs.total ? cs.completed / cs.total : 0)}</div></div>
      ${aiPanel(cs)}
      ${rows}
      ${aiRows()}`;
  }

  function aiPanel(cs) {
    if (!L.ai.isConfigured()) {
      return '<div class="card"><h3 style="margin:0 0 4px">AI-generated cases</h3><p class="muted small" style="margin:0">Not switched on yet. When a case generator is configured (see docs/AI_INTEGRATION.md), you can generate new cases here from your weak topics and the lesson material.</p></div>';
    }
    const weak = E.weakTopics(course, state, now()).slice(0, 3).map((w) => w.category.title);
    return `<div class="card"><div class="row wrap"><div class="grow"><h3 style="margin:0">Generate a new case with AI</h3>
      <p class="muted small" style="margin:2px 0 0">Built from ${weak.length ? 'your weak topics (' + esc(weak.join(', ')) + ')' : 'a mix of lessons'} and the course material. Takes up to a minute and uses a small free quota. AI can make mistakes: check the numbers. ${cs.aiCompleted ? cs.aiCompleted + ' AI case(s) done.' : ''}</p></div>
      <button class="btn" data-act="start-ai-case" ${aiBusy ? 'disabled' : ''}>${aiBusy ? 'Generating…' : 'Generate case'}</button></div>
      ${aiNote ? `<p class="alert" style="margin:12px 0 0" role="alert">${esc(aiNote)} <button class="btn secondary" data-act="start-case" data-id="">Start a built-in case instead</button></p>` : ''}</div>`;
  }

  function aiRows() {
    const list = Object.values(state.aiCases || {}).filter((c) => C.latest(state, c.id)).reverse();
    if (!list.length) return '';
    return '<h2>AI-generated cases you did</h2>' + list.map((c) => {
      const a = C.latest(state, c.id);
      return `<div class="card"><div class="row wrap"><div class="grow"><h3 style="margin:0">${esc(c.title)}</h3><p class="muted small" style="margin:2px 0 0">${esc(c.industry)} · AI-generated · ${fmtDate(a.t)}</p></div>
        <span class="chip ${scoreCls(a.score)}">${pct(a.score)}</span><button class="btn secondary" data-act="start-case" data-id="${esc(c.id)}">Retry</button></div></div>`;
    }).join('');
  }

  async function startAiCase() {
    if (aiBusy) return;
    aiBusy = true; aiNote = null; render(true);
    let c;
    try { c = await L.ai.getCase(state, course, { preferAi: true }); } finally { aiBusy = false; }
    if (c.source !== 'ai') { aiNote = (c.note || 'The AI case could not be created.') + ' Nothing was lost.'; save(); render(true); return; }
    state.aiCases = state.aiCases || {};
    state.aiCases[c.id] = c;
    const keys = Object.keys(state.aiCases);
    if (keys.length > 30) delete state.aiCases[keys[0]];
    save();
    run = { c, stage: 'step', i: 0, picked: null, mc: [], text: '', ticks: c.written.keyPoints.map(() => false) };
    go('#/case');
  }

  function startCase(id) {
    const base = id ? (C.byId(id) || (state.aiCases || {})[id]) : C.nextCase(state);
    if (!base) return go('#/cases');
    const c = Object.assign({ source: 'library' }, base);
    aiNote = null;
    run = { c, stage: 'step', i: 0, picked: null, mc: [], text: '', ticks: c.written.keyPoints.map(() => false) };
    go('#/case');
  }

  function aiSourceNote(c) {
    if (c.source !== 'ai') return '';
    const src = (c.sources || []).map((s) => `<a href="#/lesson/${esc(s.id)}">${esc(s.title)}</a>`).join(', ');
    return `<p class="alert small" style="margin:0 0 12px">AI-generated case. It can contain mistakes: verify the numbers yourself.${src ? ` Built from lesson material: ${src}.` : ''}</p>`;
  }

  function viewCase() {
    if (!run) return viewHomeRedirect();
    const c = run.c, nSteps = c.steps.length;
    const totalStages = nSteps + 2;
    const pos = run.stage === 'step' ? run.i : run.stage === 'write' ? nSteps : nSteps + 1;
    const stepper = `<div class="stepper" aria-label="Step ${pos + 1} of ${totalStages}">${Array.from({ length: totalStages }, (_, k) => `<span class="${k <= pos ? 'on' : ''}"></span>`).join('')}</div>`;
    const top = `<div class="row"><button class="icon-btn" data-act="quit-case" aria-label="Leave case">✕</button><p class="muted small grow" style="margin:0">${esc(c.industry)} · ${esc(c.phase)}</p></div>${stepper}`;
    const situation = `<div class="card">${aiSourceNote(c)}<h2>${esc(c.title)}</h2><p><i>${esc(c.role)}</i></p>${c.situation.map((p) => `<p>${esc(p)}</p>`).join('')}
      ${c.facts && c.facts.length ? `<table class="kv case-facts"><tbody>${c.facts.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>` : ''}</div>`;

    if (run.stage === 'step') {
      const s = c.steps[run.i];
      const answered = run.picked !== null;
      const opts = s.options.map((o, i) => {
        const cls = answered ? (i === s.answer ? 'right' : i === run.picked ? 'wrong' : '') : '';
        return `<button class="opt ${cls}" data-act="case-answer" data-i="${i}" ${answered ? 'disabled' : ''}><span class="key">${LETTERS[i]}</span><span>${esc(o)}</span></button>`;
      }).join('');
      const fb = answered ? `<div class="feedback ${run.picked === s.answer ? 'ok' : 'no'}"><b>${run.picked === s.answer ? 'Correct!' : 'Not quite.'}</b> ${esc(s.why)}</div>
        <div class="actions"><button class="btn" data-act="case-next" id="next-btn">${run.i + 1 < nSteps ? 'Next decision' : 'Write your approach'}</button></div>` : '';
      return `${top}${run.i === 0 ? situation : `<details class="card"><summary><b>${esc(c.title)}</b> (situation)</summary>${c.situation.map((p) => `<p>${esc(p)}</p>`).join('')}</details>`}
        <h2>Decision ${run.i + 1} of ${nSteps}</h2><div class="q-text">${esc(s.q)}</div><div class="opts">${opts}</div>${fb}`;
    }

    if (run.stage === 'write') {
      return `${top}<details class="card"><summary><b>${esc(c.title)}</b> (situation)</summary>${c.situation.map((p) => `<p>${esc(p)}</p>`).join('')}</details>
        <h2>Your approach</h2><p>${esc(c.written.prompt)}</p>
        <textarea id="case-text" placeholder="Type your approach here…" aria-label="Your approach">${esc(run.text)}</textarea>
        <p class="muted small" id="case-count"></p>
        <div class="actions"><button class="btn" data-act="case-compare" id="compare-btn" disabled>Compare with the model answer</button></div>`;
    }

    // compare
    return `${top}<h2>Compare and self-assess</h2><p class="muted">Read the model answer, then tick every key point that your own answer covered. Be honest: this is how the statistics find your weak areas.</p>
      <h3>Your answer</h3><div class="yours">${esc(run.text)}</div>
      <h3>Model answer</h3><div class="model">${c.written.modelAnswer.map((p) => `<p>${esc(p)}</p>`).join('')}</div>
      <h3>Key points: did you cover them?</h3>
      ${c.written.keyPoints.map((k, i) => `<label class="kp ${run.ticks[i] ? 'on' : ''}"><input type="checkbox" data-act="case-tick" data-i="${i}" ${run.ticks[i] ? 'checked' : ''}><span>${esc(k.text)}</span></label>`).join('')}
      <div class="actions"><button class="btn" data-act="case-finish">See my result</button></div>`;
  }

  function finishCase() {
    const c = run.c;
    const r = C.scoreAttempt(c, run.mc, run.ticks);
    const attempt = { t: now(), points: r.points, max: r.max, score: r.score, mc: run.mc.slice(), ticks: run.ticks.slice(), text: run.text, tagScores: r.tagScores, missedSteps: r.missedSteps, missedPoints: r.missedPoints, source: c.source || 'library' };
    const entry = state.cases[c.id] || (state.cases[c.id] = { attempts: [] });
    entry.attempts.push(attempt);
    E.touchStreak(state, now());
    logEvent({ type: 'case', caseId: c.id, title: c.title, score: r.score, points: r.points, total: r.max, missed: [], source: c.source || 'library' });
    save();
    lastCase = { c, attempt, r };
    run = null;
    go('#/case-result');
  }

  function viewCaseResult() {
    if (!lastCase) return viewHomeRedirect();
    const { c, attempt: a, r } = lastCase;
    const lessonLink = (tags) => tags.map((t) => course.categoryById[t] ? `<a href="#/lesson/${t}">${esc(course.categoryById[t].title)}</a>` : '').filter(Boolean).join(', ');
    const missedSteps = r.missedSteps.map((i) => c.steps[i]);
    const missedPts = r.missedPoints.map((i) => c.written.keyPoints[i]);
    const verdict = a.score >= 0.85 ? 'Excellent: you applied the tools like a Green Belt.' : a.score >= 0.6 ? 'Good, with some gaps to close.' : 'Needs more practice. Review the linked lessons and retry.';
    return `<div class="card center"><div class="score-ring" style="--p:${Math.round(a.score * 100)}"><span>${pct(a.score)}</span></div>
      ${aiSourceNote(c)}<h1>${esc(c.title)}</h1><p class="muted">${a.points} of ${a.max} points · decisions ${r.mcCorrect}/${r.mcTotal} · key points ${r.keyHit}/${r.keyTotal}</p><p>${verdict}</p></div>
      ${missedSteps.length ? `<div class="card"><h2>Decisions to revisit</h2>${missedSteps.map((s) => `<p><b>${esc(s.q)}</b><br>Correct: ${esc(s.options[s.answer])}<br><span class="muted small">${esc(s.why)}</span><br><span class="small">Lesson: ${lessonLink(s.tags)}</span></p>`).join('')}</div>` : ''}
      ${missedPts.length ? `<div class="card"><h2>Key points you missed</h2><ul>${missedPts.map((k) => `<li>${esc(k.text)} <span class="small">(${lessonLink(k.tags)})</span></li>`).join('')}</ul></div>` : '<div class="card"><p>You covered every key point. 👏</p></div>'}
      <div class="actions"><button class="btn" data-act="start-case" data-id="">Next case</button><button class="btn secondary" data-act="start-case" data-id="${c.id}">Retry this case</button><a class="btn secondary" href="#/cases">All cases</a></div>`;
  }

  // ------------------------------------------------------------ statistics, history, mistakes
  function statsTabs(route) {
    const t = (h, l) => `<a href="${h}" ${route === h ? 'aria-current="page"' : ''}>${l}</a>`;
    return `<div class="tabs">${t('#/stats', 'Overview')}${t('#/history', 'History')}${t('#/mistakes', 'Mistakes')}${t('#/log', 'Activity log')}${t('#/export', 'Export')}</div>`;
  }

  function viewStats() {
    const t = now();
    const o = S.overview(course, state, t);
    const secs = S.sectionStats(course, state);
    const weak = E.weakTopics(course, state, t);
    const cs = S.caseStats(C.LIBRARY, course, state);
    const tile = (v, l) => `<div class="tile"><b>${v}</b><span>${l}</span></div>`;
    return `<h1>Statistics</h1>${statsTabs('#/stats')}
      <div class="grid">${tile(pct(o.courseProgress), 'Course progress')}${tile(`${o.lessonsPassed}/${o.lessonsTotal}`, 'Lessons passed')}${tile(o.questionsAnswered, 'Questions answered')}${tile(o.accuracy === null ? '–' : pct(o.accuracy), 'Accuracy')}${tile(o.streak, 'Day streak')}${tile(o.due, 'Due for review')}</div>
      <div class="card bars"><h2>Sections</h2>${secs.map((s) => `<div class="row"><span class="label">${s.section.level}. ${esc(s.section.name)}</span>${bar(s.progress)}<span class="pct">${pct(s.progress)}</span></div>`).join('')}</div>
      <div class="card"><h2>Weak topics</h2>${weak.length ? weak.map((w) => `<div class="hist"><div class="grow"><a href="#/lesson/${w.category.id}"><b>${esc(w.category.title)}</b></a><br><span class="muted small">${pct(w.accuracy)} recent accuracy over ${w.attempts} answers</span></div><span class="chip bad">${pct(w.weakness)} weak</span></div>`).join('') : '<p class="muted">No weak topics detected yet. Take a few quizzes and they will show up here.</p>'}</div>
      <div class="card bars"><h2>Business cases (Test my skills)</h2>
        ${cs.done.length === 0 ? '<p class="muted">No cases done yet. <a href="#/cases">Try one</a>.</p>' : `<p>${cs.completed} of ${cs.total} built-in cases done${cs.aiCompleted ? ` + ${cs.aiCompleted} AI-generated` : ''} · average score ${pct(cs.averageScore)}</p>
        <h3>Skill areas, weakest first</h3>${cs.skillAreas.slice(0, 8).map((s) => `<div class="row"><a class="label" href="#/lesson/${s.tag}">${esc(s.category.title)}</a>${bar(s.pct, scoreCls(s.pct))}<span class="pct">${pct(s.pct)}</span></div>`).join('')}
        ${cs.gaps.length ? `<h3>Recurring gaps</h3><ul>${cs.gaps.slice(0, 5).map((g) => `<li>${esc(g.text)}</li>`).join('')}</ul>` : ''}`}</div>`;
  }

  function eventRow(ev) {
    const label = ev.type === 'case' && ev.source === 'ai' ? 'AI business case' : { quiz: 'Lesson quiz', review: 'Smart review', mistakes: 'Mistake practice', case: 'Business case' }[ev.type] || ev.type;
    const icon = { quiz: '📘', review: '🔁', mistakes: '❗', case: '🧪' }[ev.type] || '•';
    const detail = ev.type === 'case' ? `${ev.points}/${ev.total} points` : `${ev.correct}/${ev.total} correct${ev.passed === true ? ' · passed' : ev.passed === false ? ' · not passed' : ''}`;
    return `<div class="hist"><span style="font-size:1.4rem" aria-hidden="true">${icon}</span><div class="grow"><b>${esc(ev.title)}</b><br><span class="muted small">${label} · ${fmtDate(ev.t)} · ${detail}</span></div><span class="chip ${scoreCls(ev.score)}">${pct(ev.score)}</span></div>`;
  }

  function viewHistory() {
    const f = historyFilter;
    const evs = state.events.filter((e) => f === 'all' || (f === 'quizzes' && e.type !== 'case') || (f === 'cases' && e.type === 'case')).slice().reverse();
    const chip = (k, l) => `<button data-act="filter" data-k="${k}" aria-pressed="${f === k}">${l}</button>`;
    return `<h1>History</h1>${statsTabs('#/history')}<div class="filters">${chip('all', 'All')}${chip('quizzes', 'Quizzes and reviews')}${chip('cases', 'Business cases')}</div>
      <div class="card">${evs.length ? evs.map(eventRow).join('') : '<div class="empty">Nothing here yet. Finish a quiz or a business case and it will appear in this list.</div>'}</div>`;
  }

  function mistakeCard(m) {
    const q = m.question;
    return `<div class="card mistake"><span class="chip">${esc(m.category.title)}</span>
      <p style="margin:8px 0 4px"><b>${esc(q.text)}</b></p><div class="ans">Correct answer: <b>${esc(q.options[q.correctIndex])}</b></div>
      <p class="muted small">${esc(q.explanation)}</p><p class="small muted">Wrong ${m.wrong}× of ${m.attempts} · last mistake ${fmtDate(m.lastWrongAt)} · <a href="#/lesson/${m.category.id}">Open lesson</a></p></div>`;
  }

  function viewMistakes() {
    const m = S.mistakes(course, state);
    return `<h1>Mistakes</h1>${statsTabs('#/mistakes')}
      ${m.open.length ? `<div class="actions" style="margin:0 0 14px"><button class="btn" data-act="start-mistakes">Practice open mistakes (${Math.min(10, m.open.length)})</button></div>` : ''}
      <h2>Open (${m.open.length})</h2><p class="muted small">Your latest first attempt at these questions was wrong.</p>
      ${m.open.length ? m.open.map(mistakeCard).join('') : '<div class="card empty">No open mistakes. 🎉</div>'}
      ${m.resolved.length ? `<h2>Resolved (${m.resolved.length})</h2><p class="muted small">Answered wrong before, correct last time.</p>${m.resolved.map(mistakeCard).join('')}` : ''}`;
  }

  function viewExport() {
    const t = L.exporter.build(course, state, now());
    const rows = Object.entries(t.tables).map(([name, r]) => `<div class="hist"><div class="grow"><b>${name}.csv</b><br><span class="muted small">${esc(L.exporter.DESCRIPTIONS[name])} · ${r.length} rows</span></div><button class="btn secondary" data-act="export-csv" data-k="${name}">Download</button></div>`).join('');
    return `<h1>Export data</h1>${statsTabs('#/export')}
      <p class="muted">Your data stays in this browser. Export it to analyse in Excel, Python or SQLite (see <code>docs/analytics/</code>).</p>
      <div class="card"><div class="row wrap"><div class="grow"><b>Everything as one JSON file</b><br><span class="muted small">Best for the SQLite importer (<code>tools/import_to_sqlite.py</code>).</span></div><button class="btn" data-act="export-json">Download JSON</button></div></div>
      <div class="card"><h2>Individual CSV files</h2>${rows}</div>`;
  }


  // ------------------------------------------------------------ activity log (AI request timings and other activity)
  const fmtMs = (ms) => (ms == null ? '–' : ms >= 1000 ? (ms / 1000).toFixed(1) + ' s' : Math.round(ms) + ' ms');

  function logRows() {
    const rows = [];
    (state.activity || []).forEach((a) => rows.push({ t: a.t, group: a.kind === 'ai_request' ? 'ai' : 'other', a }));
    state.events.forEach((ev) => rows.push({ t: ev.t, group: 'learning', ev }));
    return rows.sort((x, y) => y.t - x.t);
  }

  function logRow(r) {
    if (r.ev) {
      const ev = r.ev;
      const label = ev.type === 'case' ? (ev.source === 'ai' ? 'AI business case finished' : 'Business case finished') : { quiz: 'Lesson quiz finished', review: 'Smart review finished', mistakes: 'Mistake practice finished' }[ev.type] || ev.type;
      return `<div class="hist"><span style="font-size:1.3rem" aria-hidden="true">${ev.type === 'case' ? '🧪' : '📘'}</span><div class="grow"><b>${label}</b><br><span class="muted small">${fmtDate(ev.t)} · ${esc(ev.title)} · ${pct(ev.score)}</span></div></div>`;
    }
    const a = r.a;
    if (a.kind === 'ai_request') {
      const sv = a.server || {};
      const parts = [`total ${fmtMs(a.ms)}`];
      if (sv.embedMs != null) parts.push(`embedding ${fmtMs(sv.embedMs)}`);
      if (sv.generateMs != null) parts.push(`generation ${fmtMs(sv.generateMs)}`);
      if (sv.attempts) parts.push(`${sv.attempts} attempt${sv.attempts > 1 ? 's' : ''}`);
      if (sv.model) parts.push(esc(sv.model));
      const err = a.ok ? '' : `<br><span class="small" style="color:var(--bad,#b3261e)">${esc(a.code || 'error')}${a.status ? ' (HTTP ' + a.status + ')' : ''}: ${esc(a.message || '')}</span>`;
      return `<div class="hist"><span style="font-size:1.3rem" aria-hidden="true">${a.ok ? '✅' : '⚠️'}</span><div class="grow"><b>AI case request ${a.ok ? 'succeeded' : 'failed'}</b><br><span class="muted small">${fmtDate(a.t)} · ${parts.join(' · ')}</span>${err}</div></div>`;
    }
    return `<div class="hist"><span style="font-size:1.3rem" aria-hidden="true">💾</span><div class="grow"><b>${esc(a.kind === 'export' ? 'Data exported' : a.kind)}</b><br><span class="muted small">${fmtDate(a.t)}${a.info ? ' · ' + esc(a.info) : ''}</span></div></div>`;
  }

  function viewLog() {
    const all = logRows();
    const ai = all.filter((r) => r.group === 'ai').map((r) => r.a);
    const okAi = ai.filter((a) => a.ok);
    const mss = okAi.map((a) => a.ms).sort((x, y) => x - y);
    const median = mss.length ? mss[Math.floor((mss.length - 1) / 2)] : null;
    const f = logFilter;
    const rows = all.filter((r) => f === 'all' || r.group === f).slice(0, 200);
    const chip = (k, l) => `<button data-act="log-filter" data-k="${k}" aria-pressed="${f === k}">${l}</button>`;
    const summary = ai.length
      ? `<div class="card"><h2>AI requests</h2><p class="muted small" style="margin-top:0">Time is measured in this browser; embedding, generation and attempts are measured inside the Worker.</p>
          <div class="row wrap"><span class="chip">${ai.length} requests</span><span class="chip">${okAi.length} succeeded</span><span class="chip">${ai.length - okAi.length} failed</span><span class="chip">median ${fmtMs(median)} (successful)</span><span class="chip">slowest ${fmtMs(Math.max(...ai.map((a) => a.ms)))}</span></div></div>`
      : '<div class="card"><h2>AI requests</h2><p class="muted">No AI requests yet. They are listed here with their timings once you generate a case.</p></div>';
    return `<h1>Activity log</h1>${statsTabs('#/log')}${summary}
      <div class="filters">${chip('all', 'All')}${chip('ai', 'AI requests')}${chip('learning', 'Learning')}${chip('other', 'Other')}</div>
      <div class="card">${rows.length ? rows.map(logRow).join('') : '<div class="empty">Nothing here yet.</div>'}</div>
      <p class="muted small">Latest 300 technical entries and 500 learning events are kept in this browser. The same data is in Export data (table <code>activity</code>).</p>`;
  }

  function viewNotFound() { return '<div class="card empty"><h2>Page not found</h2><a class="btn" href="#/">Learning Hub</a></div>'; }
  function viewHomeRedirect() { G.setTimeout(() => go('#/lss'), 0); return ''; }

  // ------------------------------------------------------------ router
  const routes = [
    [/^\/$/, viewHub], [/^\/lss$/, viewHome], [/^\/section\/(\d+)$/, viewSection], [/^\/lesson\/(GB-\d+)$/, viewLesson],
    [/^\/quiz$/, viewQuiz], [/^\/result$/, viewResult],
    [/^\/cases$/, viewCases], [/^\/case$/, viewCase], [/^\/case-result$/, viewCaseResult],
    [/^\/stats$/, viewStats], [/^\/log$/, viewLog], [/^\/export$/, viewExport], [/^\/history$/, viewHistory], [/^\/mistakes$/, viewMistakes]
  ];

  function render(keepScroll) {
    const path = (G.location.hash || '#/').slice(1) || '/';
    let html = null;
    for (const [re, fn] of routes) { const m = path.match(re); if (m) { html = fn(m[1]); break; } }
    if (html === null) html = viewNotFound();
    $view.innerHTML = html;
    renderDrawer('#' + path);
    if (path !== '/case' && path !== '/quiz') { /* nothing */ }
    if (!keepScroll) { G.scrollTo(0, 0); }
    afterRender(path);
  }

  function afterRender(path) {
    if (path === '/case' && run && run.stage === 'write') {
      const ta = doc.getElementById('case-text'), btn = doc.getElementById('compare-btn'), cnt = doc.getElementById('case-count');
      const upd = () => { run.text = ta.value; const n = ta.value.trim().length; btn.disabled = n < 20; cnt.textContent = n < 20 ? `Write at least 20 characters (${n})` : `${n} characters`; };
      ta.addEventListener('input', upd); upd();
    }
    const nb = doc.getElementById('next-btn');
    if (nb) nb.focus({ preventScroll: false });
  }

  // ------------------------------------------------------------ events
  doc.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-act]');
    if (!el) { if (ev.target.closest('.drawer a')) setDrawer(false); return; }
    const act = el.dataset.act, i = Number(el.dataset.i);
    switch (act) {
      case 'drawer': setDrawer(!doc.body.classList.contains('drawer-open')); break;
      case 'drawer-close': setDrawer(false); break;
      case 'reset':
        setDrawer(false);
        if (G.confirm('Delete all progress, statistics, history and mistakes on this device?')) { state = L.store.reset(); session = run = lastResult = lastCase = null; go('#/'); render(); }
        break;
      case 'start-quiz': startQuiz(el.dataset.id); break;
      case 'start-review': startReview(); break;
      case 'start-mistakes': startMistakes(); break;
      case 'answer': answerQuiz(i); break;
      case 'next': nextQuiz(); break;
      case 'quit-quiz': if (G.confirm('Leave this quiz? Answers you already gave are kept.')) { session = null; save(); go('#/lss'); } break;
      case 'start-case': startCase(el.dataset.id || null); break;
      case 'start-ai-case': startAiCase(); break;
      case 'case-answer': if (run.picked === null) { run.picked = i; run.mc[run.i] = i; render(true); } break;
      case 'case-next':
        run.picked = null;
        if (run.i + 1 < run.c.steps.length) run.i++; else run.stage = 'write';
        render(); break;
      case 'case-compare': run.stage = 'compare'; render(); break;
      case 'case-tick': run.ticks[i] = el.checked; el.closest('.kp').classList.toggle('on', el.checked); break;
      case 'case-finish': finishCase(); break;
      case 'quit-case': if (G.confirm('Leave this case? Your progress in it will be lost.')) { run = null; go('#/cases'); } break;
      case 'export-json': L.store.logActivity(state, { kind: 'export', info: 'JSON' }); save(); L.exporter.download('lss-export.json', 'application/json', JSON.stringify(L.exporter.build(course, state, now()).json, null, 2)); break;
      case 'export-csv': { L.store.logActivity(state, { kind: 'export', info: el.dataset.k + '.csv' }); save(); const t = L.exporter.build(course, state, now()); L.exporter.download(el.dataset.k + '.csv', 'text/csv', L.exporter.toCsv(t.tables[el.dataset.k], L.exporter.COLUMNS[el.dataset.k])); break; }
      case 'filter': historyFilter = el.dataset.k; render(true); break;
      case 'log-filter': logFilter = el.dataset.k; render(true); break;
    }
  });

  doc.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && doc.body.classList.contains('drawer-open')) { setDrawer(false); return; }
    const tag = (ev.target.tagName || '').toLowerCase();
    if (tag === 'textarea' || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const path = G.location.hash.slice(1);
    if (path === '/quiz' && session) {
      const e = E.current(session);
      if (session.picked === null && e && /^[1-9]$/.test(ev.key) && Number(ev.key) <= e.options.length) answerQuiz(Number(ev.key) - 1);
      else if (session.picked !== null && ev.key === 'Enter' && tag !== 'button') nextQuiz();
    }
  });

  G.addEventListener('hashchange', () => { setDrawerQuiet(); render(); });
  function setDrawerQuiet() { doc.body.classList.remove('drawer-open'); doc.querySelector('[data-act="drawer"]').setAttribute('aria-expanded', 'false'); }

  render();
  G.LSS.app = { render, getState: () => state };
})(globalThis);
