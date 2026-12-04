# AI integration: Gemini + RAG over the course content

Status: **built and tested against a mock Gemini server; never run against the real Gemini API or a real Cloudflare account.** Follow the setup below and run `tools/rag/check_gemini.mjs` first: it tells you which request shapes your key and models accept.

## What it does
"Test my skills" can generate one new business case from the course material, aimed at the learner's weak topics. If anything fails, the learner gets a built-in case and a short note.

## Architecture
```
Browser (js/ai.js)  --POST /case-->  Cloudflare Worker (worker/src)  --> Gemini API (Google AI Studio key)
                                      |  loads data/rag-index.json
                                      |  1. embed query (weak topics + industry)
                                      |  2. cosine retrieval, k=8, max 3 chunks per lesson, small boost for weak lessons
                                      |  3. generate ONE case as JSON (schema + course excerpts only)
                                      |  4. validate (one retry), optional self-check
```
- The API key exists only as a Worker secret. The browser and the repo never contain it.
- RAG source: **course content only** (lesson overview, notes, reference, formulas, per-question explanations; about 198 chunks). The e-book is not used.
- Tags of the generated case are limited to real lesson ids (GB-xx), so statistics and "skill areas" keep working.
- The case is validated twice: in the Worker and again in the browser (`L.cases.validate`).
- AI cases are stored in the browser (`state.aiCases`, latest 30) so history and statistics can show their titles; the export has `case_title`.

## Setup
1. **Key.** Create a free API key in Google AI Studio. Never put it in `js/config.js` or any committed file.
2. **Check it.** `GEMINI_API_KEY=... node tools/rag/check_gemini.mjs` lists models, makes one embedding call and one JSON call, and reports which request shapes worked. If `gemini-flash-latest` is not available to you, set `GEMINI_TEXT_MODEL` to a model from the list.
3. **Build the index** (once, and again whenever course content changes): `GEMINI_API_KEY=... node tools/rag/build_index.mjs`. It writes `data/rag-index.json`; publish it with the site. It embeds in batches (default 20, 1.5 s apart) and waits and retries on rate limits.
4. **Deploy the Worker.** In `worker/wrangler.toml` set `ALLOWED_ORIGINS` (your site's origin) and `INDEX_URL` (the published index). Then `cd worker && npx wrangler secret put GEMINI_API_KEY && npx wrangler deploy`.
5. **Connect the site.** Set `AI_ENDPOINT` in `js/config.js` to the Worker URL and republish.

Local alternative: `GEMINI_API_KEY=... node worker/local.mjs` (port 8787, `INDEX_FILE` defaults to `data/rag-index.json`, `ALLOWED_ORIGINS` defaults to `http://localhost:8000`), then in the browser console `localStorage.lssAiEndpoint='http://localhost:8787'`.

Try it without a key: `node tools/rag/mock_gemini.mjs` starts a fake Gemini on port 8788 (`GEMINI_BASE_URL=http://localhost:8788`, key `test-key`). Its cases are canned and labelled MOCK. **Never publish an index built against the mock.**

## Configuration (Worker variables)
| Variable | Default | Meaning |
|---|---|---|
| `GEMINI_API_KEY` | none (secret) | AI Studio key |
| `ALLOWED_ORIGINS` | none | comma-separated exact origins allowed to call the Worker |
| `INDEX_URL` | none | published `rag-index.json` |
| `GEMINI_TEXT_MODEL` | `gemini-flash-latest` | generation model (alias not confirmed) |
| `GEMINI_EMBED_MODEL` | `gemini-embedding-001` | embedding model (must match the index) |
| `EMBED_DIMS` | 768 | vector size (must match the index) |
| `RATE_PER_MINUTE` | 3 | per IP |
| `DAILY_CAP` | 100 | generations per day |
| `SELF_CHECK` | off | second call solves the decisions blind; doubles quota use |
| `GEMINI_BASE_URL` | Google's | for the mock |

## Security and limits
- CORS allow-list, 4 KB request limit, input sanitisation (weak-topic ids must match `GB-dd` and exist in the index), generic error messages, key never returned or logged.
- Rate limit and daily cap are held in memory of each Worker instance: **best effort only**, not a hard guarantee. For a hard limit use Cloudflare rate limiting or a KV/Durable Object counter.
- Free-tier quotas are visible only in your AI Studio account. **Check Google's current terms for free-tier data use** (the free tier may allow Google to use submitted content to improve products). The prompts contain only course text and topic ids, no personal data.
- Generated cases can contain mistakes. The app tells the learner to verify numbers; `SELF_CHECK` reduces but does not remove the risk.

## Error codes (Worker)
`origin_not_allowed`, `too_large`, `bad_json`, `rate_limited`, `not_configured`, `index_invalid`, `gemini_quota`, `gemini_error`, `invalid_case`, `server_error`. The app shows a built-in case with the message in every case.

## Seeing what happened
- In the app: menu, **Activity log**. Each AI request shows total time (browser) and, from the Worker, embedding time, generation time, number of attempts and model; failures show the error code and message.
- In the Worker: `npx wrangler tail` prints `case failed: ...` with the real reason (for example Gemini HTTP 503). The reason is deliberately not shown to learners.
- If the page says "took too long", raise `AI_TIMEOUT_MS` in `js/config.js` (milliseconds; default 60000). A "Canceled" request in `wrangler tail` means the browser gave up first.

## Troubleshooting
- *"not configured"*: `AI_ENDPOINT` is empty, or the Worker has no key.
- *`index_invalid`*: `INDEX_URL` wrong, or index built with a different model or `EMBED_DIMS`.
- *`gemini_quota`*: free quota used up; wait or lower usage.
- *HTTP 400 from Gemini*: the client already tries older and newer request shapes; run `check_gemini.mjs` and send me the output.
- *Browser blocks the call*: `ALLOWED_ORIGINS` must equal the page origin exactly.

## Not built
Tutor chat, AI grading of written answers and AI explanations of mistakes (they were not chosen for this iteration).

## Tests
`node tools/test_ai.mjs` (59 checks: retrieval, chunking, client shape fallback, Worker limits and errors, index building) and a browser run against the mock. **Not tested:** real Gemini, real model names, wrangler/Cloudflare deployment, real embedding quality.
