/*
 * Cloudflare Worker: generates a business case with Gemini, grounded in the course (RAG).
 *   POST /case    body { weakTopics: [{id}], recentCaseIds: [], industry?: "" }  ->  one case (app format) + sources
 *   GET  /health  -> { ok, index }
 * Secrets and settings (wrangler.toml / Cloudflare dashboard): GEMINI_API_KEY (secret), ALLOWED_ORIGINS, INDEX_URL,
 * optional GEMINI_TEXT_MODEL, GEMINI_EMBED_MODEL, EMBED_DIMS, RATE_PER_MINUTE, DAILY_CAP, SELF_CHECK.
 * The key never leaves this Worker and is never logged or returned.
 */
import { createGemini, GeminiError, DEFAULTS } from './gemini.mjs';
import { retrieve, validIndex } from './rag.mjs';
import { INDUSTRIES, SYSTEM_PROMPT, caseSchema, buildPrompt, toAppCase, validateCase } from './caseSchema.mjs';

const MAX_BODY = 4096;
const hits = new Map();           // ip -> [timestamps]; per isolate, so this is a best-effort limiter (see docs)
let daily = { day: '', n: 0 };
let indexCache = { at: 0, idx: null };

export function resetState() { hits.clear(); daily = { day: '', n: 0 }; indexCache = { at: 0, idx: null }; }

const json = (obj, status, headers) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...headers } });

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin');
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const ok = origin && allowed.includes(origin);
  return {
    ok,
    headers: ok ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Expose-Headers': 'X-LSS-Timing', 'Access-Control-Max-Age': '86400', Vary: 'Origin' } : { Vary: 'Origin' }
  };
}

function rateLimited(ip, env, now) {
  const perMin = Number(env.RATE_PER_MINUTE || 3), cap = Number(env.DAILY_CAP || 100);
  const day = new Date(now).toISOString().slice(0, 10);
  if (daily.day !== day) daily = { day, n: 0 };
  if (daily.n >= cap) return 'daily';
  const list = (hits.get(ip) || []).filter((t) => now - t < 60000);
  if (list.length >= perMin) return 'minute';
  list.push(now); hits.set(ip, list); daily.n++;
  return null;
}

async function loadIndex(env, deps) {
  const now = Date.now();
  if (indexCache.idx && now - indexCache.at < 3600000) return indexCache.idx;
  const dims = Number(env.EMBED_DIMS || DEFAULTS.dims);
  const text = deps.readIndex ? await deps.readIndex() : await (await (deps.fetchImpl || fetch)(env.INDEX_URL)).text();
  const idx = JSON.parse(text);
  if (!validIndex(idx, dims)) throw new HttpError(503, 'index_invalid', 'The course index is missing or does not match the configured model.');
  indexCache = { at: now, idx };
  return idx;
}

class HttpError extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } }

function parseBody(text, idx) {
  let b;
  try { b = JSON.parse(text || '{}'); } catch { throw new HttpError(400, 'bad_json', 'Body must be JSON.'); }
  const weak = Array.isArray(b.weakTopics) ? b.weakTopics.slice(0, 5) : [];
  const ids = weak.map((w) => (w && typeof w === 'object' ? w.id : w)).filter((id) => typeof id === 'string' && /^GB-\d{2}$/.test(id) && idx.categories[id]);
  const industry = typeof b.industry === 'string' && /^[A-Za-z ,&-]{2,40}$/.test(b.industry) ? b.industry : null;
  return { weakIds: [...new Set(ids)], industry };
}

export async function generateCase({ gemini, index, weakIds, industry, rnd = Math.random, now = Date.now, selfCheck = false, timing = {} }) {
  const clock = () => Date.now();
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const allIds = Object.keys(index.categories);
  let focus = weakIds;
  if (!focus.length) focus = [pick(allIds), pick(allIds)].filter((v, i, a) => a.indexOf(v) === i);   // nothing weak yet: two random lessons
  const ind = industry || pick(INDUSTRIES);
  const titles = focus.map((id) => `${id} ${index.categories[id]}`);
  const queryText = `A realistic ${ind} business problem solved with Lean Six Sigma: ${titles.join('; ')}`;
  const t0 = clock();
  const [qv] = await gemini.embed([queryText], 'RETRIEVAL_QUERY');
  timing.embedMs = clock() - t0;
  timing.generateMs = 0; timing.attempts = 0; timing.model = gemini.config.textModel;
  const chunks = retrieve(index, qv, { k: 8, boostIds: focus });
  const allowed = [...new Set(chunks.map((c) => c.categoryId).concat(focus))].sort();
  const known = new Set(allowed);
  const prompt = buildPrompt({ chunks, focusTitles: titles, industry: ind, allowedTags: allowed });
  const schema = caseSchema(allowed);
  const id = 'AI-' + now().toString(36) + '-' + Math.floor(rnd() * 1e6).toString(36);
  const sources = [...new Map(chunks.map((c) => [c.categoryId, { id: c.categoryId, title: index.categories[c.categoryId] }])).values()];

  let lastErrors = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const g0 = clock();
    timing.attempts = attempt + 1;
    let raw;
    try { raw = await gemini.generateJson({
      system: SYSTEM_PROMPT, schema,
      prompt: attempt === 0 ? prompt : `${prompt}\n\nYour previous answer was rejected: ${lastErrors.join('; ')}. Fix these problems and return the full case again.`
    }); } finally { timing.generateMs += clock() - g0; }
    let c;
    try { c = toAppCase(raw, { id, sources, model: gemini.config.textModel }); } catch { lastErrors = ['wrong structure']; continue; }
    lastErrors = validateCase(c, known);
    if (!lastErrors.length && selfCheck) lastErrors = await selfCheckErrors(gemini, c);
    if (!lastErrors.length) return c;
  }
  throw new HttpError(502, 'invalid_case', 'The model did not return a valid case. Try again.');
}

/** Optional second call: the model solves the two decisions blind; a mismatch with the answer key means the case is unreliable. */
async function selfCheckErrors(gemini, c) {
  const prompt = ['Answer each multiple-choice question about this business case. Return {"answers":[index,index]} with the 0-based index of the correct option.',
    c.situation.join('\n'), c.facts.map(([k, v]) => `${k}: ${v}`).join('\n'),
    ...c.steps.map((s, i) => `Question ${i + 1}: ${s.q}\n${s.options.map((o, j) => `${j}: ${o}`).join('\n')}`)].join('\n\n');
  const out = await gemini.generateJson({ system: 'You are a careful Lean Six Sigma examiner.', prompt, temperature: 0,
    schema: { type: 'object', properties: { answers: { type: 'array', items: { type: 'integer' }, minItems: 2, maxItems: 2 } }, required: ['answers'] } });
  return c.steps.map((s, i) => (out.answers && out.answers[i] === s.answer ? null : `decision ${i + 1} answer key disagrees with an independent solution`)).filter(Boolean);
}

export async function handle(request, env, deps = {}) {
  const url = new URL(request.url);
  const cors = corsHeaders(request, env);
  const started = Date.now();
  const timing = {};
  // Timings go back in a header (readable by the page through Access-Control-Expose-Headers); they hold no secrets.
  const reply = (obj, status) => json(obj, status, Object.assign({}, cors.headers, url.pathname === '/case' ? { 'X-LSS-Timing': JSON.stringify(Object.assign({}, timing, { totalMs: Date.now() - started })) } : {}));
  try {
    if (request.method === 'OPTIONS') return new Response(null, { status: cors.ok ? 204 : 403, headers: cors.headers });
    if (url.pathname === '/health' && request.method === 'GET') {
      let index = false;
      try { await loadIndex(env, deps); index = true; } catch { /* reported as false */ }
      return reply({ ok: true, index, textModel: env.GEMINI_TEXT_MODEL || DEFAULTS.textModel, embedModel: env.GEMINI_EMBED_MODEL || DEFAULTS.embedModel }, 200);
    }
    if (url.pathname !== '/case' || request.method !== 'POST') return reply({ error: 'not_found' }, 404);
    if (!cors.ok) return reply({ error: 'origin_not_allowed' }, 403);
    const text = await request.text();
    if (text.length > MAX_BODY) throw new HttpError(413, 'too_large', 'Request too large.');
    const now = (deps.now || Date.now)();
    const limited = rateLimited(request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'local', env, now);
    if (limited) throw new HttpError(429, 'rate_limited', limited === 'daily' ? 'Daily limit of this service reached. Try tomorrow.' : 'Too many requests. Wait a minute.');
    if (!env.GEMINI_API_KEY) throw new HttpError(500, 'not_configured', 'The service has no API key configured.');
    const index = await loadIndex(env, deps);
    const { weakIds, industry } = parseBody(text, index);
    const gemini = createGemini({
      apiKey: env.GEMINI_API_KEY, baseUrl: env.GEMINI_BASE_URL || DEFAULTS.baseUrl, fetchImpl: deps.geminiFetch,
      textModel: env.GEMINI_TEXT_MODEL || DEFAULTS.textModel, embedModel: env.GEMINI_EMBED_MODEL || DEFAULTS.embedModel, dims: Number(env.EMBED_DIMS || DEFAULTS.dims)
    });
    const c = await generateCase({ gemini, index, weakIds, industry, rnd: deps.rnd, now: deps.now, selfCheck: env.SELF_CHECK === '1', timing });
    return reply(c, 200);
  } catch (e) {
    // Real cause goes to the Worker log only (`npx wrangler tail`); the key is never part of an error message.
    try { console.error('case failed:', e && e.name, e && e.status, e && e.message); } catch { /* logging must never break a reply */ }
    if (e instanceof HttpError) return reply({ error: e.code, message: e.message }, e.status);
    if (e instanceof GeminiError) {
      const quota = e.status === 429;
      return reply({ error: quota ? 'gemini_quota' : 'gemini_error', message: quota ? 'The free Gemini quota is used up for now. Try again later.' : 'The AI service failed. Try again.' }, quota ? 429 : 502);
    }
    return reply({ error: 'server_error', message: 'Unexpected error.' }, 500);   // details are deliberately not returned
  }
}

export default { fetch: (request, env) => handle(request, env) };
