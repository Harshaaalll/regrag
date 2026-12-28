import { SIZE, loadChecker, loadModel } from "./model.mjs";
import { buildIndex, findByKeyword, findCombined, recheck, tokenize, wordWeight } from "./search.js";
import { $, dated, el, fail, load } from "./ui.js";

const EXAMPLES = {
  in: ["Is an Aadhaar number mandatory for KYC?", "What is a green deposit?"],
  out: ["What is the daily ATM cash withdrawal limit for a debit card?", "Who won the cricket world cup?"],
};
const SHOWN = 5; // passages per result, the same depth the benchmark scores
const TRANSFORMERS = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2";
const REMEMBER = "regrag-meaning";

let index, docs, report, vectors, model, check;
let smart = false; // true once both models are ready and switched on
let turn = 0; // the newest question; an older one that finishes late is ignored

const pagesText = (c) => (c.pageEnd > c.page ? `Pages ${c.page} to ${c.pageEnd}` : `Page ${c.page}`);

/** Query words worth highlighting: skip words found in so many passages that they carry little meaning. */
const keyWords = (query) => new Set(tokenize(query).filter((w) => wordWeight(index, w) > 1.5));

/** The 55-word stretch of a passage that holds the most weight of query words. */
function excerpt(text, words) {
  const all = text.split(" ");
  const size = 55;
  if (all.length <= size) return { text, cut: false };
  let best = { value: -1, start: 0 };
  for (let start = 0; start < all.length; start += 5) {
    const seen = new Set(tokenize(all.slice(start, start + size).join(" ")).filter((w) => words.has(w)));
    const value = [...seen].reduce((sum, w) => sum + wordWeight(index, w), 0);
    if (value > best.value) best = { value, start };
  }
  const end = best.start + size;
  const part = all.slice(best.start, end).join(" ");
  return { text: `${best.start ? "… " : ""}${part}${end < all.length ? " …" : ""}`, cut: true };
}

function highlighted(node, text, words) {
  node.replaceChildren(
    ...text.split(/([\p{L}\p{M}\p{N}_]+)/u).map((part) => (words.has(part.toLowerCase()) ? el("mark", "", part) : part)),
  );
}

function passage({ chunk }, words) {
  const doc = docs.get(chunk.doc);
  const box = el("article", "passage");
  box.append(el("h3", "", doc.title), el("p", "where", `${pagesText(chunk)}, ${dated(doc)}`));
  const text = el("p", "text");
  const short = excerpt(chunk.text, words);
  highlighted(text, short.text, words);
  const actions = el("div", "actions");
  const link = el("a", "", `Open page ${chunk.page} at RBI`);
  link.href = `${doc.url}#page=${chunk.page}`;
  link.target = "_blank";
  link.rel = "noopener";
  actions.append(link);
  if (short.cut) {
    const toggle = el("button", "link", "Show full passage");
    toggle.type = "button";
    toggle.setAttribute("aria-expanded", "false");
    toggle.onclick = () => {
      const open = toggle.getAttribute("aria-expanded") !== "true";
      toggle.setAttribute("aria-expanded", String(open));
      toggle.textContent = open ? "Show less" : "Show full passage";
      highlighted(text, open ? chunk.text : short.text, words);
    };
    actions.append(toggle);
  }
  box.append(text, actions);
  return box;
}

function refusalReason(query, hits) {
  if (!/[a-z]/i.test(query) && /\p{L}/u.test(query)) return "The regulations are in English, so please ask in English for now.";
  if (!hits.length) return "None of these words appear in the 14 regulations.";
  const unknown = [...new Set(tokenize(query))].filter((w) => !index.postings.has(w));
  if (unknown.length) return `The best match is too weak to trust. Never mentioned in the rules: ${unknown.slice(0, 4).join(", ")}.`;
  return "The best match is too weak to trust, so it refuses instead of guessing.";
}

function render(query, { hits, score }, method) {
  const { cutoff, scale } = report.methods[method];
  const words = keyWords(query);
  const cards = hits.map((h) => passage(h, words));
  const found = hits.length > 0 && score >= cutoff;
  $("verdict").textContent = found ? "Found in the rules" : "Not found";
  $("reason").textContent = found ? "These passages match best. Read them before relying on them." : refusalReason(query, hits);
  if (found || !cards.length) {
    $("passages").replaceChildren(...cards);
  } else {
    const closest = el("details");
    closest.append(el("summary", "", "See the closest passages anyway"), ...cards);
    $("passages").replaceChildren(closest);
  }
  const share = (value) => Math.max(0, Math.min(1, (value - scale[0]) / (scale[1] - scale[0])));
  $("cut").style.transform = `translateX(${100 * share(cutoff)}%)`;
  $("you").style.transform = `translateX(${100 * share(hits.length ? score : scale[0])}%)`;
  $("meter").setAttribute("aria-label", `Match strength is ${found ? "above" : "below"} the refusal cut-off`);
}

async function ask(query, { push = true } = {}) {
  query = query.trim();
  if (!query) return $("q").focus();
  const mine = ++turn;
  $("q").value = query;
  document.querySelectorAll("[data-q]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.q === query)));
  if (push) history.pushState(null, "", `?q=${encodeURIComponent(query)}`);
  if (!smart) return render(query, findByKeyword(index, query, SHOWN), "keyword");
  $("verdict").textContent = "Checking the passages";
  $("reason").textContent = "Reading the best matches again to see if they fit your question.";
  $("result").setAttribute("aria-busy", "true");
  await new Promise((done) => setTimeout(done, 30)); // let the message appear before the model keeps the page busy
  try {
    const [vector] = await model.queries([query]);
    const found = findCombined(index, vectors, query, vector, report.weight, SHOWN);
    const fits = await check(query, found.hits.map((h) => h.chunk.text));
    if (mine === turn) render(query, recheck(found, fits, report.checkWeight), "checked");
  } catch (error) {
    console.error(error);
    if (mine === turn) render(query, findByKeyword(index, query, SHOWN), "keyword");
  } finally {
    if (mine === turn) $("result").removeAttribute("aria-busy");
  }
}

const megabytes = (bytes) => `${Math.round(bytes / 1e6)} MB`;
const NOTE_OFF = "Two small AI models search by meaning, then double-check the match. One-time download of about 65 MB.";
const NOTE_ON = "On. Both models run on your device, so each answer takes a moment.";

async function loadModels() {
  const sizes = new Map();
  const [made, bytes, transformers] = await Promise.all([load("data/vectors.json"), load("data/vectors.bin", "arrayBuffer"), import(TRANSFORMERS)]);
  if (made.corpusVersion !== report.corpusVersion || made.size !== SIZE) throw new Error("The vectors were made from a different copy of the documents");
  const progress = (p) => {
    if (p.status !== "progress" || !p.total) return;
    sizes.set(`${p.name}/${p.file}`, [p.loaded, p.total]);
    const [loaded, total] = [...sizes.values()].reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0]);
    $("smart-note").textContent = `Downloading: ${megabytes(loaded)} of ${megabytes(total)}`;
  };
  // One after the other keeps memory low on phones.
  model = await loadModel(transformers, progress);
  check = await loadChecker(transformers, progress);
  vectors = new Int8Array(bytes);
}

async function setSmart(on) {
  localStorage.setItem(REMEMBER, on ? "on" : "off");
  if (on && !vectors) {
    $("smart").disabled = true;
    $("smart-note").textContent = "Downloading. Keyword search still works.";
    try {
      await loadModels();
    } catch (error) {
      console.error(error);
      localStorage.setItem(REMEMBER, "off");
      $("smart").checked = false;
      $("smart-note").textContent = "The models did not load, so this is keyword search only. Turn it on to try again.";
      return;
    } finally {
      $("smart").disabled = false;
    }
  }
  smart = on;
  $("smart-note").textContent = on ? NOTE_ON : NOTE_OFF;
  await ask($("q").value, { push: false });
}

for (const [group, questions] of Object.entries(EXAMPLES)) {
  for (const q of questions) {
    const chip = el("button", "chip", q);
    chip.type = "button";
    chip.dataset.q = q;
    chip.setAttribute("aria-pressed", "false");
    chip.onclick = () => index && ask(q);
    document.querySelector(`[data-chips="${group}"]`).append(chip);
  }
}
const fromUrl = () => new URLSearchParams(location.search).get("q") || EXAMPLES.in[0];
$("form").onsubmit = (e) => {
  e.preventDefault();
  if (index) ask($("q").value);
};
$("smart").disabled = true;
$("smart-note").textContent = NOTE_OFF;

try {
  const [corpus, saved] = await Promise.all([load("data/corpus.json"), load("data/report.json")]);
  if (corpus.version !== saved.corpusVersion) throw new Error("The benchmark was run on a different copy of the documents");
  docs = new Map(corpus.docs.map((d) => [d.id, d]));
  index = buildIndex(corpus.chunks);
  report = saved;
  await ask(fromUrl(), { push: false });
  $("result").hidden = false;
  window.onpopstate = () => ask(fromUrl(), { push: false });
  $("smart").onchange = (e) => setSmart(e.target.checked);
  $("smart").disabled = false;
  if (localStorage.getItem(REMEMBER) === "on") {
    $("smart").checked = true;
    setSmart(true);
  }
} catch (error) {
  fail(error);
} finally {
  $("loading").hidden = true;
}
