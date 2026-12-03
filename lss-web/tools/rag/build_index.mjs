#!/usr/bin/env node
/*
 * Builds data/rag-index.json: every course chunk with a Gemini embedding.
 *
 *   GEMINI_API_KEY=... node tools/rag/build_index.mjs
 *
 * Optional environment: GEMINI_EMBED_MODEL (gemini-embedding-001), EMBED_DIMS (768), BATCH_SIZE (10),
 * BATCH_DELAY_MS (4000, to stay inside free-tier limits), LIMIT_WAIT_MS (65000, wait after a rate-limit answer), GEMINI_BASE_URL (for tests), OUT_FILE.
 * Progress is saved after every batch (rag-index.json.partial.json), so a stop or a rate limit never loses work: just run it again.
 * Run it again whenever the course content changes. The key is only read from the environment.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createGemini, withRetry, DEFAULTS } from '../../worker/src/gemini.mjs';
import { loadCourse, buildChunks } from './chunker.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const env = process.env;

const textHash = (t) => crypto.createHash('sha256').update(t).digest('hex').slice(0, 12);

/**
 * Embeds all chunks in batches. `cache` ({chunkId: {h, v}}) holds vectors from an earlier run: chunks whose text is unchanged
 * are not embedded again. `onBatch(cache)` is called after every finished batch so progress can be saved to disk.
 * A rate-limit answer (429) waits `limitWaitMs` (a free-tier minute window) and tries again.
 */
export async function buildIndex({ gemini, chunks, batchSize, delayMs, log = () => {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), cache = {}, onBatch = () => {}, limitWaitMs = 65000 }) {
  const done = (c) => cache[c.id] && cache[c.id].h === textHash(c.text);
  const todo = chunks.filter((c) => !done(c));
  if (chunks.length - todo.length) log(`  resuming: ${chunks.length - todo.length} chunks already embedded, ${todo.length} left`);
  for (let i = 0; i < todo.length; i += batchSize) {
    const batch = todo.slice(i, i + batchSize);
    const vecs = await withRetry(() => gemini.embed(batch.map((c) => c.text), 'RETRIEVAL_DOCUMENT'), {
      tries: 12, baseMs: limitWaitMs, factor: 1, sleep,
      onRetry: (e, wait, n) => log(`  limit or server busy (${e.message.slice(0, 80)}); waiting ${Math.round(wait / 1000)}s, then retry ${n}`)
    });
    batch.forEach((c, k) => { cache[c.id] = { h: textHash(c.text), v: vecs[k].map((x) => Math.round(x * 1e5) / 1e5) }; });
    onBatch(cache);
    log(`  embedded ${Math.min(i + batchSize, todo.length)} / ${todo.length}`);
    if (i + batchSize < todo.length && delayMs) await sleep(delayMs);
  }
  return chunks.map((c) => ({ ...c, v: cache[c.id].v }));
}

async function main() {
  if (!env.GEMINI_API_KEY) { console.error('Set GEMINI_API_KEY (create a free key in Google AI Studio).'); process.exit(1); }
  const dims = Number(env.EMBED_DIMS || DEFAULTS.dims);
  const embedModel = env.GEMINI_EMBED_MODEL || DEFAULTS.embedModel;
  const gemini = createGemini({ apiKey: env.GEMINI_API_KEY, baseUrl: env.GEMINI_BASE_URL || DEFAULTS.baseUrl, embedModel, dims });
  const course = loadCourse();
  const chunks = buildChunks(course);
  console.log(`${chunks.length} chunks from ${course.categories.length} lessons; embedding with ${embedModel} (${dims} dims)`);
  const file = env.OUT_FILE || path.join(ROOT, 'data', 'rag-index.json');
  const partial = file + '.partial.json';                     // progress file: lets an interrupted or rate-limited run continue
  let cache = {};
  try {
    const p = JSON.parse(fs.readFileSync(partial, 'utf8'));
    if (p.model === embedModel && p.dims === dims) cache = p.cache || {};
  } catch { /* no earlier progress */ }
  const embedded = await buildIndex({
    gemini, chunks, batchSize: Number(env.BATCH_SIZE || 10), delayMs: Number(env.BATCH_DELAY_MS || 4000), log: console.log, cache,
    limitWaitMs: Number(env.LIMIT_WAIT_MS || 65000),
    onBatch: (c) => fs.writeFileSync(partial, JSON.stringify({ model: embedModel, dims, cache: c }))
  });
  const hash = crypto.createHash('sha256').update(JSON.stringify(chunks.map((c) => [c.id, c.text]))).digest('hex').slice(0, 16);
  const index = {
    version: 1, model: embedModel, dims, taskType: 'RETRIEVAL_DOCUMENT', createdAt: new Date().toISOString(), contentHash: hash,
    categories: Object.fromEntries(course.categories.map((c) => [c.id, c.title])),
    chunks: embedded
  };
  fs.writeFileSync(file, JSON.stringify(index));
  try { fs.unlinkSync(partial); } catch { /* already gone */ }
  console.log(`wrote ${file} (${(fs.statSync(file).size / 1024).toFixed(0)} KB)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e.message); process.exit(1); });
