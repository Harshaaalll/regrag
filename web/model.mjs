// The small embedding model shared by the browser page and the Node scripts.
export const MODEL = "Xenova/bge-small-en-v1.5";
export const DTYPE = "q8";
export const SIZE = 384;
const QUERY_PREFIX = "Represent this sentence for searching relevant passages: ";

/** `transformers` is the @huggingface/transformers module, from npm in Node or a CDN in the browser. */
export async function loadModel(transformers, onProgress) {
  const pipe = await transformers.pipeline("feature-extraction", MODEL, { dtype: DTYPE, progress_callback: onProgress });
  const run = async (texts) => {
    const out = await pipe(texts, { pooling: "cls", normalize: true });
    return Array.from({ length: texts.length }, (_, i) => out.data.slice(i * SIZE, (i + 1) * SIZE));
  };
  return { passages: run, queries: (texts) => run(texts.map((t) => QUERY_PREFIX + t)) };
}

export const toInt8 = (vector) => Int8Array.from(vector, (x) => Math.max(-127, Math.min(127, Math.round(x * 127))));

/** Cosine similarity of one query with every stored passage. */
export function similarities(vectors, query) {
  const out = new Float32Array(vectors.length / SIZE);
  for (let i = 0; i < out.length; i++) {
    let sum = 0;
    for (let d = 0; d < SIZE; d++) sum += vectors[i * SIZE + d] * query[d];
    out[i] = sum / 127;
  }
  return out;
}

export const CHECKER = "Xenova/ms-marco-MiniLM-L-6-v2";
export const CHECKED = 5; // passages re-read per question

/** A cross-encoder reads the question and a passage together and scores how well they fit. Slower than comparing
 *  vectors, so it only sees the best few passages. */
export async function loadChecker(transformers, onProgress) {
  const options = { dtype: DTYPE, progress_callback: onProgress };
  const [tokenizer, model] = await Promise.all([
    transformers.AutoTokenizer.from_pretrained(CHECKER, options),
    transformers.AutoModelForSequenceClassification.from_pretrained(CHECKER, options),
  ]);
  return async (query, passages) => {
    const input = tokenizer(passages.map(() => query), { text_pair: passages, padding: true, truncation: true, max_length: 512 });
    return Array.from((await model(input)).logits.data, Number);
  };
}
