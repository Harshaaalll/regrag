// POST { question, passages: [ids], version } -> a checked short answer. Runs on Vercel; the key stays here.
// It takes passage ids, never text, so it cannot be used as a free general chatbot.
import { readFileSync } from "node:fs";
import { answerHandler } from "../handler.mjs";

export const config = { maxDuration: 30 };

const { chunks, version } = JSON.parse(readFileSync(new URL("../data/corpus.json", import.meta.url), "utf8"));
export const POST = answerHandler({ chunks, version, key: process.env.GEMINI_API_KEY });
