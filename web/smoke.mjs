// Checks that a running site works, from the outside. Run: node web/smoke.mjs [address] [--ai]
// --ai also asks for one written answer, which uses a little of the free Gemini allowance.
import { buildIndex, findByKeyword } from "./search.js";

const args = process.argv.slice(2);
const site = (args.find((a) => a.startsWith("http")) || "https://citeclause.vercel.app").replace(/\/$/, "");
const local = !site.startsWith("https");
const problems = [];
let corpus, report;

const get = (path, options = {}) => fetch(`${site}/${path}`, { ...options, signal: AbortSignal.timeout(30000) });
async function check(name, run) {
  for (let attempt = 1; ; attempt++) {
    try {
      const note = await run();
      return console.log(`ok    ${name}${note ? `: ${note}` : ""}`);
    } catch (error) {
      // One retry, so a short network slip does not raise an alarm.
      if (attempt === 2) {
        problems.push(name);
        return console.log(`FAIL  ${name}: ${error.message}`);
      }
      await new Promise((done) => setTimeout(done, 3000));
    }
  }
}
const expect = (ok, message) => {
  if (!ok) throw new Error(message);
};
const json = async (path) => {
  const response = await get(path);
  expect(response.ok, `${path} returned ${response.status}`);
  return response.json();
};
const ask = (body) => get("api/answer", { method: "POST", headers: { origin: site, "content-type": "application/json" }, body: JSON.stringify(body) });

for (const page of ["", "benchmark", "regulations", "how", "review"]) {
  await check(`page /${page}`, async () => {
    const response = await get(page && local ? `${page}.html` : page);
    expect(response.ok, `returned ${response.status}`);
    expect((await response.text()).includes("CiteClause"), "is not the CiteClause page");
  });
}
for (const file of ["robots.txt", "sitemap.xml", "llms.txt"]) {
  await check(file, async () => {
    const { status } = await get(file);
    expect(status === 200, `returned ${status}`);
  });
}
await check("rules, scores and vectors belong together", async () => {
  const [c, r, v, a] = await Promise.all(["corpus", "report", "vectors", "answers"].map((f) => json(`data/${f}.json`)));
  expect(r.corpusVersion === c.version && v.corpusVersion === c.version && a.corpusVersion === c.version, "different versions");
  [corpus, report] = [c, r];
});
await check("search finds a known rule and refuses an off-topic question", async () => {
  expect(corpus, "no rules loaded");
  const index = buildIndex(corpus.chunks);
  const { cutoff } = report.methods.keyword;
  const good = findByKeyword(index, "Can a bank charge overlimit fees on my credit card without my consent?", 5);
  expect(good.score >= cutoff && good.hits[0].chunk.doc === "155MD", "known rule not found");
  expect(findByKeyword(index, "Who won the cricket world cup?", 5).score < cutoff, "off-topic question not refused");
});
await check("answer server refuses a bad request", async () => {
  const { status } = await ask({ question: "x", passages: [] });
  expect(status === 400, `returned ${status}`);
});
if (args.includes("--ai")) {
  await check("written answer", async () => {
    const question = "What must the green deposit policy of a bank cover?";
    const passages = findByKeyword(buildIndex(corpus.chunks), question, 5).hits.map((h) => h.id);
    const response = await ask({ question, passages, version: corpus.version });
    const body = await response.json();
    // A used-up free allowance is expected now and then, so it is a note and not an alarm.
    if (body.error === "quota") return "free allowance used up";
    expect(response.ok, `returned ${response.status} ${body.error}`);
    return body.status;
  });
}
if (problems.length) {
  console.log(`\n${problems.length} problem(s) on ${site}`);
  process.exitCode = 1;
}
