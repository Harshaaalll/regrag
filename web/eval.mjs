// Scores both search methods on evals/data/questions-v1.jsonl with the same search.js the page runs.
// Run: node web/eval.mjs   -> reports/<date>-web-search.json, web/data/report.json (summary), web/data/results.json
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import * as transformers from "@huggingface/transformers";
import { MODEL, loadModel } from "./model.mjs";
import { buildIndex, chooseCutoff, findByKeyword, findCombined, gateStats, separation } from "./search.js";

const at = (path) => new URL(path, import.meta.url);
const corpus = JSON.parse(readFileSync(at("data/corpus.json"), "utf8"));
const made = JSON.parse(readFileSync(at("data/vectors.json"), "utf8"));
const vectors = new Int8Array(readFileSync(at("data/vectors.bin")));
const [head, ...questions] = readFileSync(at("../evals/data/questions-v1.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
if (head.corpusVersion !== corpus.version || made.corpusVersion !== corpus.version) {
  throw new Error("The questions, vectors and documents were built from different versions");
}

const index = buildIndex(corpus.chunks);
const model = await loadModel(transformers);
const queryVectors = [];
for (let i = 0; i < questions.length; i += 16) {
  queryVectors.push(...(await model.queries(questions.slice(i, i + 16).map((q) => q.q))));
}

const DEPTH = 20;
const WEIGHTS = [0, 10, 20, 30, 40, 60, 80, 100, 150];
const round = (x) => Math.round(x * 1000) / 1000;

function run(found) {
  const rows = questions.map((q, i) => {
    const { hits, score } = found[i];
    const rank = hits.findIndex((h) => q.gold.includes(h.id)) + 1;
    return { split: q.split, kind: q.kind, doc: q.doc, answerable: q.kind === "answerable", score: round(score), rank: rank || null };
  });
  const train = rows.filter((r) => r.split === "train");
  const test = rows.filter((r) => r.split === "test");
  const cutoff = chooseCutoff(train);
  const good = test.filter((r) => r.answerable);
  const trick = (kind) => test.filter((r) => r.kind === kind);
  return {
    rows,
    trainSeparation: separation(train),
    summary: {
      cutoff,
      scale: [Math.min(...test.map((r) => r.score)), Math.max(...test.map((r) => r.score))],
      found: Object.fromEntries([1, 3, 5, 20].map((k) => [k, good.filter((r) => r.rank && r.rank <= k).length])),
      gate: gateStats(test, cutoff),
      right: good.filter((r) => r.score >= cutoff && r.rank && r.rank <= 5).length, // what a visitor gets: found and not refused
      letThrough: Object.fromEntries(
        ["missing_term", "near_miss"].map((k) => [k, { of: trick(k).length, answered: trick(k).filter((r) => r.score >= cutoff).length }]),
      ),
      separation: round(separation(test)),
    },
  };
}

const keyword = run(questions.map((q) => findByKeyword(index, q.q, DEPTH)));
// The weight changes only the refusal score, not the ranking, so each search runs once.
const searched = questions.map((q, i) => findCombined(index, vectors, q.q, queryVectors[i], 0, DEPTH));
const tried = WEIGHTS.map((weight) => ({
  weight,
  ...run(searched.map((f) => ({ hits: f.hits, score: f.base + weight * f.meaning }))),
}));
const combined = tried.reduce((best, x) => (x.trainSeparation > best.trainSeparation ? x : best));

const count = (test) => questions.filter(test).length;
const summary = {
  date: new Date().toISOString().slice(0, 10),
  corpusVersion: corpus.version,
  questionSet: "questions-v1",
  model: MODEL,
  note: "Questions were written by AI agents from the passages. Code confirmed every answer quote is in its passage; a second AI check removed trick questions that had an answer. No human has verified them. The cut-off and meaning weight were chosen on the train third; all scores are on the test two thirds.",
  counts: { questions: questions.length, answerable: count((q) => q.kind === "answerable"), trick: count((q) => q.kind !== "answerable"), test: count((q) => q.split === "test") },
  docs: corpus.docs,
  weight: combined.weight,
  methods: { keyword: keyword.summary, combined: combined.summary },
};
const results = questions.map((q, i) => ({
  id: q.id, split: q.split, kind: q.kind, q: q.q, doc: q.doc, page: q.page,
  keyword: [keyword.rows[i].score, keyword.rows[i].rank],
  combined: [combined.rows[i].score, combined.rows[i].rank],
}));
mkdirSync(at("../reports/"), { recursive: true });
writeFileSync(at(`../reports/${summary.date}-web-search.json`), JSON.stringify({ ...summary, results }, null, 1) + "\n");
writeFileSync(at("data/report.json"), JSON.stringify(summary) + "\n");
writeFileSync(at("data/results.json"), JSON.stringify(results) + "\n");
console.log("train separation by weight", tried.map((t) => `${t.weight}: ${round(t.trainSeparation)}`).join(", "));
console.log(JSON.stringify({ weight: combined.weight, ...summary.methods }, null, 1));
