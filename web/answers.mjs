// Asks for written answers to a fixed sample of benchmark questions, and saves them.
// The page shows saved answers for free. The free key has a daily limit, so this stops and resumes safely.
// Run after web/eval.mjs: GEMINI_API_KEY=... node web/answers.mjs [how many answerable questions]
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { MODELS, NoQuota, writeAnswer } from "./answer.mjs";
import { buildIndex, findByKeyword } from "./search.js";

const at = (path) => new URL(path, import.meta.url);
const read = (path) => JSON.parse(readFileSync(at(path), "utf8"));
const OUT = at("data/answers.json");
const MODEL = MODELS[0]; // one model only, so the scores describe one thing
const EXAMPLES = ["What is a green deposit?"]; // on the Ask page, not scored
const WANTED = Number(process.argv[2]) || 62;
const GAP = 4500; // ms between requests, to stay under the free per-minute limit

const corpus = read("data/corpus.json");
const checks = read("data/checks.json");
const report = read("data/report.json");
const results = read("data/results.json");
const fresh = { corpusVersion: corpus.version, model: MODEL, rows: {} };
const old = existsSync(OUT) ? read("data/answers.json") : fresh;
const saved = old.corpusVersion === fresh.corpusVersion && old.model === MODEL ? old : fresh;

/** The five passages in the order the page shows them: best fit first. */
const passages = (id) => {
  const { ids, fits } = checks.rows[id];
  return ids.map((x, i) => [x, fits[i]]).sort((a, b) => b[1] - a[1]).map(([x]) => x);
};
// A fixed shuffle: the same questions every run, and a larger sample keeps the smaller one.
const order = (id) => createHash("sha256").update(id).digest("hex");
const shown = results.filter((r) => r.split === "test" && r.checked[0] >= report.methods.checked.cutoff);
const trick = shown.filter((r) => r.kind !== "answerable");
const good = shown.filter((r) => r.kind === "answerable").sort((a, b) => (order(a.id) < order(b.id) ? -1 : 1)).slice(0, WANTED);
const index = buildIndex(corpus.chunks);
const examples = EXAMPLES.map((q) => ({ q, kind: "example", ids: findByKeyword(index, q, 5).hits.map((h) => h.id) }));
const todo = [...examples, ...trick, ...good].filter((r) => !saved.rows[r.q]);
console.log(`${trick.length} trick and ${good.length} answerable, ${todo.length} still to ask`);

let empty = false;
async function askOne(r) {
  const ids = r.ids || passages(r.id);
  try {
    const { model, ...answer } = await writeAnswer(r.q, ids.map((i) => corpus.chunks[i]), { key: process.env.GEMINI_API_KEY, model: MODEL, timeout: 30000 });
    saved.rows[r.q] = { id: r.id, kind: r.kind, passages: ids, ...answer };
    writeFileSync(OUT, JSON.stringify(saved, null, 1) + "\n");
  } catch (error) {
    if (error instanceof NoQuota) empty = true;
    else console.log(r.id, error.message);
  }
}
// Starts one request every GAP without waiting for the last reply, which can take 10 seconds.
const running = [];
for (const r of todo) {
  if (empty) break;
  running.push(askOne(r));
  await new Promise((done) => setTimeout(done, GAP));
}
await Promise.all(running);
if (empty) console.log("The free allowance is used up for now. Run this again later to continue.");

// `judged` (right, partly, wrong) and `why` are added to a row by a separate AI judge that reads the passages.
const count = (rows, key) => {
  const counts = {};
  for (const r of rows) {
    const value = saved.rows[r.q]?.[key] || (key === "status" ? "not_asked" : "");
    if (value) counts[value] = (counts[value] || 0) + 1;
  }
  return counts;
};
saved.summary = {
  trick: { reached: trick.length, total: results.filter((r) => r.split === "test" && r.kind !== "answerable").length, ...count(trick, "status") },
  answerable: { asked: good.length, passed: shown.length - trick.length, ...count(good, "status"), sample: good.map((r) => r.id), judged: count(good, "judged") },
};
writeFileSync(OUT, JSON.stringify(saved, null, 1) + "\n");
writeFileSync(at(`../reports/${report.date}-written-answers.json`), JSON.stringify(saved, null, 1) + "\n");
console.log(JSON.stringify(saved.summary, null, 1));
