/* The business-case format, the generation prompt, and validation. Keep validateCase in step with js/cases.js (tests compare them). */
export const INDUSTRIES = ['Healthcare', 'Banking', 'Insurance', 'Retail', 'Logistics', 'Telecommunications', 'Food manufacturing',
  'Automotive supplier', 'Software support', 'Hospitality', 'Energy utility', 'Public sector service', 'E-commerce', 'Pharmaceutical'];

const str = { type: 'string' };
export function caseSchema(allowedTags) {
  const tags = { type: 'array', items: { type: 'string', enum: allowedTags }, minItems: 1 };
  return {
    type: 'object',
    properties: {
      title: str, industry: str, difficulty: { type: 'integer', minimum: 1, maximum: 3 }, phase: str, role: str,
      situation: { type: 'array', items: str, minItems: 1, maxItems: 3 },
      facts: { type: 'array', items: { type: 'object', properties: { label: str, value: str }, required: ['label', 'value'] }, minItems: 3, maxItems: 8 },
      steps: {
        type: 'array', minItems: 2, maxItems: 2,
        items: { type: 'object', properties: { q: str, options: { type: 'array', items: str, minItems: 4, maxItems: 4 }, answer: { type: 'integer', minimum: 0, maximum: 3 }, why: str, tags }, required: ['q', 'options', 'answer', 'why', 'tags'] }
      },
      written: {
        type: 'object',
        properties: {
          prompt: str,
          keyPoints: { type: 'array', minItems: 5, maxItems: 5, items: { type: 'object', properties: { text: str, tags }, required: ['text', 'tags'] } },
          modelAnswer: { type: 'array', items: str, minItems: 1, maxItems: 3 }
        },
        required: ['prompt', 'keyPoints', 'modelAnswer']
      }
    },
    required: ['title', 'industry', 'difficulty', 'phase', 'role', 'situation', 'facts', 'steps', 'written']
  };
}

export const SYSTEM_PROMPT = [
  'You write business cases for a Lean Six Sigma Green Belt learning app.',
  'Use ONLY the course excerpts you are given for Lean Six Sigma facts, definitions, formulas and thresholds. Do not add methods or numbers that the excerpts do not support.',
  'Invent the business situation freely, but keep every number consistent so a learner can verify any calculation (show the arithmetic in "why").',
  'Write in English. Each decision has exactly 4 options and exactly one correct answer; wrong options must be plausible. Do not put the answer in the question.',
  'The written task has exactly 5 key points that a good answer would contain; the model answer covers all of them in 1 to 3 short paragraphs.',
  'Tag every decision and key point with the lesson ids (like GB-15) it tests, using only the allowed ids.'
].join(' ');

export function buildPrompt({ chunks, focusTitles, industry, allowedTags }) {
  const excerpts = chunks.map((c) => `[${c.categoryId} ${c.type}] ${c.text}`).join('\n');
  return [
    `Create ONE new realistic business case in the ${industry} industry.`,
    focusTitles.length ? `It should mainly exercise these lessons the learner finds hard: ${focusTitles.join('; ')}.` : 'It should exercise a mix of the lessons below.',
    `Allowed lesson ids for tags: ${allowedTags.join(', ')}.`,
    'The situation should include a facts table (3 to 8 rows) with measurable numbers, and the two decisions should ask the learner to choose or calculate something from those facts.',
    '', 'Course excerpts (the only source of Lean Six Sigma facts):', excerpts
  ].join('\n');
}

/** Converts the model's output into the app's case format (facts as [label, value] pairs). */
export function toAppCase(raw, { id, sources, model }) {
  return {
    id,
    title: String(raw.title).trim(), industry: String(raw.industry).trim(),
    difficulty: Math.min(3, Math.max(1, Math.round(Number(raw.difficulty) || 2))),
    phase: String(raw.phase || '').trim() || 'Mixed', role: String(raw.role || '').trim() || 'You are a Green Belt supporting this team.',
    situation: raw.situation.map(String),
    facts: (raw.facts || []).map((f) => [String(f.label), String(f.value)]),
    steps: raw.steps.map((s) => ({ q: String(s.q), options: s.options.map(String), answer: s.answer, why: String(s.why), tags: s.tags })),
    written: {
      prompt: String(raw.written.prompt),
      keyPoints: raw.written.keyPoints.map((k) => ({ text: String(k.text), tags: k.tags })),
      modelAnswer: raw.written.modelAnswer.map(String)
    },
    source: 'ai', sources, model
  };
}

/** Same rules as LSS.cases.validate in js/cases.js, plus checks that only matter for generated content. */
export function validateCase(c, knownTags) {
  const errors = [];
  const need = (cond, msg) => { if (!cond) errors.push(msg); };
  need(c && typeof c.id === 'string' && c.id, 'id');
  need(c && typeof c.title === 'string' && c.title, 'title');
  need(c && Array.isArray(c.situation) && c.situation.length > 0, 'situation[]');
  need(c && Array.isArray(c.steps) && c.steps.length > 0, 'steps[]');
  (c.steps || []).forEach((s, i) => {
    need(typeof s.q === 'string' && s.q, `steps[${i}].q`);
    need(Array.isArray(s.options) && s.options.length >= 2, `steps[${i}].options`);
    need(Number.isInteger(s.answer) && s.answer >= 0 && s.answer < (s.options || []).length, `steps[${i}].answer`);
    need(typeof s.why === 'string' && s.why, `steps[${i}].why`);
    need(Array.isArray(s.tags) && s.tags.length > 0, `steps[${i}].tags`);
    if (knownTags) (s.tags || []).forEach((t) => need(knownTags.has(t), `steps[${i}] unknown tag ${t}`));
  });
  const w = c && c.written;
  need(w && typeof w.prompt === 'string' && w.prompt, 'written.prompt');
  need(w && Array.isArray(w.keyPoints) && w.keyPoints.length > 0, 'written.keyPoints[]');
  need(w && Array.isArray(w.modelAnswer) && w.modelAnswer.length > 0, 'written.modelAnswer[]');
  ((w && w.keyPoints) || []).forEach((k, i) => {
    need(typeof k.text === 'string' && k.text, `keyPoints[${i}].text`);
    need(Array.isArray(k.tags) && k.tags.length > 0, `keyPoints[${i}].tags`);
    if (knownTags) (k.tags || []).forEach((t) => need(knownTags.has(t), `keyPoints[${i}] unknown tag ${t}`));
  });
  // generated-content checks
  (c.steps || []).forEach((s, i) => need(new Set((s.options || []).map((o) => String(o).trim().toLowerCase())).size === (s.options || []).length, `steps[${i}] duplicate options`));
  need(c && c.steps && c.steps.length === 2, 'exactly 2 decisions');
  need(w && w.keyPoints && w.keyPoints.length === 5, 'exactly 5 key points');
  return errors;
}
