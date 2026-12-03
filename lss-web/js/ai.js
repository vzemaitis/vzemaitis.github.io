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

  const isConfigured = () => !!cfg().AI_ENDPOINT;

  async function fetchAiCase(context, knownTags) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), cfg().AI_TIMEOUT_MS);
    let res;
    try {
      res = await fetch(cfg().AI_ENDPOINT.replace(/\/$/, '') + '/case', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(context), signal: ctl.signal
      });
    } catch (e) {
      throw new Error(e && e.name === 'AbortError' ? 'The case generator took too long.' : 'Could not reach the case generator.');
    } finally {
      clearTimeout(timer);
    }
    let data = null;
    try { data = await res.json(); } catch (e) { /* not JSON */ }
    if (!res.ok) throw new Error((data && data.message) || 'The case generator returned an error (' + res.status + ').');
    const errors = L.cases.validate(data, knownTags);
    if (errors.length) throw new Error('The generated case was not valid, so it was discarded.');
    if (L.cases.byId(data.id)) throw new Error('The generated case had a clashing id.');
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
      try {
        const E = L.engine;
        const weak = E.weakTopics(course, state, Date.now()).slice(0, 5).map((h) => ({ id: h.category.id, title: h.category.title }));
        return await fetchAiCase({ language: 'en', weakTopics: weak, recentCaseIds: Object.keys(state.cases).slice(-50) }, new Set(course.categories.map((c) => c.id)));
      } catch (e) {
        note = e.message;
      }
    } else if (preferAi) {
      note = 'AI case generation is not configured yet.';
    }
    const c = L.cases.nextCase(state);
    return Object.assign({ source: 'library' }, c, note ? { note } : {});
  }

  L.ai = { isConfigured, getCase };
})(globalThis);
