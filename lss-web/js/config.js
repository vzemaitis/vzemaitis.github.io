/*
 * Deployment settings. This file is public: NEVER put an API key here.
 *
 * AI_ENDPOINT: URL of the case generator (the Cloudflare Worker in worker/, or `node worker/local.mjs` on your
 * computer). Leave it null to use only the 10 built-in business cases. See docs/AI_INTEGRATION.md.
 * Example: 'https://lss-case-generator.YOUR-NAME.workers.dev'
 */
(function (G) {
  'use strict';
  const L = (G.LSS = G.LSS || {});
  L.config = { AI_ENDPOINT: 'https://lss-case-generator.viliuszem11.workers.dev', AI_TIMEOUT_MS: 120000 };
  try {   // developer override for local testing only (set in the browser console: localStorage.lssAiEndpoint = 'http://localhost:8787')
    const o = G.localStorage && G.localStorage.getItem('lssAiEndpoint');
    if (o) L.config.AI_ENDPOINT = o;
  } catch (e) { /* storage blocked: keep the file setting */ }
})(globalThis);
