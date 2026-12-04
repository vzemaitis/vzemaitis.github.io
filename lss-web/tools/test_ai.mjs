// Run: node tools/test_ai.mjs   (no dependencies, no network: Gemini is replaced by tools/rag/mock_gemini.mjs)
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const execFileAsync = promisify(execFile);
import { fileURLToPath } from 'node:url';
import { createGemini, GeminiError, withRetry, parseJsonLoose, l2normalize } from '../worker/src/gemini.mjs';
import { retrieve, validIndex, dot } from '../worker/src/rag.mjs';
import { validateCase } from '../worker/src/caseSchema.mjs';
import { handle, resetState } from '../worker/src/index.mjs';
import { buildChunks, loadCourse, MAX_CHARS } from './rag/chunker.mjs';
import { buildIndex } from './rag/build_index.mjs';
import { startMock, MOCK_KEY } from './rag/mock_gemini.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
require(path.join(ROOT, 'js/cases.js'));
const LSS = globalThis.LSS;
let passed = 0, failed = 0;
const check = (name, cond, extra) => { if (cond) { passed++; console.log('  ok   ' + name); } else { failed++; console.log('  FAIL ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra).slice(0, 300) : '')); } };
const DIMS = 64;                                   // small vectors keep the tests fast
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lss-ai-'));

const course = loadCourse();
const chunks = buildChunks(course);

console.log('chunker');
check('chunks cover every lesson', new Set(chunks.map((c) => c.categoryId)).size === course.categories.length);
check('every question has a qa chunk', course.questions.every((q) => chunks.some((c) => c.id === q.id && c.type === 'qa')));
check('chunk ids are unique', new Set(chunks.map((c) => c.id)).size === chunks.length);
check('chunks are short enough to embed', chunks.every((c) => c.text.length <= MAX_CHARS * 2));
check('every chunk names its lesson', chunks.every((c) => c.text.includes(c.categoryId)));
check('only course content types are used', chunks.every((c) => ['overview', 'notes', 'reference', 'formulas', 'qa'].includes(c.type)));

console.log('gemini client');
let mock = await startMock();
let g = createGemini({ apiKey: MOCK_KEY, baseUrl: mock.url, dims: DIMS });
const vecs = await g.embed(['Pareto chart', 'control chart'], 'RETRIEVAL_DOCUMENT');
check('embeddings have the requested size and unit length', vecs.length === 2 && vecs[0].length === DIMS && Math.abs(dot(vecs[0], vecs[0]) - 1) < 1e-9);
check('the API key is sent in the x-goog-api-key header', mock.requests.every((r) => r.key === MOCK_KEY));
check('first embedding request uses the documented shape (embedContentConfig)', !!mock.requests[0].body.requests[0].embedContentConfig);
await mock.close();

mock = await startMock({ mode: { rejectEmbedShape0: true, rejectJsonShape01: true, fenced: true } });
g = createGemini({ apiKey: MOCK_KEY, baseUrl: mock.url, dims: DIMS });
await g.embed(['a'], 'RETRIEVAL_QUERY');
const n1 = mock.requests.length;
await g.embed(['b'], 'RETRIEVAL_QUERY');
check('falls back to the older embedding shape on HTTP 400 and remembers it', g.shapes.embedShape === 1 && mock.requests.length === n1 + 1);
const out = await g.generateJson({ system: 's', prompt: 'Allowed lesson ids for tags: GB-01, GB-02\nlessons the learner finds hard: X.', schema: { type: 'object', properties: { steps: { type: 'array', items: { type: 'object', properties: { tags: { type: 'array', items: { enum: ['GB-01'] } } } } } } } });
check('falls back to prompt-only JSON and parses fenced output', g.shapes.jsonShape === 2 && typeof out.title === 'string');
await mock.close();

mock = await startMock({ mode: { rejectJsonShape0: true } });
g = createGemini({ apiKey: MOCK_KEY, baseUrl: mock.url, dims: DIMS });
await g.generateJson({ system: 's', prompt: 'p', schema: { type: 'object', properties: { steps: { items: { properties: { tags: { items: { enum: ['GB-01'] } } } } } } } });
check('falls back from responseFormat to responseJsonSchema', g.shapes.jsonShape === 1);
await mock.close();

mock = await startMock({ mode: { quota: true } });
g = createGemini({ apiKey: MOCK_KEY, baseUrl: mock.url, dims: DIMS });
let err; try { await g.embed(['x'], 'RETRIEVAL_QUERY'); } catch (e) { err = e; }
check('quota errors are reported as 429 with retry-after', err instanceof GeminiError && err.status === 429 && err.retryAfter === '1');
await mock.close();
mock = await startMock();
err = null; try { await createGemini({ apiKey: 'wrong', baseUrl: mock.url, dims: DIMS }).embed(['x'], 'RETRIEVAL_QUERY'); } catch (e) { err = e; }
check('a wrong key gives a clean error', err instanceof GeminiError && err.status === 403 && !String(err.message).includes('wrong'));
await mock.close();
let tries = 0;
const waits = [];
const r = await withRetry(async () => { if (++tries < 3) throw new GeminiError('rate', 429); return 'done'; }, { sleep: async (ms) => waits.push(ms), baseMs: 10 });
check('withRetry backs off on 429 and then succeeds', r === 'done' && tries === 3 && waits.join() === '10,20');
check('withRetry does not retry client errors', await withRetry(async () => { throw new GeminiError('bad', 400); }, { sleep: async () => {} }).then(() => false, () => true));
check('parseJsonLoose handles fences and surrounding text', parseJsonLoose('```json\n{"a":1}\n```').a === 1 && parseJsonLoose('Here: {"a":2} done').a === 2);
check('l2normalize gives unit vectors', Math.abs(dot(l2normalize([3, 4]), l2normalize([3, 4])) - 1) < 1e-9);

console.log('index build and retrieval');
mock = await startMock();
g = createGemini({ apiKey: MOCK_KEY, baseUrl: mock.url, dims: DIMS });
const logs = [];
const embedded = await buildIndex({ gemini: g, chunks, batchSize: 50, delayMs: 0, log: (m) => logs.push(m) });
const index = { version: 1, model: 'mock', dims: DIMS, categories: Object.fromEntries(course.categories.map((c) => [c.id, c.title])), chunks: embedded };
check('every chunk is embedded', embedded.length === chunks.length && validIndex(index, DIMS));
check('a wrong dimension is rejected by the index check', !validIndex(index, DIMS + 1));
const file = path.join(tmp, 'index.json');
await execFileAsync('node', [path.join(ROOT, 'tools/rag/build_index.mjs')], { env: { ...process.env, GEMINI_API_KEY: MOCK_KEY, GEMINI_BASE_URL: mock.url, EMBED_DIMS: String(DIMS), OUT_FILE: file, BATCH_DELAY_MS: '0', BATCH_SIZE: '40' } });
const built = JSON.parse(fs.readFileSync(file, 'utf8'));
check('build_index.mjs writes a valid index file', validIndex(built, DIMS) && built.chunks.length === chunks.length && !!built.contentHash);
check('the index file never contains the API key', !fs.readFileSync(file, 'utf8').includes(MOCK_KEY));
let selfHits = 0;
for (let i = 0; i < chunks.length; i += 9) {
  const [qv] = await g.embed([chunks[i].text], 'RETRIEVAL_QUERY');
  if (retrieve(index, qv, { k: 3 })[0].id === chunks[i].id) selfHits++;
}
check('a chunk is its own best match', selfHits === Math.ceil(chunks.length / 9), selfHits);
const [q1] = await g.embed(['spaghetti diagram walking distance'], 'RETRIEVAL_QUERY');
const plain = retrieve(index, q1, { k: 8 });
const weakLesson = course.categories.find((c) => !plain.some((p) => p.categoryId === c.id)).id;
const boosted = retrieve(index, q1, { k: 8, boostIds: [weakLesson], boost: 0.6 });
check('weak-topic boost pulls that lesson into the results', boosted.some((p) => p.categoryId === weakLesson) && !plain.some((p) => p.categoryId === weakLesson));
check('no more than 3 chunks per lesson', Object.values(retrieve(index, q1, { k: 12 }).reduce((m, c) => ((m[c.categoryId] = (m[c.categoryId] || 0) + 1), m), {})).every((n) => n <= 3));

console.log('worker');
const ORIGIN = 'http://localhost:8000';
const baseEnv = () => ({ GEMINI_API_KEY: MOCK_KEY, ALLOWED_ORIGINS: ORIGIN, GEMINI_BASE_URL: mock.url, EMBED_DIMS: String(DIMS), RATE_PER_MINUTE: '3', DAILY_CAP: '100' });
const readIndex = async () => JSON.stringify(index);
const T = 1_800_000_000_000;
const call = (body, { env = baseEnv(), origin = ORIGIN, method = 'POST', path = '/case', raw, deps = {} } = {}) => handle(
  new Request('http://worker.test' + path, { method, headers: { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) }, body: method === 'GET' || method === 'OPTIONS' ? undefined : (raw ?? JSON.stringify(body)) }),
  env, { readIndex, now: () => T, rnd: () => 0.3, ...deps });
const known = new Set(course.categories.map((c) => c.id));
resetState();
let res = await call(null, { method: 'OPTIONS' });
check('CORS preflight allowed for the configured origin', res.status === 204 && res.headers.get('Access-Control-Allow-Origin') === ORIGIN);
res = await call(null, { method: 'OPTIONS', origin: 'https://evil.example' });
check('CORS preflight refused for other origins', res.status === 403 && !res.headers.get('Access-Control-Allow-Origin'));
res = await call({}, { origin: 'https://evil.example' });
check('POST from another origin is refused', res.status === 403);
res = await call(null, { method: 'GET', path: '/health' });
check('health reports the index is loaded', (await res.json()).index === true);

const before = mock.requests.length;
res = await call({ weakTopics: [{ id: course.categories[14].id }, { id: 'GB-99' }, { id: '<script>' }], recentCaseIds: ['CASE-01'] });
let body = await res.json();
check('generates a case (200)', res.status === 200, body);
const tm = JSON.parse(res.headers.get('X-LSS-Timing') || 'null');
check('response carries Worker timings (embedding, generation, attempts, total, model)', tm && typeof tm.embedMs === 'number' && typeof tm.generateMs === 'number' && tm.attempts === 1 && typeof tm.totalMs === 'number' && typeof tm.model === 'string', tm);
check('the timing header is exposed to the browser (CORS)', /X-LSS-Timing/.test(res.headers.get('Access-Control-Expose-Headers') || ''));
check('the generated case passes the app validator', LSS.cases.validate(body, known).length === 0, LSS.cases.validate(body, known));
check('the generated case passes the worker validator', validateCase(body, known).length === 0);
check('case is marked as AI with a unique id and its sources', body.source === 'ai' && body.id.startsWith('AI-') && body.sources.length > 0 && body.sources.every((s) => known.has(s.id) && s.title));
check('facts are [label, value] pairs', body.facts.length >= 3 && body.facts.every((f) => Array.isArray(f) && f.length === 2));
const gen = mock.requests.slice(before).filter((r) => r.path.endsWith(':generateContent'));
const emb = mock.requests.slice(before).filter((r) => r.path.endsWith(':batchEmbedContents'));
check('one embedding call (query) and one generation call', gen.length === 1 && emb.length === 1);
check('the query was embedded as RETRIEVAL_QUERY', JSON.stringify(emb[0].body).includes('RETRIEVAL_QUERY'));
const prompt = gen[0].body.contents[0].parts[0].text;
check('the prompt contains retrieved course excerpts and the allowed lesson ids', /\[GB-\d\d [a-z]+\]/.test(prompt) && prompt.includes('Allowed lesson ids for tags:'));
check('unknown or malformed topic ids were ignored', !prompt.includes('GB-99') && !prompt.includes('<script>'));
check('the weak lesson is the focus of the prompt', prompt.includes(course.categories[14].title));
check('the system prompt tells the model to use only the excerpts', /ONLY the course excerpts/.test(gen[0].body.systemInstruction.parts[0].text));
check('the API key is never in the response', !JSON.stringify(body).includes(MOCK_KEY));

res = await call({}, { raw: 'x'.repeat(5000) });
check('oversized requests are refused (413)', res.status === 413);
res = await call({}, { raw: '{not json' });
check('invalid JSON is refused (400)', res.status === 400);
resetState();
const statuses = [];
for (let i = 0; i < 4; i++) statuses.push((await call({})).status);
check('4th request within a minute is limited (429)', statuses.join() === '200,200,200,429', statuses);
resetState();
res = await call({}, { env: { ...baseEnv(), DAILY_CAP: '1' } });
res = await call({}, { env: { ...baseEnv(), DAILY_CAP: '1' } });
check('the daily cap is enforced', res.status === 429 && (await res.json()).message.includes('Daily'));
resetState();
res = await call({}, { env: { ...baseEnv(), GEMINI_API_KEY: '' } });
check('missing API key is a clean 500 without details', res.status === 500 && (await res.json()).error === 'not_configured');
resetState();
res = await call({}, { deps: { readIndex: async () => JSON.stringify({ ...index, dims: DIMS + 5 }) } });
check('an index that does not match the model is refused (503)', res.status === 503);
await mock.close();

for (const [name, mode, expect] of [
  ['an invalid first answer is retried once', { invalidTimes: 1 }, 200],
  ['two invalid answers give 502', { invalidTimes: 2 }, 502],
  ['free quota exhausted gives 429 with a friendly message', { quota: true }, 429],
  ['older API shapes still work through the handler', { rejectEmbedShape0: true, rejectJsonShape01: true, fenced: true }, 200]
]) {
  mock = await startMock({ mode });
  resetState();
  res = await call({}, { env: { ...baseEnv(), GEMINI_BASE_URL: mock.url } });
  body = await res.json();
  check(name, res.status === expect, { status: res.status, body });
  if (name.startsWith('an invalid first')) check('retry made exactly two generation calls', mock.requests.filter((r) => r.path.endsWith(':generateContent')).length === 2);
  if (expect === 429) check('quota error does not leak internals', !JSON.stringify(body).includes('quota exceeded'));
  await mock.close();
}
mock = await startMock({ mode: { selfcheckWrong: true } });
resetState();
res = await call({}, { env: { ...baseEnv(), GEMINI_BASE_URL: mock.url, SELF_CHECK: '1' } });
check('self-check rejects a case whose answer key the model disagrees with', res.status === 502);
await mock.close();
mock = await startMock();
resetState();
res = await call({}, { env: { ...baseEnv(), GEMINI_BASE_URL: mock.url, SELF_CHECK: '1' } });
check('self-check passes a consistent case with one extra call', res.status === 200 && mock.requests.filter((r) => r.path.endsWith(':generateContent')).length === 2);
await mock.close();

console.log('validator parity with js/cases.js');
const lib = LSS.cases.LIBRARY;
check('all 10 built-in cases pass the worker validator', lib.every((c) => validateCase(c, known).length === 0));
const mutations = [
  (c) => { c.steps[0].answer = 7; }, (c) => { c.steps[1].options = ['only one']; }, (c) => { c.written.keyPoints[0].tags = []; },
  (c) => { c.written.keyPoints[1].tags = ['GB-99']; }, (c) => { c.situation = []; }, (c) => { delete c.written.modelAnswer; }, (c) => { c.title = ''; }
];
let parity = true;
for (const m of mutations) {
  const c = JSON.parse(JSON.stringify(lib[0]));
  m(c);
  const a = LSS.cases.validate(c, known), b = validateCase(c, known);
  if (!a.length || !b.length || !a.every((e) => b.includes(e))) parity = false;
}
check('both validators reject the same broken cases for the same reasons', parity);

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
