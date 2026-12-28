// Turns every passage into a vector: web/data/vectors.bin (int8) and web/data/vectors.json.
// Run once after build_web_data.py: node web/embed.mjs [limit]
import { readFileSync, writeFileSync } from "node:fs";
import * as transformers from "@huggingface/transformers";
import { MODEL, SIZE, loadModel, toInt8 } from "./model.mjs";

const at = (path) => new URL(path, import.meta.url);
const corpus = JSON.parse(readFileSync(at("data/corpus.json"), "utf8"));
const titles = new Map(corpus.docs.map((d) => [d.id, d.title]));
const limit = Number(process.argv[2] ?? corpus.chunks.length);
const model = await loadModel(transformers);
const vectors = new Int8Array(corpus.chunks.length * SIZE);
// Similar lengths together, so short passages are not padded to the longest one.
const order = corpus.chunks.map((c, i) => i).sort((a, b) => corpus.chunks[a].text.length - corpus.chunks[b].text.length);
const started = Date.now();
const BATCH = 8;
for (let s = 0; s < limit; s += BATCH) {
  const ids = order.slice(s, s + BATCH);
  const out = await model.passages(ids.map((i) => `${titles.get(corpus.chunks[i].doc)}. ${corpus.chunks[i].text}`));
  ids.forEach((id, j) => vectors.set(toInt8(out[j]), id * SIZE));
  if (s % 400 === 0) console.log(`${s + ids.length} passages, ${Math.round((Date.now() - started) / 1000)} s`);
}
if (limit < corpus.chunks.length) {
  console.log("trial run, nothing saved");
} else {
  writeFileSync(at("data/vectors.bin"), vectors);
  writeFileSync(at("data/vectors.json"), JSON.stringify({ model: MODEL, size: SIZE, corpusVersion: corpus.version }));
  console.log(`saved ${corpus.chunks.length} vectors in ${Math.round((Date.now() - started) / 1000)} s`);
}
