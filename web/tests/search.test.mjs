import test from "node:test";
import assert from "node:assert/strict";
import { buildIndex, chooseCutoff, findCombined, gateStats, recheck, search, separation, strength, tokenize } from "../search.js";
import { SIZE, similarities, toInt8 } from "../model.mjs";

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

const axis = (d) => Float32Array.from({ length: SIZE }, (_, i) => (i === d ? 1 : 0));

test("similarity of int8 vectors is the cosine", () => {
  const vectors = new Int8Array(SIZE * 2);
  vectors.set(toInt8(axis(0)), 0);
  vectors.set(toInt8(axis(1)), SIZE);
  assert.deepEqual([...similarities(vectors, axis(1))], [0, 1]);
});

test("combined search finds a passage that shares no word, and adds the meaning score", () => {
  const index = buildIndex(chunks);
  const vectors = new Int8Array(SIZE * 3);
  chunks.forEach((_, i) => vectors.set(toInt8(axis(i)), i * SIZE));
  const found = findCombined(index, vectors, "overdraft", axis(1), 10, 1);
  assert.equal(found.hits[0].chunk, chunks[1]);
  assert.equal(found.score, 10);
});

test("separation is 1 when groups do not overlap and 0.5 when equal", () => {
  const row = (answerable, score) => ({ answerable, score });
  assert.equal(separation([row(true, 2), row(false, 1)]), 1);
  assert.equal(separation([row(true, 1), row(false, 1)]), 0.5);
});

test("recheck puts the best fitting passage first and adds its score", () => {
  const found = { hits: [{ id: 1, chunk: "a" }, { id: 2, chunk: "b" }], score: 10 };
  const checked = recheck(found, [-3, 2], 5);
  assert.deepEqual(checked.hits.map((h) => h.id), [2, 1]);
  assert.equal(checked.score, 20);
});
