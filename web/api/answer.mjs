// POST { question, passages: [ids] } -> a checked short answer. Runs on Vercel; the key stays here.
// It takes passage ids, never text, so it cannot be used as a free general chatbot. Questions are not logged.
import { readFileSync } from "node:fs";
import { MODELS, NoQuota, looksPersonal, writeAnswer } from "../answer.mjs";

export const config = { maxDuration: 30 };

const { chunks, version } = JSON.parse(readFileSync(new URL("../data/corpus.json", import.meta.url), "utf8"));
// Google's terms do not allow a free key to serve visitors in the EU/EEA, the UK or Switzerland.
const NOT_SERVED = new Set("AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO GB CH".split(" "));
const MINUTE = 60_000;
const PER_VISITOR = 5; // a minute
const PER_DAY = 300; // new answers from this server copy
const KEEP = 500;

// Memory of this one server copy: it is lost on restart and not shared, so Google's own free limit is the real cap.
const remembered = new Map();
const visits = new Map();
const resting = new Map();
let today = { date: "", asked: 0 };

const reply = (status, body) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

function tooFast(visitor, now) {
  if (visits.size > 5000) visits.clear();
  const recent = (visits.get(visitor) || []).filter((t) => now - t < MINUTE);
  if (recent.length >= PER_VISITOR) return true;
  visits.set(visitor, [...recent, now]);
  return false;
}

function sameSite(request) {
  try {
    return new URL(request.headers.get("origin")).host === request.headers.get("host");
  } catch {
    return false;
  }
}

export async function POST(request) {
  if (!sameSite(request)) return reply(403, { error: "not_allowed" });
  if (NOT_SERVED.has(request.headers.get("x-vercel-ip-country"))) return reply(451, { error: "region" });
  const text = await request.text();
  if (text.length > 2000) return reply(413, { error: "bad_request" });
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return reply(400, { error: "bad_request" });
  }
  const question = typeof body?.question === "string" ? body.question.trim() : "";
  const ids = body?.passages;
  const valid = Array.isArray(ids) && ids.length > 0 && ids.length <= 5 && new Set(ids).size === ids.length && ids.every((i) => Number.isInteger(i) && chunks[i]);
  if (!question || question.length > 300 || !valid) return reply(400, { error: "bad_request" });
  if (body.version !== version) return reply(409, { error: "old_page" });
  if (looksPersonal(question)) return reply(422, { error: "personal" });

  const name = `${question.toLowerCase()}|${ids}`;
  if (remembered.has(name)) return reply(200, remembered.get(name));
  const now = Date.now();
  if (tooFast(request.headers.get("x-real-ip") || "local", now)) return reply(429, { error: "too_fast" });

  const date = new Date(now).toISOString().slice(0, 10);
  if (today.date !== date) today = { date, asked: 0 };
  if (today.asked >= PER_DAY) return reply(503, { error: "quota" });
  today.asked += 1;

  let empty = true; // every model is out of free quota
  for (const model of MODELS) {
    if (resting.get(model) > now) continue;
    try {
      const answer = await writeAnswer(question, ids.map((i) => chunks[i]), { key: process.env.GEMINI_API_KEY, model });
      if (remembered.size >= KEEP) remembered.delete(remembered.keys().next().value);
      remembered.set(name, answer);
      return reply(200, answer);
    } catch (error) {
      if (error instanceof NoQuota) resting.set(model, now + MINUTE);
      else empty = false;
      console.error("answer failed:", model, error.name); // never the question
    }
  }
  return reply(503, { error: empty ? "quota" : "failed" });
}
