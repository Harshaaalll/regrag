// Scores the keyword baseline on the golden questions with the same search.js the page runs.
// Run: node web/eval.mjs   -> reports/<date>-bm25-web.json and web/data/report.json (same content)
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { buildIndex, search, strength, chooseCutoff, gateStats } from "./search.js";

const here = new URL(".", import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(path, here), "utf8"));
const corpus = read("data/corpus.json");
const questions = read("data/questions.json");
const index = buildIndex(corpus.chunks);

const rows = questions.map((item) => {
  const hits = search(index, item.q, 20);
  // strict: the passage starts on a gold page. loose: its assumed page span covers one. The document must match.
  const rank = (test) => {
    const i = hits.findIndex((h) => h.chunk.doc === item.doc && item.pages.some((p) => test(h.chunk, p)));
    return i < 0 ? null : i + 1;
  };
  const answerable = item.tag !== "unanswerable";
  return {
    id: item.id, split: item.split, tag: item.tag, q: item.q, doc: item.doc, pages: item.pages, answerable,
    score: Math.round(strength(item.q, hits[0]?.score ?? 0) * 1000) / 1000,
    rankStrict: answerable ? rank((c, p) => c.page === p) : null,
    rankLoose: answerable ? rank((c, p) => c.page <= p && p <= c.pageEnd) : null,
  };
});

const answerable = rows.filter((r) => r.answerable);
const hitsAt = (key) =>
  Object.fromEntries([1, 3, 5, 20].map((k) => [k, answerable.filter((r) => r[key] && r[key] <= k).length]));
const train = rows.filter((r) => r.split === "train");
const test = rows.filter((r) => r.split === "test");
const cutoff = chooseCutoff(train);

const report = {
  design: "bm25-web",
  date: new Date().toISOString().slice(0, 10),
  note: "Keyword search only, no AI model. Questions were drafted and checked by an LLM, not a human. The cut-off was chosen on the train half. With 5 unanswerable questions in each half, one question moves the refusal rate by 20 points.",
  corpusVersion: corpus.version,
  documents: corpus.docs.length,
  passages: corpus.chunks.length,
  cutoff,
  retrieval: { questions: answerable.length, hitsStrict: hitsAt("rankStrict"), hitsLoose: hitsAt("rankLoose") },
  refusal: { train: gateStats(train, cutoff), test: gateStats(test, cutoff) },
  rows,
};
const json = JSON.stringify(report, null, 1) + "\n";
mkdirSync(new URL("../reports/", here), { recursive: true });
writeFileSync(new URL(`../reports/${report.date}-bm25-web.json`, here), json);
writeFileSync(new URL("data/report.json", here), json);
console.log(JSON.stringify({ cutoff, ...report.retrieval, ...report.refusal }, null, 1));
