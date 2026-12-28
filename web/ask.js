import { SIZE, loadChecker, loadModel } from "./model.mjs";
import { buildIndex, findByKeyword, findCombined, keyWords, recheck, tokenize, wordWeight } from "./search.js";
import { looksPersonal } from "./answer.mjs";
import { $, dated, el, fail, highlighted, load, startsLater } from "./ui.js";

const EXAMPLES = {
  in: ["Can a bank charge overlimit fees on my credit card without my consent?", "What is a green deposit?"],
  out: ["What is the daily ATM cash withdrawal limit for a debit card?", "Who won the cricket world cup?"],
};
const SHOWN = 5; // passages per result, the same depth the benchmark scores
const TRANSFORMERS = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2";
const REMEMBER = "regrag-meaning";

let index, docs, report, version, vectors, model, check;
let saved = {}; // answers written earlier, by question; showing one costs no free quota
let smart = false; // true once both models are ready and switched on
let turn = 0; // the newest question; an older one that finishes late is ignored

const pagesText = (c) => (c.pageEnd > c.page ? `Pages ${c.page} to ${c.pageEnd}` : `Page ${c.page}`);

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
  const words = keyWords(index, query);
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
  offerAnswer(query, hits, found);
  const share = (value) => Math.max(0, Math.min(1, (value - scale[0]) / (scale[1] - scale[0])));
  $("cut").style.transform = `translateX(${100 * share(cutoff)}%)`;
  $("you").style.transform = `translateX(${100 * share(hits.length ? score : scale[0])}%)`;
  $("meter").setAttribute("aria-label", `Match strength is ${found ? "above" : "below"} the refusal cut-off`);
}

const NOTE_WRITE = "Sends your question and these passages to Google's Gemini, which may keep them. Leave out personal details.";
const NOTE_WRITTEN = "Written by Gemini. Code found each quote word for word in the rules, but the wording can still be wrong, so read the passage.";
const NO_ANSWER = {
  no_answer: "The AI read these passages and found no exact answer in them.",
  withheld: "The AI wrote an answer, but its proof was not in the passages, so it is not shown.",
};
const PROBLEM = {
  quota: "The free AI allowance is used up for now. The passages below still work.",
  too_fast: "That is a lot of questions in a minute. Wait a moment, then try again.",
  region: "Written answers are not available in your country. The passages below still work.",
  personal: "Your question seems to hold a personal number or email. Take it out, then try again.",
  old_page: "This page is out of date. Refresh it, then try again.",
};

function showAnswer(answer) {
  const claims = (answer.claims || []).map(({ claim, quote, doc: id, page, pageEnd }) => {
    const doc = docs.get(id);
    const box = el("div", "claim");
    const source = el("a", "", `${doc.title}, ${pagesText({ page, pageEnd }).toLowerCase()}`);
    source.href = `${doc.url}#page=${page}`;
    source.target = "_blank";
    source.rel = "noopener";
    const proof = el("p", "small", `“${quote}” `);
    const later = startsLater(doc);
    proof.append(source, later ? `. Not in force until ${later}.` : "");
    box.append(el("p", "", claim), proof);
    return box;
  });
  $("written-body").replaceChildren(...(claims.length ? claims : [el("p", "", NO_ANSWER[answer.status])]));
  $("written-note").textContent = claims.length ? NOTE_WRITTEN : "";
  $("write").hidden = true;
}

/** Offers a written answer for a found result, or shows the saved one. */
function offerAnswer(query, hits, found) {
  $("written").hidden = !found;
  if (!found) return;
  $("written-body").replaceChildren();
  $("write").hidden = false;
  $("write").disabled = false;
  $("written-note").textContent = NOTE_WRITE;
  const ids = hits.map((h) => h.id);
  const old = Object.hasOwn(saved, query) && saved[query];
  // A saved "no answer" only holds for the passages the AI read. A saved answer carries its own sources.
  if (old && (old.status === "answered" || ids.every((id) => old.passages.includes(id)))) return showAnswer(old);
  const mine = turn;
  $("write").onclick = async () => {
    let problem = looksPersonal(query) ? "personal" : "";
    if (!problem) {
      $("write").disabled = true;
      $("written-body").replaceChildren(el("p", "", "Writing, then checking each quote."));
      try {
        const response = await fetch("api/answer", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ question: query, passages: ids, version }),
        });
        const answer = await response.json();
        if (response.ok) saved[query] = { ...answer, passages: ids };
        else problem = answer.error;
      } catch (error) {
        console.error(error);
        problem = "failed";
      }
    }
    if (mine !== turn) return;
    $("write").disabled = false;
    if (!problem) return showAnswer(saved[query]);
    $("written-body").replaceChildren(el("p", "", PROBLEM[problem] || "The AI did not reply. Try again, or read the passages below."));
  };
}

async function ask(query, { push = true } = {}) {
  query = query.trim();
  if (!query) return $("q").focus();
  const mine = ++turn;
  $("q").value = query;
  document.querySelectorAll("[data-q]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.q === query)));
  if (push) history.pushState(null, "", `?q=${encodeURIComponent(query)}`);
  if (!smart) return render(query, findByKeyword(index, query, SHOWN), "keyword");
  $("written").hidden = true;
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
  const [corpus, scores, written] = await Promise.all([
    load("data/corpus.json"),
    load("data/report.json"),
    load("data/answers.json").catch(() => ({ rows: {} })),
  ]);
  if (corpus.version !== scores.corpusVersion) throw new Error("The benchmark was run on a different copy of the documents");
  docs = new Map(corpus.docs.map((d) => [d.id, d]));
  index = buildIndex(corpus.chunks);
  report = scores;
  version = corpus.version;
  if (written.corpusVersion === version) saved = written.rows;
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
