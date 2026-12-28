// Picks 100 benchmark questions for a person to judge blind, and scores the verdicts that come back.
// Make the sample: node web/review.mjs      Score it: node web/review.mjs <the string of y, n and u>
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const at = (path) => new URL(path, import.meta.url);
const [head, ...questions] = readFileSync(at("../evals/data/questions-v1.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
const { rows: checks } = JSON.parse(readFileSync(at("data/checks.json"), "utf8"));
const NAME = "questions-v1-sample-2";

const order = (id) => createHash("sha256").update(NAME + id).digest("hex");
const shuffled = [...questions].sort((a, b) => (order(a.id) < order(b.id) ? -1 : 1));
const SIZES = { answerable: 77, missing_term: 11, near_miss: 12 }; // each kind's share of the full set
const chosen = new Set(Object.entries(SIZES).flatMap(([kind, n]) => shuffled.filter((q) => q.kind === kind).slice(0, n)));
const picked = shuffled.filter((q) => chosen.has(q));
// An answerable question comes with its own passage, a trick question with the passage that fits it best.
const closest = ({ ids, fits }) => ids[fits.indexOf(Math.max(...fits))];
const rows = picked.map((q) => ({ q: q.q, passage: q.kind === "answerable" ? q.gold[0] : closest(checks[q.id]) }));

const verdicts = process.argv[2];
if (!verdicts) {
  writeFileSync(at("data/review.json"), JSON.stringify({ name: NAME, corpusVersion: head.corpusVersion, rows }) + "\n");
  console.log(`${rows.length} questions, ${picked.filter((q) => q.kind !== "answerable").length} of them tricks`);
} else {
  if (!/^[ynu]{100}$/.test(verdicts)) throw new Error("Expected 100 letters, each y, n or u");
  const pairs = picked.map((q, i) => ({ id: q.id, label: q.kind === "answerable" ? "y" : "n", person: verdicts[i] }));
  const sure = pairs.filter((p) => p.person !== "u");
  const share = (test) => sure.filter(test).length / sure.length;
  const agree = share((p) => p.label === p.person);
  const chance = share((p) => p.label === "y") * share((p) => p.person === "y") + share((p) => p.label === "n") * share((p) => p.person === "n");
  console.log({ sure: sure.length, unsure: 100 - sure.length, agree, kappa: (agree - chance) / (1 - chance), disagree: sure.filter((p) => p.label !== p.person) });
}
