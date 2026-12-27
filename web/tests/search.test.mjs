import test from "node:test";
import assert from "node:assert/strict";
import { buildIndex, chooseCutoff, gateStats, search, strength, tokenize } from "../search.js";

const chunks = ["a small account has a balance limit", "credit card billing", "small print on a card"].map((text) => ({ text }));

test("tokenize lowercases, keeps Hindi words whole and drops punctuation", () => {
  assert.deepEqual(tokenize("KYC, बैंक?"), ["kyc", "बैंक"]);
  assert.deepEqual(tokenize("  ?! "), []);
});

test("BM25 score matches a hand calculation", () => {
  const index = buildIndex([{ text: "x y" }, { text: "y z" }]);
  // one of two passages has x: weight = ln(1 + 1.5 / 1.5) = ln 2; average length, count 1, so the rest is 1
  assert.ok(Math.abs(search(index, "x")[0].score - Math.log(2)) < 1e-12);
});

test("search ranks the best passage first and skips passages with no shared word", () => {
  const index = buildIndex(chunks);
  const hits = search(index, "small account balance");
  assert.equal(hits[0].chunk, chunks[0]);
  assert.equal(hits.length, 2);
  assert.deepEqual(search(index, "cricket"), []);
  assert.deepEqual(search(index, ""), []);
});

test("words like constructor are treated as words", () => {
  assert.deepEqual(search(buildIndex(chunks), "constructor __proto__"), []);
});

test("strength divides by the square root of the distinct words", () => {
  assert.equal(strength("a b c d", 10), 5);
  assert.equal(strength("a a a", 10), 10);
  assert.equal(strength("", 10), 0);
});

test("cut-off separates the groups at the middle of the widest gap", () => {
  const rows = [1, 2].map((score) => ({ answerable: false, score })).concat([6, 7].map((score) => ({ answerable: true, score })));
  assert.equal(chooseCutoff(rows), 4);
  assert.deepEqual(gateStats(rows, 4), { answerable: 2, answered: 2, unanswerable: 2, refused: 2 });
  assert.deepEqual(gateStats(rows, 6.5), { answerable: 2, answered: 1, unanswerable: 2, refused: 2 });
});
