// BM25 keyword search and the refusal cut-off. The page and the benchmark (web/eval.mjs) both import
// this file, so the numbers shown in the app come from the code the visitor is running.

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
    .map(([i, score]) => ({ chunk: index.chunks[i], score }));
}

/** How strong the best match is. Raw BM25 adds up per query word, so long questions always score higher;
 *  dividing by the square root of the word count keeps short questions from being refused for being short. */
export function strength(query, topScore) {
  const words = new Set(tokenize(query)).size;
  return words ? topScore / Math.sqrt(words) : 0;
}

/** What each cut-off would do to a list of { answerable, score }. */
export function gateStats(rows, cutoff) {
  const answerable = rows.filter((r) => r.answerable);
  const unanswerable = rows.filter((r) => !r.answerable);
  const answered = answerable.filter((r) => r.score >= cutoff).length;
  const refused = unanswerable.filter((r) => r.score < cutoff).length;
  return { answerable: answerable.length, answered, unanswerable: unanswerable.length, refused };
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
