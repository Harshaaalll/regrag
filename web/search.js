// BM25 keyword search and the refusal cut-off. The page and the benchmark (web/eval.mjs) both import
// this file, so the numbers shown in the app come from the code the visitor is running.

import { similarities } from "./model.mjs";

const K1 = 1.5;
const B = 0.75;

export function tokenize(text) {
  return text.toLowerCase().match(/[\p{L}\p{M}\p{N}_]+/gu) ?? [];
}

export function buildIndex(chunks) {
  const postings = new Map(); // word -> [chunk, count, chunk, count, ...]
  const lengths = new Uint32Array(chunks.length);
  chunks.forEach((chunk, i) => {
    const words = tokenize(chunk.text);
    lengths[i] = words.length;
    const counts = new Map();
    for (const w of words) counts.set(w, (counts.get(w) ?? 0) + 1);
    for (const [w, n] of counts) {
      if (!postings.has(w)) postings.set(w, []);
      postings.get(w).push(i, n);
    }
  });
  const average = lengths.reduce((a, b) => a + b, 0) / (chunks.length || 1);
  return { chunks, postings, lengths, average };
}

export function wordWeight(index, word) {
  const n = (index.postings.get(word)?.length ?? 0) / 2;
  return n ? Math.log(1 + (index.chunks.length - n + 0.5) / (n + 0.5)) : 0;
}

/** Best passages first: [{ chunk, score }]. A passage that shares no word with the query is never returned. */
export function search(index, query, k = 5) {
  const scores = new Map();
  for (const word of new Set(tokenize(query))) {
    const list = index.postings.get(word);
    if (!list) continue;
    const weight = wordWeight(index, word);
    for (let p = 0; p < list.length; p += 2) {
      const i = list[p];
      const n = list[p + 1];
      const gain = (weight * n * (K1 + 1)) / (n + K1 * (1 - B + (B * index.lengths[i]) / index.average));
      scores.set(i, (scores.get(i) ?? 0) + gain);
    }
  }
  return [...scores]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, k)
    .map(([i, score]) => ({ id: i, chunk: index.chunks[i], score }));
}

/** How strong the best match is. Raw BM25 adds up per query word, so long questions always score higher;
 *  dividing by the square root of the word count keeps short questions from being refused for being short. */
export function strength(query, topScore) {
  const words = new Set(tokenize(query)).size;
  return words ? topScore / Math.sqrt(words) : 0;
}

const POOL = 50; // candidates taken from each method before joining the two lists
const RRF_K = 60;

/** Keyword search only. `score` is what the refusal cut-off is compared with. */
export function findByKeyword(index, query, k = 5) {
  const hits = search(index, query, k);
  return { hits, score: strength(query, hits[0]?.score ?? 0) };
}

/** Keyword and meaning together. The two ranked lists are joined by reciprocal rank fusion, and the refusal
 *  score adds the closest meaning match, times a weight picked on the tuning questions. */
export function findCombined(index, vectors, query, queryVector, weight, k = 5) {
  const keyword = search(index, query, POOL);
  const similar = similarities(vectors, queryVector);
  const closest = [...similar.keys()].sort((a, b) => similar[b] - similar[a]).slice(0, POOL);
  const joined = new Map();
  for (const list of [keyword.map((h) => h.id), closest]) {
    list.forEach((id, rank) => joined.set(id, (joined.get(id) ?? 0) + 1 / (RRF_K + rank + 1)));
  }
  const hits = [...joined]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, k)
    .map(([id, score]) => ({ id, chunk: index.chunks[id], score }));
  const base = strength(query, keyword[0]?.score ?? 0);
  const meaning = similar[closest[0]];
  return { hits, base, meaning, score: base + weight * meaning };
}

/** Reorder the found passages by how well the checker says they fit, and add its best score to the refusal score. */
export function recheck(found, fits, weight) {
  const hits = found.hits
    .map((hit, i) => ({ ...hit, fit: fits[i] }))
    .sort((a, b) => b.fit - a.fit || a.id - b.id);
  return { ...found, hits, score: found.score + weight * hits[0].fit };
}

/** What each cut-off would do to a list of { answerable, score }. */
export function gateStats(rows, cutoff) {
  const answerable = rows.filter((r) => r.answerable);
  const unanswerable = rows.filter((r) => !r.answerable);
  const answered = answerable.filter((r) => r.score >= cutoff).length;
  const refused = unanswerable.filter((r) => r.score < cutoff).length;
  return { answerable: answerable.length, answered, unanswerable: unanswerable.length, refused };
}

/** How often a good question scores above a trick one: 0.5 is a coin toss, 1 is perfect. */
export function separation(rows) {
  const good = rows.filter((r) => r.answerable);
  const trick = rows.filter((r) => !r.answerable);
  let wins = 0;
  for (const a of good) for (const b of trick) wins += a.score > b.score ? 1 : a.score === b.score ? 0.5 : 0;
  return wins / (good.length * trick.length);
}

/** The cut-off with the best average of "answered when it should" and "refused when it should".
 *  Ties go to the middle of the widest gap between scores. Use tuning questions only. */
export function chooseCutoff(rows) {
  const scores = [...new Set(rows.map((r) => r.score))].sort((a, b) => a - b);
  let best = { value: -1, gap: -1, cutoff: 0 };
  for (let i = 1; i < scores.length; i++) {
    const cutoff = (scores[i - 1] + scores[i]) / 2;
    const gap = scores[i] - scores[i - 1];
    const s = gateStats(rows, cutoff);
    const value = (s.answered / s.answerable + s.refused / s.unanswerable) / 2;
    if (value > best.value + 1e-9 || (Math.abs(value - best.value) <= 1e-9 && gap > best.gap)) {
      best = { value, gap, cutoff };
    }
  }
  return Math.round(best.cutoff * 100) / 100;
}

/** Query words worth highlighting: skip words found in so many passages that they carry little meaning. */
export const keyWords = (index, query) => new Set(tokenize(query).filter((w) => wordWeight(index, w) > 1.5));
