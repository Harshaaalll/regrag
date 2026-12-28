// Re-reads the best passages for every benchmark question with the checker model and saves its scores, because this
// is the slow part (about 15 minutes on a laptop CPU). Stops and resumes safely. Run: node web/check.mjs
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import * as transformers from "@huggingface/transformers";
import { CHECKED, CHECKER, loadChecker, loadModel } from "./model.mjs";
import { buildIndex, findCombined } from "./search.js";

const at = (path) => new URL(path, import.meta.url);
const OUT = at("data/checks.json");
const corpus = JSON.parse(readFileSync(at("data/corpus.json"), "utf8"));
const vectors = new Int8Array(readFileSync(at("data/vectors.bin")));
const questions = readFileSync(at("../evals/data/questions-v1.jsonl"), "utf8").trim().split("\n").slice(1).map((l) => JSON.parse(l));

const fresh = { corpusVersion: corpus.version, model: CHECKER, rows: {} };
const old = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : fresh;
const saved = old.corpusVersion === fresh.corpusVersion && old.model === CHECKER ? old : fresh;
const index = buildIndex(corpus.chunks);
const model = await loadModel(transformers);
const check = await loadChecker(transformers);
const todo = questions.filter((q) => !saved.rows[q.id]);
const started = Date.now();
for (const [n, q] of todo.entries()) {
  const [vector] = await model.queries([q.q]);
  const { hits } = findCombined(index, vectors, q.q, vector, 0, CHECKED);
  const fits = await check(q.q, hits.map((h) => h.chunk.text));
  saved.rows[q.id] = { ids: hits.map((h) => h.id), fits: fits.map((x) => Math.round(x * 1000) / 1000) };
  if (n % 50 === 49 || n === todo.length - 1) {
    writeFileSync(OUT, JSON.stringify(saved));
    console.log(`${n + 1} of ${todo.length}, ${Math.round((Date.now() - started) / 1000)} s`);
  }
}
