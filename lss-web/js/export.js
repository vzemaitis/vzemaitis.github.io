/*
 * Export for analysis. Builds flat tables from the learner's data (plus course dimension tables) so they can be
 * opened in Excel / Python or loaded into SQLite (tools/import_to_sqlite.py). No personal data is included.
 */
(function (G) {
  'use strict';
  const L = (G.LSS = G.LSS || {});

  const COLUMNS = {
    categories: ['category_id', 'section_level', 'section_name', 'title', 'coverage'],
    questions: ['question_id', 'category_id', 'text'],
    question_state: ['question_id', 'box', 'attempts', 'correct', 'lapses', 'last_at', 'due_at', 'last_wrong_at', 'recent_history'],
    answers: ['answered_at', 'question_id', 'category_id', 'correct', 'kind'],
    events: ['occurred_at', 'type', 'title', 'category_id', 'case_id', 'correct', 'total', 'score', 'passed'],
    category_progress: ['category_id', 'lesson_done', 'quizzes_taken', 'best_score', 'passed'],
    case_attempts: ['case_id', 'case_title', 'attempted_at', 'score', 'points', 'max_points', 'source', 'answer_text'],
    case_tag_scores: ['case_id', 'attempted_at', 'category_id', 'earned', 'available'],
    activity: ['occurred_at', 'kind', 'ok', 'total_ms', 'server_embed_ms', 'server_generate_ms', 'server_total_ms', 'attempts', 'model', 'http_status', 'error_code', 'message', 'case_id', 'info']
  };
  const DESCRIPTIONS = {
    categories: 'Lessons (dimension)', questions: 'Question bank (dimension)', question_state: 'Spaced-repetition state per question',
    answers: 'Every first-try answer', events: 'Quizzes, reviews and cases', category_progress: 'Lesson and quiz state',
    case_attempts: 'Business case attempts', case_tag_scores: 'Points per skill area in each case attempt',
    activity: 'Technical log: AI requests with timings, exports'
  };
  const iso = (t) => (t ? new Date(t).toISOString() : '');

  function caseTitle(state, id) {
    const c = (L.cases && L.cases.byId(id)) || (state.aiCases && state.aiCases[id]);
    return c ? c.title : '';
  }

  function build(course, state, now) {
    const categories = course.categories.map((c) => {
      const s = course.sectionOf(c.id);
      return { category_id: c.id, section_level: s.level, section_name: s.name, title: c.title, coverage: c.coverage };
    });
    const questions = course.questions.map((q) => ({ question_id: q.id, category_id: q.categoryId, text: q.text }));
    const question_state = Object.entries(state.questions).map(([id, s]) => ({
      question_id: id, box: s.box, attempts: s.attempts, correct: s.correct, lapses: s.lapses,
      last_at: iso(s.lastAt), due_at: iso(s.dueAt), last_wrong_at: iso(s.lastWrongAt), recent_history: s.history.map((h) => (h ? 1 : 0)).join('')
    }));
    const answers = (state.answers || []).map((a) => {
      const q = course.questionById[a.q];
      return { answered_at: iso(a.t), question_id: a.q, category_id: q ? q.categoryId : '', correct: a.c, kind: a.k };
    });
    const events = state.events.map((e) => ({
      occurred_at: iso(e.t), type: e.type, title: e.title, category_id: e.categoryId || '', case_id: e.caseId || '',
      correct: e.correct === undefined ? '' : e.correct, total: e.total === undefined ? '' : e.total,
      score: e.score === undefined ? '' : Math.round(e.score * 1000) / 1000, passed: e.passed === true ? 1 : e.passed === false ? 0 : ''
    }));
    const category_progress = Object.entries(state.categories).map(([id, c]) => ({
      category_id: id, lesson_done: c.lessonDone ? 1 : 0, quizzes_taken: c.quizzesTaken, best_score: Math.round(c.bestScore * 1000) / 1000, passed: c.passed ? 1 : 0
    }));
    const case_attempts = [], case_tag_scores = [];
    for (const [caseId, entry] of Object.entries(state.cases)) {
      for (const a of entry.attempts) {
        case_attempts.push({ case_id: caseId, case_title: caseTitle(state, caseId), attempted_at: iso(a.t), score: Math.round(a.score * 1000) / 1000, points: a.points, max_points: a.max, source: a.source || 'library', answer_text: a.text || '' });
        for (const [tag, [earned, available]] of Object.entries(a.tagScores || {})) {
          case_tag_scores.push({ case_id: caseId, attempted_at: iso(a.t), category_id: tag, earned, available });
        }
      }
    }
    const n = (v) => (v === undefined || v === null ? '' : v);
    const activity = (state.activity || []).map((a) => {
      const sv = a.server || {};
      return {
        occurred_at: iso(a.t), kind: a.kind, ok: a.ok === undefined ? '' : a.ok ? 1 : 0, total_ms: n(a.ms), server_embed_ms: n(sv.embedMs),
        server_generate_ms: n(sv.generateMs), server_total_ms: n(sv.totalMs), attempts: n(sv.attempts), model: n(sv.model), http_status: n(a.status),
        error_code: n(a.code), message: n(a.message), case_id: n(a.case_id), info: n(a.info)
      };
    });
    const tables = { categories, questions, question_state, answers, events, category_progress, case_attempts, case_tag_scores, activity };
    return { tables, json: Object.assign({ app: 'lss-green-belt-web', schema_version: 1, exported_at: iso(now) }, tables) };
  }

  function csvCell(v) {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCsv(rows, columns) {
    return [columns.join(',')].concat(rows.map((r) => columns.map((c) => csvCell(r[c])).join(','))).join('\r\n') + '\r\n';
  }

  function download(filename, mime, text) {
    const prefix = mime === 'text/csv' ? '﻿' : '';   // BOM so Excel reads UTF-8
    const url = G.URL.createObjectURL(new G.Blob([prefix + text], { type: mime + ';charset=utf-8' }));
    const a = G.document.createElement('a');
    a.href = url; a.download = filename; G.document.body.appendChild(a); a.click(); a.remove();
    G.setTimeout(() => G.URL.revokeObjectURL(url), 1000);
  }

  L.exporter = { COLUMNS, DESCRIPTIONS, build, toCsv, download };
})(globalThis);
