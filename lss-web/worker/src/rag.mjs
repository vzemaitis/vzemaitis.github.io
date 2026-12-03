/* Retrieval over the pre-computed index: cosine similarity (vectors are L2-normalised, so a dot product). */
export function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/**
 * Returns the best chunks for a query vector.
 *  boostIds   lesson ids that should be favoured (the learner's weak topics): +boost on the similarity
 *  perLesson  at most this many chunks from one lesson, so the context stays varied
 */
export function retrieve(index, queryVec, { k = 8, boostIds = [], boost = 0.05, perLesson = 3 } = {}) {
  const boosted = new Set(boostIds);
  const scored = index.chunks.map((c) => ({ c, score: dot(queryVec, c.v) + (boosted.has(c.categoryId) ? boost : 0) }));
  scored.sort((a, b) => b.score - a.score);
  const per = {};
  const out = [];
  for (const { c, score } of scored) {
    per[c.categoryId] = (per[c.categoryId] || 0) + 1;
    if (per[c.categoryId] > perLesson) continue;
    out.push({ id: c.id, categoryId: c.categoryId, type: c.type, text: c.text, score });
    if (out.length >= k) break;
  }
  return out;
}

export function validIndex(idx, dims) {
  return !!idx && idx.version === 1 && idx.dims === dims && Array.isArray(idx.chunks) && idx.chunks.length > 0
    && idx.chunks.every((c) => Array.isArray(c.v) && c.v.length === dims && typeof c.text === 'string' && c.categoryId);
}
