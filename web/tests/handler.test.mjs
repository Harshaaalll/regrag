import test from "node:test";
import assert from "node:assert/strict";
import { answerHandler } from "../handler.mjs";

const chunks = [{ text: "The bank shall report the breach within 30 days.", doc: "A", page: 4, pageEnd: 4 }];
const GOOD = { answered: true, claims: [{ claim: "Report in 30 days.", passage: 1, quote: "shall report the breach within 30 days" }] };
const gemini = (reply) => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] });

/** A handler with a fake Gemini. `replies(model)` makes each response; `calls` lists the models asked. */
function setup(t, replies = () => gemini(GOOD)) {
  const calls = [];
  const time = { now: Date.parse("2026-12-29T10:00:00Z") };
  t.mock.method(globalThis, "fetch", async (url) => {
    const model = String(url).match(/models\/(.+):/)[1];
    calls.push(model);
    return replies(model);
  });
  const logged = t.mock.method(console, "error", () => {});
  const post = answerHandler({ chunks, version: "v1", key: "secret-key", clock: () => time.now });
  const send = async (body = {}, headers = {}) => {
    const full = typeof body === "string" ? body : JSON.stringify({ question: "When to report?", passages: [0], version: "v1", ...body });
    const response = await post(
      new Request("http://site.test/api/answer", { method: "POST", body: full, headers: { origin: "http://site.test", host: "site.test", ...headers } }),
    );
    const text = await response.text();
    assert.ok(!text.includes("secret-key"));
    return [response.status, JSON.parse(text)];
  };
  return { send, calls, time, logged };
}

test("a good request gets a checked answer, and asking again is free", async (t) => {
  const { send, calls } = setup(t);
  const [status, answer] = await send();
  assert.equal(status, 200);
  assert.equal(answer.status, "answered");
  assert.equal(answer.claims[0].page, 4);
  await send();
  assert.equal(calls.length, 1);
});

test("bad requests are refused before Gemini is asked", async (t) => {
  const { send, calls } = setup(t);
  const cases = [
    [403, {}, { origin: "http://other.test" }],
    [403, {}, { origin: "" }],
    [451, {}, { "x-vercel-ip-country": "DE" }],
    [400, "not json"],
    [400, "null"],
    [400, { question: "" }],
    [400, { question: "x".repeat(301) }],
    [400, { question: { a: 1 } }],
    [400, { passages: [] }],
    [400, { passages: [0, 0] }],
    [400, { passages: [99] }],
    [400, { passages: ["length"] }],
    [409, { version: "old" }],
    [413, { question: "x".repeat(3000) }],
    [422, { question: "My PAN is ABCDE1234F" }],
  ];
  for (const [status, body, headers] of cases) assert.equal((await send(body, headers))[0], status, JSON.stringify(body).slice(0, 60));
  assert.equal(calls.length, 0);
});

test("a made-up quote is never shown", async (t) => {
  const { send } = setup(t, () => gemini({ answered: true, claims: [{ claim: "Never report.", passage: 1, quote: "the bank need not report any breach" }] }));
  assert.deepEqual(await send(), [200, { status: "withheld", model: "gemini-3.5-flash-lite" }]);
});

test("one visitor gets five new answers a minute", async (t) => {
  const { send, time } = setup(t);
  for (let i = 0; i < 5; i++) assert.equal((await send({ question: `Question ${i}` }))[0], 200);
  assert.deepEqual(await send({ question: "One more" }), [429, { error: "too_fast" }]);
  assert.equal((await send({ question: "One more" }, { "x-real-ip": "2.2.2.2" }))[0], 200, "another visitor is not affected");
  time.now += 61_000;
  assert.equal((await send({ question: "One more again" }))[0], 200);
});

test("the second model steps in when the first has no quota", async (t) => {
  const { send, calls } = setup(t, (model) => (model.includes("3.5") ? new Response("", { status: 429 }) : gemini(GOOD)));
  assert.equal((await send())[1].model, "gemini-3.1-flash-lite");
  await send({ question: "Another" });
  assert.deepEqual(calls, ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.1-flash-lite"], "the first one rests");
});

test("when Gemini is down it is left alone for a minute, then tried again", async (t) => {
  let up = false;
  const { send, calls, time, logged } = setup(t, () => (up ? gemini(GOOD) : new Response("", { status: 503 })));
  for (let i = 0; i < 2; i++) assert.deepEqual(await send({ question: `Private words ${i}` }), [503, { error: "failed" }]);
  assert.equal(calls.length, 4);
  assert.deepEqual(await send({ question: "Third" }), [503, { error: "failed" }], "down is not reported as no quota");
  assert.equal(calls.length, 4, "no waiting on a model that is down");
  up = true;
  time.now += 61_000;
  assert.equal((await send({ question: "Fourth" }))[0], 200);
  assert.ok(!JSON.stringify(logged.mock.calls.map((c) => c.arguments)).includes("Private"), "questions are not logged");
});

test("no quota anywhere says so, also while the models rest", async (t) => {
  const { send, calls } = setup(t, () => new Response("", { status: 429 }));
  assert.deepEqual(await send(), [503, { error: "quota" }]);
  assert.deepEqual(await send({ question: "Again" }), [503, { error: "quota" }]);
  assert.equal(calls.length, 2);
});
