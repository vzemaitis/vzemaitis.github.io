#!/usr/bin/env node
/*
 * A fake Gemini API for tests and for trying the app WITHOUT a key or network:
 *   node tools/rag/mock_gemini.mjs                       (listens on :8788)
 *   GEMINI_API_KEY=test-key GEMINI_BASE_URL=http://localhost:8788 node worker/local.mjs
 * Embeddings are hashed bag-of-words vectors (so retrieval behaves sensibly); generated cases are canned and
 * labelled "MOCK" so they can never be mistaken for real AI output. Modes simulate API behaviours the tests need.
 */
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const MOCK_KEY = 'test-key';

function hashVec(text, dims) {
  const v = new Array(dims).fill(0);
  for (const w of String(text).toLowerCase().match(/[a-z0-9]+/g) || []) {
    let h = 2166136261;
    for (const ch of w) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    v[Math.abs(h) % dims] += 1;
  }
  return v;
}

export function startMock({ port = 0, mode = {} } = {}) {
  const requests = [];
  let invalidLeft = mode.invalidTimes || 0;
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString('utf8');
    const send = (status, obj, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(JSON.stringify(obj)); };
    const url = new URL(req.url, 'http://x');
    const rec = { method: req.method, path: url.pathname, key: req.headers['x-goog-api-key'], body: raw ? JSON.parse(raw) : null };
    requests.push(rec);
    if (rec.key !== MOCK_KEY) return send(403, { error: { message: 'API key not valid' } });
    if (req.method === 'GET' && url.pathname === '/v1beta/models') {
      return send(200, { models: [
        { name: 'models/gemini-flash-latest', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent', 'batchEmbedContents'] }] });
    }
    if (mode.quota) return send(429, { error: { message: 'quota exceeded' } }, { 'retry-after': '1' });
    if (url.pathname.endsWith(':batchEmbedContents')) {
      const reqs = rec.body.requests;
      if (mode.rejectEmbedShape0 && reqs.some((r) => r.embedContentConfig)) return send(400, { error: { message: 'Unknown name "embedContentConfig"' } });
      const out = reqs.map((r) => {
        const dims = r.outputDimensionality || r.embedContentConfig?.outputDimensionality || 3072;
        return { values: hashVec(r.content.parts[0].text, dims) };
      });
      return send(200, { embeddings: out });
    }
    if (url.pathname.endsWith(':generateContent')) {
      const gc = rec.body.generationConfig || {};
      const shape = gc.responseFormat ? 0 : gc.responseJsonSchema ? 1 : 2;
      if ((mode.rejectJsonShape0 && shape === 0) || (mode.rejectJsonShape01 && shape <= 1)) return send(400, { error: { message: 'Unknown name in generationConfig' } });
      const prompt = rec.body.contents[0].parts[0].text;
      const wrap = (obj) => send(200, { candidates: [{ content: { parts: [{ text: mode.fenced ? '```json\n' + JSON.stringify(obj) + '\n```' : JSON.stringify(obj) }] } }] });
      if (prompt.startsWith('Answer each multiple-choice question')) return wrap({ answers: mode.selfcheckWrong ? [0, 0] : [1, 2] });
      const schema = gc.responseFormat?.text?.schema || gc.responseJsonSchema;
      const allowed = schema ? schema.properties.steps.items.properties.tags.items.enum : (prompt.match(/Allowed lesson ids for tags: ([^\n]+)/)?.[1] || 'GB-01').replace(/\.$/, '').split(/,\s*/);
      const focus = (prompt.match(/lessons the learner finds hard: ([^\n]+)\./)?.[1] || 'the course');
      const bad = invalidLeft-- > 0;
      return wrap({
        title: 'MOCK case about ' + focus.slice(0, 40), industry: (prompt.match(/in the ([A-Za-z ]+) industry/) || [])[1] || 'Retail', difficulty: 2, phase: 'Analyze',
        role: 'You are a Green Belt in a mock company.',
        situation: ['This is a MOCK case produced by tools/rag/mock_gemini.mjs, not by an AI model.'],
        facts: [{ label: 'Defect rate', value: '6%' }, { label: 'Target', value: '2%' }, { label: 'Volume', value: '8,000 per month' }],
        steps: [0, 1].map((i) => ({ q: `Mock decision ${i + 1}?`, options: ['Wrong A', 'Right ' + (i + 1), 'Wrong C', 'Wrong D'].map((o, j) => (j === 1 && i === 1 ? 'Wrong B' : j === 2 && i === 1 ? 'Right 2' : o)),
          answer: bad ? 9 : i === 0 ? 1 : 2, why: 'Because it is the mock answer.', tags: [allowed[0]] })),
        written: { prompt: 'Describe your approach.', keyPoints: [1, 2, 3, 4, 5].map((n) => ({ text: `Mock key point ${n}`, tags: [allowed[n % allowed.length]] })), modelAnswer: ['Mock model answer.'] }
      });
    }
    return send(404, { error: { message: 'not found' } });
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({
    url: `http://127.0.0.1:${server.address().port}`, requests, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }), server
  })));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const m = await startMock({ port: Number(process.env.PORT || 8788) });
  console.log(`Mock Gemini on ${m.url} (key: ${MOCK_KEY})`);
}
