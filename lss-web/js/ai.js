/*
 * AI-generated business cases (Gemini, grounded in the course by RAG on the server side).
 *
 * The browser never sees an API key: it calls the case generator named in js/config.js (AI_ENDPOINT). The generator
 * answers with ONE case in the same format as the built-in cases (js/cases.js). That case is validated here again
 * before it is used. If the generator is not configured, slow, over quota or returns something invalid, the learner
 * gets a built-in case together with a short note explaining why.
 */
(function (G) {
  'use strict';
  const L = (G.LSS = G.LSS || {});
  const cfg = () => L.config || { AI_ENDPOINT: null, AI_TIMEOUT_MS: 60000 };

  const log = (state, entry) => { if (L.store && L.store.logActivity) L.store.logActivity(state, Object.assign({ kind: 'ai_request' }, entry)); };
  const isConfigured = () => !!cfg().AI_ENDPOINT;

  const fail = (message, extra) => Object.assign(new Error(message), extra);

  async function fetchAiCase(context, knownTags) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), cfg().AI_TIMEOUT_MS);
    let res;
    try {
      res = await fetch(cfg().AI_ENDPOINT.replace(/\/$/, '') + '/case', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(context), signal: ctl.signal
      });
    } catch (e) {
      const timedOut = e && e.name === 'AbortError';
      throw fail(timedOut ? 'The case generator took too long.' : 'Could not reach the case generator.', { code: timedOut ? 'timeout' : 'network' });
    } finally {
      clearTimeout(timer);
    }
    let data = null;
    try { data = await res.json(); } catch (e) { /* not JSON */ }
    let server = null;                                       // timings measured inside the Worker (embedding, generation, attempts)
    try { server = JSON.parse(res.headers.get('X-LSS-Timing')); } catch (e) { /* header missing or not exposed */ }
    if (!res.ok) throw fail((data && data.message) || 'The case generator returned an error (' + res.status + ').', { code: (data && data.error) || 'http_' + res.status, status: res.status, server });
    const errors = L.cases.validate(data, knownTags);
    if (errors.length) throw fail('The generated case was not valid, so it was discarded.', { code: 'invalid_case_client', server });
    if (L.cases.byId(data.id)) throw fail('The generated case had a clashing id.', { code: 'id_clash', server });
    Object.defineProperty(data, '_server', { value: server, enumerable: false });
    data.source = 'ai';
    return data;
  }

  /**
   * Returns a case. Built-in unless opts.preferAi is set and the generator is configured; when the AI path fails the
   * built-in case comes back with `note` explaining what happened (the app shows it to the learner).
   */
  async function getCase(state, course, opts) {
    const preferAi = !!(opts && opts.preferAi);
    let note = null;
    if (preferAi && isConfigured()) {
      const t0 = Date.now();
      try {
        const E = L.engine;
        const weak = E.weakTopics(course, state, Date.now()).slice(0, 5).map((h) => ({ id: h.category.id, title: h.category.title }));
        const c = await fetchAiCase({ language: 'en', weakTopics: weak, recentCaseIds: Object.keys(state.cases).slice(-50) }, new Set(course.categories.map((c) => c.id)));
        log(state, { ok: true, ms: Date.now() - t0, server: c._server, case_id: c.id });
        return c;
      } catch (e) {
        note = e.message;
        log(state, { ok: false, ms: Date.now() - t0, code: e.code || 'error', status: e.status || null, message: e.message, server: e.server || null });
      }
    } else if (preferAi) {
      note = 'AI case generation is not configured yet.';
    }
    const c = L.cases.nextCase(state);
    return Object.assign({ source: 'library' }, c, note ? { note } : {});
  }

  L.ai = { isConfigured, getCase };
})(globalThis);
