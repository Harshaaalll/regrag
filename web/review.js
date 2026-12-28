import { buildIndex, keyWords } from "./search.js";
import { $, dated, fail, highlighted, load } from "./ui.js";

// The page never says which questions are tricks, so the verdicts are blind.
const KEY = "citeclause-human-check-2";
let verdicts = "";
let sample, corpus, docs, index;

const keep = () => localStorage.setItem(KEY, JSON.stringify({ sample: sample.name, verdicts }));

function render({ focus = true } = {}) {
  const at = verdicts.length;
  const done = at === sample.rows.length;
  $("card").hidden = done;
  $("done").hidden = !done;
  if (done) {
    $("sent").value = `Human check ${sample.name}: ${verdicts}`;
    if (focus) $("copy").focus();
    return;
  }
  const { q, passage } = sample.rows[at];
  const chunk = corpus.chunks[passage];
  const doc = docs.get(chunk.doc);
  $("progress").textContent = `${at + 1} of ${sample.rows.length}. Your progress is saved on this phone.`;
  $("question").textContent = q;
  $("where").textContent = `${doc.title}, page ${chunk.page}, ${dated(doc)}`;
  highlighted($("passage"), chunk.text, keyWords(index, q));
  $("back").hidden = at === 0;
  if (focus) {
    $("question").focus({ preventScroll: true });
    $("card").scrollIntoView();
  }
}

const back = () => {
  verdicts = verdicts.slice(0, -1);
  keep();
  render();
};

try {
  [sample, corpus] = await Promise.all([load("data/review.json"), load("data/corpus.json")]);
  if (sample.corpusVersion !== corpus.version) throw new Error("The sample was made from a different copy of the documents");
  docs = new Map(corpus.docs.map((d) => [d.id, d]));
  index = buildIndex(corpus.chunks);
  const old = JSON.parse(localStorage.getItem(KEY) || "null");
  if (old?.sample === sample.name) verdicts = old.verdicts;
  let last = 0;
  document.querySelectorAll("[data-verdict]").forEach((b) => {
    b.onclick = () => {
      if (Date.now() - last < 400) return; // a double tap must not judge the next question unseen
      last = Date.now();
      verdicts += b.dataset.verdict;
      keep();
      render();
    };
  });
  $("back").onclick = back;
  $("reopen").onclick = back;
  $("copy").onclick = async () => {
    try {
      await navigator.clipboard.writeText($("sent").value);
      $("copy").textContent = "Copied";
    } catch {
      $("sent").select(); // copying is blocked: leave the text selected
    }
  };
  render({ focus: false });
} catch (error) {
  fail(error);
}
