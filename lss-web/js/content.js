/*
 * Builds the course from two files:
 *   data/source_content.json  the primary source (never modified)
 *   data/extra_content.json   book-verification corrections, lesson notes and extra questions
 * Question ids: "<topic>-q0" is the source question, "<topic>-q1.." are the added ones.
 */
(function (G) {
  'use strict';
  const L = (G.LSS = G.LSS || {});

  function build(source, extra) {
    const levelOverrides = extra.level_overrides || {};
    const excluded = extra.excluded_questions || {};
    const referenceOverrides = extra.reference_overrides || {};
    const extraCategories = extra.categories || {};

    const categories = source.sections.map((s) => {
      const id = s.id;
      const ex = extraCategories[id] || {};
      const questions = [];

      const quiz = s.quiz;
      const sourceId = id + '-q0';
      if (quiz && !(sourceId in excluded)) {
        const keys = Object.keys(quiz.options).sort();
        questions.push({
          id: sourceId,
          categoryId: id,
          text: quiz.question,
          options: keys.map((k) => quiz.options[k]),
          correctIndex: keys.indexOf(quiz.answer),
          explanation: quiz.explanation
        });
      }
      (ex.questions || []).forEach((q, k) => {
        questions.push({
          id: id + '-q' + (k + 1),
          categoryId: id,
          text: q.q,
          options: q.o,
          correctIndex: q.a,
          explanation: q.e
        });
      });

      return {
        id,
        level: id in levelOverrides ? levelOverrides[id] : s.level,
        title: s.title,
        topics: s.topics || [],
        notes: ex.notes || [],
        referenceTable: Object.entries(s.reference_table || {}),
        formulas: s.formulas || [],
        bookReference: referenceOverrides[id] || s.book_reference || null,
        coverage: ex.coverage || 'book', // book | partial | beyond
        questions
      };
    });

    const sections = source.learning_levels.map((l) => ({
      level: l.level,
      name: l.name,
      goal: l.goal,
      categories: categories.filter((c) => c.level === l.level).sort((a, b) => (a.id < b.id ? -1 : 1))
    }));

    const questions = categories.flatMap((c) => c.questions);
    const categoryById = Object.fromEntries(categories.map((c) => [c.id, c]));
    const questionById = Object.fromEntries(questions.map((q) => [q.id, q]));
    const sectionOf = (categoryId) => sections.find((s) => s.categories.some((c) => c.id === categoryId));

    return { title: source.title, sections, categories, questions, categoryById, questionById, sectionOf };
  }

  function load() {
    if (!G.LSS_DATA) throw new Error('Content data not found. Run tools/build-data.py and check data/content-data.js.');
    return build(G.LSS_DATA.source, G.LSS_DATA.extra);
  }

  L.content = { build, load };
})(globalThis);
