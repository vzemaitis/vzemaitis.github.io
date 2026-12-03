/*
 * Turns the course into retrieval chunks. Only the course content is used (source JSON + our notes and question
 * explanations). The e-book is NOT part of the corpus: it is copyrighted and must not be published.
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const MAX_CHARS = 800;

export function loadCourse() {
  require(path.join(ROOT, 'data/content-data.js'));
  require(path.join(ROOT, 'js/content.js'));
  return globalThis.LSS.content.load();
}

/** Splits text into pieces of at most `max` characters, on sentence or item boundaries. */
export function splitText(text, max = MAX_CHARS) {
  if (text.length <= max) return [text];
  const parts = text.split(/(?<=[.;!?])\s+/);
  const out = [];
  let cur = '';
  for (const p of parts) {
    if (p.length > max) {                                // an unbroken sentence: cut on words
      if (cur) { out.push(cur); cur = ''; }
      let piece = '';
      for (const w of p.split(' ')) {
        if ((piece + ' ' + w).trim().length > max) { out.push(piece); piece = w; } else piece = (piece + ' ' + w).trim();
      }
      cur = piece;
      continue;
    }
    if ((cur + ' ' + p).trim().length > max) { out.push(cur); cur = p; } else cur = (cur + ' ' + p).trim();
  }
  if (cur) out.push(cur);
  return out;
}

const asText = (v) => (Array.isArray(v) ? v.join(', ') : String(v));

export function buildChunks(course) {
  const chunks = [];
  for (const c of course.categories) {
    const head = `Lesson ${c.id} "${c.title}"`;
    const add = (type, text) => splitText(text).forEach((t, i, all) => {
      const n = chunks.filter((x) => x.categoryId === c.id && x.type === type).length + 1;
      chunks.push({ id: `${c.id}#${type}${n}`, categoryId: c.id, type, text: t });
    });
    add('overview', `${head}. Key topics: ${c.topics.join('; ')}.`);
    if (c.notes.length) add('notes', `${head} notes: ${c.notes.join(' ')}`);
    if (c.referenceTable.length) add('reference', `${head} reference: ${c.referenceTable.map(([k, v]) => `${k}: ${asText(v)}`).join('; ')}`);
    if (c.formulas.length) add('formulas', `${head} formulas: ${c.formulas.join(' | ')}`);
    for (const q of c.questions) {
      chunks.push({
        id: `${q.id}`, categoryId: c.id, type: 'qa',
        text: `${head} question: ${q.text} Correct answer: ${q.options[q.correctIndex]}. Why: ${q.explanation}`.slice(0, MAX_CHARS * 2)
      });
    }
  }
  return chunks;
}
