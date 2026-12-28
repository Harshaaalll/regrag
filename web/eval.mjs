// Scores the three search methods on evals/data/questions-v1.jsonl with the same search.js the page runs.
// Run after web/check.mjs: node web/eval.mjs   -> reports/<date>-web-search.json, web/data/report.json (summary), web/data/results.json
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import * as transformers from "@huggingface/transformers";
import { CHECKER, MODEL, loadModel } from "./model.mjs";
import { buildIndex, chooseCutoff, findByKeyword, findCombined, gateStats, recheck, separation } from "./search.js";

const at = (path) => new URL(path, import.meta.url);
const corpus = JSON.parse(readFileSync(at("data/corpus.json"), "utf8"));
const made = JSON.parse(readFileSync(at("data/vectors.json"), "utf8"));
const vectors = new Int8Array(readFileSync(at("data/vectors.bin")));
const [head, ...questions] = readFileSync(at("../evals/data/questions-v1.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
if (head.corpusVersion !== corpus.version || made.corpusVersion !== corpus.version) {
  throw new Error("The questions, vectors and documents were built from different versions");
}

const checks = JSON.parse(readFileSync(at("data/checks.json"), "utf8"));
if (checks.corpusVersion !== corpus.version || checks.model !== CHECKER) throw new Error("Run web/check.mjs again");

const index = buildIndex(corpus.chunks);
const model = await loadModel(transformers);
const queryVectors = [];
// One at a time, like the page: this compressed model gives slightly different vectors for a batch.
for (const q of questions) queryVectors.push(...(await model.queries([q.q])));

const DEPTH = 20;
const WEIGHTS = [0, 10, 20, 30, 40, 60, 80, 100, 150];
const CHECK_WEIGHTS = [0, 1, 2, 3, 5, 8, 12, 20, 40];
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
      found: Object.fromEntries([1, 3, 5].map((k) => [k, good.filter((r) => r.rank && r.rank <= k).length])),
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
const best = (list) => list.reduce((a, b) => (b.trainSeparation > a.trainSeparation ? b : a));
const combined = best(tried);
const triedChecks = CHECK_WEIGHTS.map((weight) => ({
  weight,
  ...run(
    searched.map((f, i) => {
      const { ids, fits } = checks.rows[questions[i].id];
      if (ids.some((id, j) => id !== f.hits[j].id)) throw new Error(`Search changed since web/check.mjs ran: ${questions[i].id}`);
      const found = { hits: f.hits.slice(0, ids.length), score: f.base + combined.weight * f.meaning };
      return recheck(found, fits, weight);
    }),
  ),
}));
const checked = best(triedChecks);

const count = (test) => questions.filter(test).length;
const summary = {
  date: new Date().toISOString().slice(0, 10),
  corpusVersion: corpus.version,
  questionSet: "questions-v1",
  model: MODEL,
  checker: CHECKER,
  note: "Questions were written by AI agents from the passages. Code confirmed every answer quote is in its passage; a second AI check removed trick questions that had an answer. No human has verified them. The cut-off and meaning weight were chosen on the train third; all scores are on the test two thirds.",
  counts: { questions: questions.length, answerable: count((q) => q.kind === "answerable"), trick: count((q) => q.kind !== "answerable"), test: count((q) => q.split === "test") },
  docs: corpus.docs,
  weight: combined.weight,
  checkWeight: checked.weight,
  methods: { keyword: keyword.summary, combined: combined.summary, checked: checked.summary },
};
const results = questions.map((q, i) => ({
  id: q.id, split: q.split, kind: q.kind, q: q.q, doc: q.doc, page: q.page,
  keyword: [keyword.rows[i].score, keyword.rows[i].rank],
  combined: [combined.rows[i].score, combined.rows[i].rank],
  checked: [checked.rows[i].score, checked.rows[i].rank],
}));
mkdirSync(at("../reports/"), { recursive: true });
writeFileSync(at(`../reports/${summary.date}-web-search.json`), JSON.stringify({ ...summary, results }, null, 1) + "\n");
writeFileSync(at("data/report.json"), JSON.stringify(summary) + "\n");
writeFileSync(at("data/results.json"), JSON.stringify(results) + "\n");
console.log("train separation by weight", tried.map((t) => `${t.weight}: ${round(t.trainSeparation)}`).join(", "));
console.log("train separation by check weight", triedChecks.map((t) => `${t.weight}: ${round(t.trainSeparation)}`).join(", "));
console.log(JSON.stringify({ weight: combined.weight, checkWeight: checked.weight, ...summary.methods }, null, 1));
