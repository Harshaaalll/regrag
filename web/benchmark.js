import { gateStats } from "./search.js";
import { $, askLink, choices, el, fail, load } from "./ui.js";

const METHODS = [["combined", "Keyword and meaning"], ["keyword", "Keyword only"]];
const BINS = 40;
const STEP = 12; // questions added per "show more"
const FILTERS = [["wrong", "Got wrong"], ["right", "Got right"], ["trick", "Trick questions"], ["all", "All"]];

let report, results, cutoff;
let method = "combined";
let filter = "wrong";
let shown = STEP;

const held = () => results.filter((r) => r.split === "test");
const scored = (rows) => rows.map((r) => ({ answerable: r.kind === "answerable", score: r[method][0] }));
const percent = (n, of) => `${Math.round((100 * n) / of)}%`;

function renderCompare() {
  const { keyword, combined } = report.methods;
  const line = (label, value, of) => {
    const row = el("tr");
    const head = el("th", "", label);
    head.scope = "row";
    row.append(head);
    for (const m of [keyword, combined]) {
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
    ? `Showing ${Math.min(shown, rows.length)} of ${rows.length}, scored with ${name}. Tap one to try it${method === "combined" ? ", with search by meaning switched on to get the same result" : ""}.`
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
  [report, results] = await Promise.all([load("data/report.json"), load("data/results.json")]);
  const fooled = (m) => `${report.methods[m].letThrough.missing_term.answered} of ${report.methods[m].letThrough.missing_term.of}`;
  $("catch").textContent = `The catch: on trick topics the rules never mention, meaning search is fooled more often, ${fooled("combined")} against ${fooled("keyword")}.`;
  $("title").textContent = `Tested on ${report.counts.questions.toLocaleString("en-IN")} questions`;
  renderCompare();
  setMethod(method);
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
