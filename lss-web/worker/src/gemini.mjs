/*
 * Minimal Gemini API client (Google AI Studio keys) for embeddings and JSON generation.
 * Standard fetch only, so it runs in Cloudflare Workers, Node 18+ and tests.
 *
 * Google has changed the request fields for embeddings and structured output over time. Each call therefore
 * knows several request "shapes" and, on an HTTP 400, tries the next one and remembers the one that worked.
 * Model names are configuration, not code.
 */
export class GeminiError extends Error {
  constructor(message, status, retryAfter) { super(message); this.name = 'GeminiError'; this.status = status; this.retryAfter = retryAfter || null; }
}

export const DEFAULTS = {
  baseUrl: 'https://generativelanguage.googleapis.com',
  embedModel: 'gemini-embedding-001',
  textModel: 'gemini-flash-latest',
  dims: 768
};

export function l2normalize(v) {
  let s = 0;
  for (const x of v) s += x * x;
  const n = Math.sqrt(s) || 1;
  return v.map((x) => x / n);
}

export function createGemini(opts) {
  const cfg = Object.assign({}, DEFAULTS, opts);
  const doFetch = cfg.fetchImpl || ((...a) => fetch(...a));
  const sleep = cfg.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  if (!cfg.apiKey) throw new GeminiError('GEMINI_API_KEY is not set', 500);
  const state = { embedShape: 0, jsonShape: 0 };

  async function post(path, body) {
    const res = await doFetch(`${cfg.baseUrl}/v1beta/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.apiKey },
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      let detail = '';
      try { detail = (await res.json()).error?.message || ''; } catch { /* body is not JSON */ }
      throw new GeminiError(`Gemini API ${res.status}${detail ? ': ' + detail.slice(0, 200) : ''}`, res.status, res.headers.get('retry-after'));
    }
    return res.json();
  }

  /** Runs `fn(shapeIndex)` with the remembered shape first; on HTTP 400 tries the other shapes. */
  async function withShapes(key, count, fn) {
    let lastErr;
    for (let i = 0; i < count; i++) {
      const idx = (state[key] + i) % count;
      try {
        const out = await fn(idx);
        state[key] = idx;
        return out;
      } catch (e) {
        lastErr = e;
        if (!(e instanceof GeminiError) || e.status !== 400) throw e;
      }
    }
    throw lastErr;
  }

  const embedRequest = (shape, text, taskType, title) => {
    const base = { model: `models/${cfg.embedModel}`, content: { parts: [{ text }] } };
    if (shape === 0) return Object.assign(base, { embedContentConfig: Object.assign({ taskType, outputDimensionality: cfg.dims }, title ? { title } : {}) });
    return Object.assign(base, { taskType, outputDimensionality: cfg.dims }, title ? { title } : {});
  };

  /** texts: string[] -> number[][] (L2-normalised, `dims` long). taskType: RETRIEVAL_DOCUMENT | RETRIEVAL_QUERY. */
  async function embed(texts, taskType) {
    const data = await withShapes('embedShape', 2, (shape) => post(`models/${cfg.embedModel}:batchEmbedContents`, {
      requests: texts.map((t) => embedRequest(shape, t, taskType))
    }));
    const rows = (data.embeddings || []).map((e) => e.values);
    if (rows.length !== texts.length) throw new GeminiError('Embedding response has the wrong number of vectors', 502);
    for (const r of rows) {
      if (!Array.isArray(r) || r.length < cfg.dims) throw new GeminiError(`Embedding has ${r && r.length} dimensions, expected ${cfg.dims}`, 502);
    }
    // Some API versions ignore the requested size and return the full vector (3072). gemini-embedding models are trained so that the
    // first N values still work as a smaller embedding, as long as it is re-normalised, so cut to `dims` and normalise.
    return rows.map((r) => l2normalize(r.length > cfg.dims ? r.slice(0, cfg.dims) : r));
  }

  const jsonConfig = (shape, schema) => {
    if (shape === 0) return { responseFormat: { text: { mimeType: 'APPLICATION_JSON', schema } } };
    if (shape === 1) return { responseMimeType: 'application/json', responseJsonSchema: schema };
    return { responseMimeType: 'application/json' };                  // last resort: rely on the prompt and our own validation
  };

  /** Returns parsed JSON from the model. `schema` is a plain JSON Schema object. */
  async function generateJson({ system, prompt, schema, temperature = 0.9, maxOutputTokens = 4096 }) {
    // 503 ("high demand") is usually over within seconds: retry twice before giving up.
    let data;
    for (let attempt = 0; ; attempt++) {
      try {
        data = await withShapes('jsonShape', 3, (shape) => post(`models/${cfg.textModel}:generateContent`, {
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: Object.assign({ temperature, maxOutputTokens }, jsonConfig(shape, schema))
        }));
        break;
      } catch (e) {
        if (!(e instanceof GeminiError) || e.status !== 503 || attempt >= 2) throw e;
        await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
      }
    }
    const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
    if (!text) throw new GeminiError('Gemini returned no text (possibly blocked or truncated)', 502);
    return parseJsonLoose(text);
  }

  async function listModels() {
    const res = await doFetch(`${cfg.baseUrl}/v1beta/models?pageSize=1000`, { headers: { 'x-goog-api-key': cfg.apiKey } });
    if (!res.ok) throw new GeminiError(`Gemini API ${res.status}`, res.status);
    return (await res.json()).models || [];
  }

  return { embed, generateJson, listModels, config: cfg, shapes: state };
}

/** Parses JSON that may be wrapped in a markdown code fence or have text around it. */
export function parseJsonLoose(text) {
  const t = String(text).trim();
  try { return JSON.parse(t); } catch { /* try the fallbacks below */ }
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) { try { return JSON.parse(fence[1]); } catch { /* fall through */ } }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* fall through */ } }
  throw new GeminiError('Model output was not valid JSON', 502);
}

/** Retries 429 and 5xx a few times with backoff (used by the offline index build, not by the Worker). */
export async function withRetry(fn, { tries = 5, baseMs = 2000, factor = 2, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), onRetry } = {}) {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      const retryable = e instanceof GeminiError && (e.status === 429 || e.status >= 500);
      if (!retryable || i >= tries - 1) throw e;
      const wait = e.retryAfter ? Number(e.retryAfter) * 1000 || baseMs : baseMs * factor ** i;
      if (onRetry) onRetry(e, wait, i + 1);
      await sleep(wait);
    }
  }
}
