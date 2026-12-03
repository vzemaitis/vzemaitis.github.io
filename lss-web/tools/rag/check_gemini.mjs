#!/usr/bin/env node
/*
 * Checks your Gemini setup with your real key (run it on your computer, the key is only read from the environment):
 *   GEMINI_API_KEY=... node tools/rag/check_gemini.mjs
 * It lists the models your key can use, then makes ONE embedding call and ONE JSON-generation call and reports which
 * request shapes the API accepted. Costs a few requests of the free quota.
 */
import { createGemini, DEFAULTS } from '../../worker/src/gemini.mjs';

const env = process.env;
if (!env.GEMINI_API_KEY) { console.error('Set GEMINI_API_KEY first.'); process.exit(1); }
const gemini = createGemini({
  apiKey: env.GEMINI_API_KEY, baseUrl: env.GEMINI_BASE_URL || DEFAULTS.baseUrl,
  textModel: env.GEMINI_TEXT_MODEL || DEFAULTS.textModel, embedModel: env.GEMINI_EMBED_MODEL || DEFAULTS.embedModel, dims: Number(env.EMBED_DIMS || DEFAULTS.dims)
});
let failed = false;
const step = async (name, fn) => { try { console.log('ok   ' + name + ' ' + ((await fn()) || '')); } catch (e) { failed = true; console.log('FAIL ' + name + ': ' + e.message); } };

await step('list models', async () => {
  const models = await gemini.listModels();
  const names = (method) => models.filter((m) => (m.supportedGenerationMethods || []).includes(method)).map((m) => m.name.replace('models/', ''));
  const gen = names('generateContent').filter((n) => /flash/.test(n));
  console.log('     text models with "flash":', gen.slice(0, 12).join(', ') || '(none)');
  console.log('     embedding models:', names('embedContent').concat(names('batchEmbedContents')).filter((n, i, a) => a.indexOf(n) === i).join(', ') || '(none)');
  console.log(`     configured: text=${gemini.config.textModel}, embedding=${gemini.config.embedModel}. Change them with GEMINI_TEXT_MODEL / GEMINI_EMBED_MODEL.`);
});
await step('embedding', async () => { const [v] = await gemini.embed(['Pareto chart shows the vital few'], 'RETRIEVAL_QUERY'); return `${v.length} dims, request shape #${gemini.shapes.embedShape}`; });
await step('JSON generation', async () => {
  const out = await gemini.generateJson({ system: 'Reply with JSON only.', prompt: 'Return {"ok": true, "word": "pareto"}.', temperature: 0,
    schema: { type: 'object', properties: { ok: { type: 'boolean' }, word: { type: 'string' } }, required: ['ok', 'word'] } });
  return `got ${JSON.stringify(out)}, request shape #${gemini.shapes.jsonShape} (0 = responseFormat, 1 = responseJsonSchema, 2 = prompt only)`;
});
process.exit(failed ? 1 : 0);
