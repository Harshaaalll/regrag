import { buildIndex, gateStats, search, strength, tokenize, wordWeight } from "./search.js";

const $ = (id) => document.getElementById(id);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const EXAMPLES = {
  in: ["Is an Aadhaar number mandatory for KYC?", "What is a green deposit?"],
  out: ["What is the daily ATM cash withdrawal limit for a debit card?", "Who won the cricket world cup?"],
};
const SHOWN = 3; // passages per result
const FIRST = 8; // benchmark questions before "show all"
const FILTERS = {
  "Got wrong": (r) => !outcome(r).right,
  "Got right": (r) => outcome(r).right,
  All: () => true,
};

let index, docs, report, cutoff, asked;
let filter = "Got wrong";
let expanded = false;

function pagesText(chunk) {
  return chunk.pageEnd > chunk.page ? `Pages ${chunk.page} to ${chunk.pageEnd}` : `Page ${chunk.page}`;
}

/** Query words worth highlighting: skip words found in so many passages that they carry little meaning. */
function keyWords(query) {
  return new Set(tokenize(query).filter((w) => wordWeight(index, w) > 1.5));
}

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
  box.append(el("h3", "", doc.title));
  const dated = doc.updated ? `updated ${doc.updated}` : "no update date in its title";
  box.append(el("p", "where", `${pagesText(chunk)}, ${dated}`));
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

function renderResult() {
  const { query, hits, score } = asked;
  const words = keyWords(query);
  const cards = hits.map((h) => passage(h, words));
  const unknown = [...new Set(tokenize(query))].filter((w) => !index.postings.has(w));
  if (!hits.length) {
    $("verdict").textContent = "Not found";
    $("reason").textContent = !/\p{L}/u.test(query) || /[a-z]/i.test(query) ? "None of these words appear in the 14 regulations." : "The regulations are in English, so please ask in English for now.";
    $("passages").replaceChildren();
  } else if (score < cutoff) {
    $("verdict").textContent = "Not found";
    $("reason").textContent = unknown.length
      ? `The best match is too weak to trust. Never mentioned in the rules: ${unknown.slice(0, 4).join(", ")}.`
      : "The best match is too weak to trust, so it refuses instead of guessing.";
    const closest = el("details");
    closest.append(el("summary", "", "See the closest passages anyway"), ...cards);
    $("passages").replaceChildren(closest);
  } else {
    $("verdict").textContent = "Found in the rules";
    $("reason").textContent = "These passages match best. Read them before relying on them.";
    $("passages").replaceChildren(...cards);
  }
}

function ask(query, { push = true } = {}) {
  query = query.trim();
  if (!query) return $("q").focus();
  const hits = search(index, query, SHOWN);
  asked = { query, hits, score: strength(query, hits[0]?.score ?? 0) };
  $("q").value = query;
  document.querySelectorAll("[data-q]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.q === query)));
  if (push) history.pushState(null, "", `?q=${encodeURIComponent(query)}`);
  renderResult();
  renderGate();
}

function outcome(row) {
  const answered = row.score >= report.cutoff;
  if (!row.answerable) return answered ? { right: false, text: "Should have refused" } : { right: true, text: "Refused correctly" };
  if (!answered) return { right: false, text: "Wrongly refused" };
  if (row.rankStrict && row.rankStrict <= 5) return { right: true, text: "Right page in top 5" };
  return { right: false, text: "Right page missed" };
}

const scaleMax = () => Number($("cutoff").max);
const place = (node, value) => {
  node.style.transform = `translateX(${(100 * Math.min(value, scaleMax())) / scaleMax()}%)`;
};

function renderGate() {
  const held = report.rows.filter((r) => r.split === "test");
  const s = gateStats(held, cutoff);
  $("wrong-refusals").textContent = `${s.answerable - s.answered} of ${s.answerable}`;
  $("let-through").textContent = `${s.unanswerable - s.refused} of ${s.unanswerable}`;
  document.querySelectorAll(".mark").forEach((m) => m.classList.toggle("is-refused", Number(m.dataset.score) < cutoff));
  $("cutoff").value = cutoff;
  $("cutoff").setAttribute("aria-valuetext", `${cutoff.toFixed(2)}, ${s.answerable - s.answered} good questions refused, ${s.unanswerable - s.refused} trick questions let through`);
  $("reset").disabled = cutoff === report.cutoff;
  place($("cut"), cutoff);
  place($("you"), asked.score);
  const at = asked.score / scaleMax();
  $("you").classList.toggle("at-start", at < 0.15);
  $("you").classList.toggle("at-end", at > 0.85);
}

function renderQuestions() {
  const rows = report.rows.filter(FILTERS[filter]);
  $("questions").replaceChildren(
    ...rows.slice(0, expanded ? rows.length : FIRST).map((r) => {
      const { right, text } = outcome(r);
      const button = el("button", "question");
      button.type = "button";
      button.append(el("span", "question-text", r.q), el("span", `tag tag--${right ? "right" : "wrong"}`, text));
      button.onclick = () => {
        ask(r.q);
        $("title").scrollIntoView();
        $("q").focus({ preventScroll: true });
      };
      const item = el("li");
      item.append(button);
      return item;
    }),
  );
  $("more").hidden = expanded || rows.length <= FIRST;
  $("more").textContent = `Show all ${rows.length}`;
  $("filters").replaceChildren(
    ...Object.entries(FILTERS).map(([name, test]) => {
      const button = el("button", "chip", `${name} (${report.rows.filter(test).length})`);
      button.type = "button";
      button.setAttribute("aria-pressed", String(name === filter));
      button.onclick = () => {
        filter = name;
        expanded = false;
        renderQuestions();
        $("filters").querySelector('[aria-pressed="true"]').focus();
      };
      return button;
    }),
  );
}

function setUpBenchmark() {
  const held = report.rows.filter((r) => r.split === "test");
  $("cutoff").max = Math.ceil(Math.max(...held.map((r) => r.score)) + 0.5);
  for (const row of held) {
    // The wrapper spans the row, so a percentage translate moves the mark without animating `left`.
    const mark = el("i", `mark mark--${row.answerable ? "in" : "out"}`);
    mark.dataset.score = row.score;
    const track = el("div", "track");
    track.append(mark);
    place(track, row.score);
    $(row.answerable ? "row-in" : "row-out").append(track);
  }
  const { answerable, unanswerable } = report.refusal.test;
  $("gate-note").textContent =
    `These ${answerable + unanswerable} questions were held back when the cut-off was chosen. With only ${unanswerable} trick questions, treat this as an early signal. They cover 5 of the 14 regulations. An AI wrote and checked them; no human has verified them yet.`;
  const r = report.retrieval;
  $("retrieval").textContent =
    `Before any refusal, search put the right page in its top 5 for ${r.hitsStrict[5]} of ${r.questions} answerable questions. Tap one to run it.`;
  $("cutoff").oninput = (e) => {
    cutoff = Number(e.target.value);
    renderGate();
    renderResult();
  };
  $("reset").onclick = () => {
    cutoff = report.cutoff;
    renderGate();
    renderResult();
    $("cutoff").focus();
  };
  $("more").onclick = () => {
    expanded = true;
    renderQuestions();
    $("questions").children[FIRST].firstChild.focus();
  };
  renderQuestions();
}

function renderDocs() {
  $("doc-list").replaceChildren(
    ...[...docs.values()].map((d) => {
      const item = el("li", "doc");
      const link = el("a", "", d.title);
      link.href = d.url;
      item.append(link, el("span", "small", `${d.pages} pages, ${d.updated ? `updated ${d.updated}` : "no update date in its title"}`));
      return item;
    }),
  );
}

async function load(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path} returned ${response.status}`);
  return response.json();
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

try {
  const [corpus, saved] = await Promise.all([load("data/corpus.json"), load("data/report.json")]);
  if (corpus.version !== saved.corpusVersion) throw new Error("The benchmark was run on a different copy of the documents");
  docs = new Map(corpus.docs.map((d) => [d.id, d]));
  index = buildIndex(corpus.chunks);
  report = saved;
  cutoff = report.cutoff;
  setUpBenchmark();
  renderDocs();
  ask(fromUrl(), { push: false });
  window.onpopstate = () => ask(fromUrl(), { push: false });
  for (const id of ["result", "benchmark", "tested", "docs"]) $(id).hidden = false;
} catch (error) {
  console.error(error);
  $("failed").textContent = "The regulations did not load. Refresh the page, or run the build steps in the README if this is your own copy.";
  $("failed").hidden = false;
} finally {
  $("loading").hidden = true;
}
