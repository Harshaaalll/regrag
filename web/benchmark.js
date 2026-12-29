import { gateStats } from "./search.js";
import { $, askLink, choices, el, fail, load } from "./ui.js";

const METHODS = [["checked", "Smart search"], ["combined", "Without the double-check"], ["keyword", "Keyword only"]];
const BINS = 40;
const STEP = 12; // questions added per "show more"
const FILTERS = [["wrong", "Got wrong"], ["right", "Got right"], ["trick", "Trick questions"], ["all", "All"]];

let report, results, cutoff;
let method = "checked";
let filter = "wrong";
let shown = STEP;

const held = () => results.filter((r) => r.split === "test");
const scored = (rows) => rows.map((r) => ({ answerable: r.kind === "answerable", score: r[method][0] }));
const percent = (n, of) => `${Math.round((100 * n) / of)}%`;

function renderCompare() {
  const { keyword, combined, checked } = report.methods;
  const line = (label, value, of) => {
    const row = el("tr");
    const head = el("th", "", label);
    head.scope = "row";
    row.append(head);
    for (const m of [keyword, combined, checked]) {
      const cell = el("td");
      cell.append(el("strong", "", percent(value(m), of)), el("span", "small", `${value(m)} of ${of}`));
      row.append(cell);
    }
    return row;
  };
  const { answerable, unanswerable } = keyword.gate;
  $("compare").replaceChildren(
    line("Right passage shown, and not refused (higher is better)", (m) => m.right, answerable),
    line("Right passage in the top 5, before any refusal (higher is better)", (m) => m.found[5], answerable),
    line("Good questions wrongly refused (lower is better)", (m) => m.gate.answerable - m.gate.answered, answerable),
    line("Trick questions let through (lower is better)", (m) => m.gate.unanswerable - m.gate.refused, unanswerable),
  );
}

function renderBars() {
  const [low, high] = report.methods[method].scale;
  const rows = scored(held());
  for (const [id, answerable] of [["bars-in", true], ["bars-out", false]]) {
    const counts = new Array(BINS).fill(0);
    for (const r of rows) {
      if (r.answerable !== answerable) continue;
      counts[Math.max(0, Math.min(BINS - 1, Math.floor((BINS * (r.score - low)) / (high - low))))]++;
    }
    const most = Math.max(...counts);
    $(id).replaceChildren(
      ...counts.map((n, i) => {
        const bar = el("i", answerable ? "bar bar--in" : "bar bar--out");
        bar.style.height = `${(100 * n) / most}%`;
        bar.dataset.middle = low + ((i + 0.5) * (high - low)) / BINS;
        return bar;
      }),
    );
  }
  $("cutoff").min = low;
  $("cutoff").max = high;
}

/** Scores of the AI-written answers. The page works without them. */
function renderWritten({ corpusVersion, model, summary }) {
  if (corpusVersion !== report.corpusVersion) return;
  const { trick, answerable } = summary;
  const { right = 0, partly = 0, wrong = 0 } = answerable.judged;
  $("written-trick").textContent = `${trick.answered || 0} of ${trick.total}`;
  $("written-right").textContent = `${right} of ${right + partly + wrong}`;
  $("written-note").textContent =
    `Search with the double-check stopped all but ${trick.reached} trick questions, and the AI was asked every one of those. ` +
    `It was also asked a random ${answerable.asked} of the ${answerable.passed} good questions that got through, and ${(answerable.withheld || 0) + (answerable.no_answer || 0)} answers were hidden or not found. ` +
    `A separate AI judged the rest against the passages: ${partly} partly right, ${wrong} wrong. Small sample, because the free key has a daily limit. Model: ${model}.`;
  $("written").hidden = false;
}

function renderGate() {
  const [low, high] = report.methods[method].scale;
  const s = gateStats(scored(held()), cutoff);
  const refused = s.answerable - s.answered;
  const through = s.unanswerable - s.refused;
  $("wrong-refusals").textContent = `${refused} of ${s.answerable}`;
  $("let-through").textContent = `${through} of ${s.unanswerable}`;
  $("cutoff").value = cutoff;
  $("cutoff").setAttribute("aria-valuetext", `${refused} good questions refused, ${through} trick questions let through`);
  $("cut").style.transform = `translateX(${(100 * (cutoff - low)) / (high - low)}%)`;
  document.querySelectorAll(".bar").forEach((b) => b.classList.toggle("is-refused", Number(b.dataset.middle) < cutoff));
  $("reset").disabled = cutoff === report.methods[method].cutoff;
}

function outcome(r) {
  const [score, rank] = r[method];
  const answered = score >= report.methods[method].cutoff;
  if (r.kind !== "answerable") return answered ? { right: false, text: "Should have refused" } : { right: true, text: "Refused correctly" };
  if (!answered) return { right: false, text: "Wrongly refused" };
  return rank && rank <= 5 ? { right: true, text: "Right passage found" } : { right: false, text: "Right passage missed" };
}

function renderQuestions() {
  const text = $("filter-text").value.trim().toLowerCase();
  const pass = {
    wrong: (r) => !outcome(r).right,
    right: (r) => outcome(r).right,
    trick: (r) => r.kind !== "answerable",
    all: () => true,
  }[filter];
  const rows = held().filter((r) => pass(r) && r.q.toLowerCase().includes(text));
  $("questions").replaceChildren(
    ...rows.slice(0, shown).map((r) => {
      const { right, text: label } = outcome(r);
      const link = el("a", "question");
      link.href = askLink(r.q);
      link.append(el("span", "question-text", r.q), el("span", `tag tag--${right ? "right" : "wrong"}`, label));
      const item = el("li");
      item.append(link);
      return item;
    }),
  );
  const name = METHODS.find(([m]) => m === method)[1].toLowerCase();
  $("shown").textContent = rows.length
    ? `Showing ${Math.min(shown, rows.length)} of ${rows.length}, scored with ${name}. Tap one to try it${method === "checked" ? ", with Smart search switched on to get the same result" : ""}.`
    : "No question matches. Clear the box or pick another filter.";
  $("more").hidden = rows.length <= shown;
  choices($("filters"), FILTERS, filter, (value) => {
    filter = value;
    shown = STEP;
    renderQuestions();
  });
}

function setMethod(value) {
  method = value;
  cutoff = report.methods[method].cutoff;
  shown = STEP;
  choices($("methods"), METHODS, method, setMethod);
  renderBars();
  renderGate();
  renderQuestions();
}

try {
  let written;
  // Loaded together, so nothing is pushed down later.
  [report, results, written] = await Promise.all([load("data/report.json"), load("data/results.json"), load("data/answers.json").catch(console.error)]);
  $("title").textContent = `Tested on ${report.counts.questions.toLocaleString("en-IN")} questions`;
  renderCompare();
  setMethod(method);
  if (written) renderWritten(written);
  $("cutoff").oninput = (e) => {
    cutoff = Number(e.target.value);
    renderGate();
  };
  $("reset").onclick = () => {
    cutoff = report.methods[method].cutoff;
    renderGate();
    $("cutoff").focus();
  };
  $("find").onsubmit = (e) => e.preventDefault();
  $("filter-text").oninput = () => {
    shown = STEP;
    renderQuestions();
  };
  $("more").onclick = () => {
    const first = shown;
    shown += STEP;
    renderQuestions();
    $("questions").children[first].firstChild.focus();
  };
  document.querySelectorAll("[data-ready]").forEach((s) => (s.hidden = false));
} catch (error) {
  fail(error);
}
