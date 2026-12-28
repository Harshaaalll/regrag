import test from "node:test";
import assert from "node:assert/strict";
import { judge, looksPersonal, supported } from "../answer.mjs";

const text = "The bank shall report the breach within 30 days, i.e., one month, and pay ₹1,00,000.";
const chunks = [{ text, doc: "A", page: 4, pageEnd: 4 }];

test("a claim needs its quote word for word in the passage", () => {
  assert.ok(supported({ claim: "Report in 30 days.", quote: "shall report the breach within 30 days" }, text));
  assert.ok(supported({ claim: "x", quote: "The bank  shall report the BREACH" }, text), "spacing and case do not matter");
  assert.ok(!supported({ claim: "x", quote: "bank shall report every breach within 30 days" }, text));
  assert.ok(!supported({ claim: "x", quote: "within 30 days" }, text), "too short to prove anything");
  assert.ok(!supported({ claim: "x", quote: "bank shall report the breach within 3" }, text), "no half words");
});

test("a number in the claim must be in the passage", () => {
  const quote = "shall report the breach within 30 days";
  assert.ok(!supported({ claim: "Report in 60 days.", quote }, text));
  assert.ok(supported({ claim: "Pay ₹100,000 in 30 days.", quote }, text), "comma style does not matter");
});

test("a changed symbol, a lost not, a number word or a very long claim fails", () => {
  const rule = "Banks shall not open anonymous accounts and the ratio shall be ≥ 100% at all times.";
  const quote = "Banks shall not open anonymous accounts";
  assert.ok(supported({ claim: "Banks cannot open anonymous accounts.", quote }, rule));
  assert.ok(!supported({ claim: "Banks may open anonymous accounts.", quote }, rule));
  assert.ok(!supported({ claim: "x", quote: "the ratio shall be ≤ 100%" }, rule));
  assert.ok(!supported({ claim: "It is sixty days.", quote: "the ratio shall be ≥ 100%" }, rule));
  assert.ok(!supported({ claim: "no ".repeat(200), quote }, rule));
});

test("one bad claim withholds the whole answer", () => {
  const good = { claim: "Report in 30 days.", passage: 1, quote: "shall report the breach within 30 days" };
  assert.deepEqual(judge({ answered: true, claims: [good] }, chunks), {
    status: "answered",
    claims: [{ claim: good.claim, quote: good.quote, doc: "A", page: 4, pageEnd: 4 }],
  });
  assert.equal(judge({ answered: true, claims: [good, { ...good, passage: 9 }] }, chunks).status, "withheld");
  assert.equal(judge({ answered: false, claims: [good] }, chunks).status, "no_answer");
  assert.equal(judge({ answered: true, claims: [] }, chunks).status, "no_answer");
});

test("personal details are spotted, ordinary questions are not", () => {
  for (const q of ["my aadhaar is 1234 5678 9012", "PAN ABCDE1234F", "mail me at a@b.co", "call 9876543210", "9876.543.210", "१२३४ ५६७८ ९०१२"]) assert.ok(looksPersonal(q), q);
  for (const q of ["Is the limit ₹10,00,00,000 in 2025?", "Rules for 2024-25 and 2025-26?", "What does para 12(3) say about 200 basis points?"]) assert.ok(!looksPersonal(q), q);
});
