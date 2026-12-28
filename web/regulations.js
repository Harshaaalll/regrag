import { $, askLink, dated, el, fail, load } from "./ui.js";

try {
  const [report, results] = await Promise.all([load("data/report.json"), load("data/results.json")]);
  $("doc-list").replaceChildren(
    ...report.docs.map((doc) => {
      const about = results.filter((r) => r.doc === doc.id);
      const test = about.filter((r) => r.split === "test");
      const found = test.filter((r) => r.combined[1] && r.combined[1] <= 5).length;
      const sample = test.find((r) => r.combined[1] === 1 && r.combined[0] >= report.methods.combined.cutoff && r.keyword[0] >= report.methods.keyword.cutoff);
      const item = el("li", "doc");
      const title = el("h2", "", doc.title);
      const facts = el("p", "small", `${doc.pages} pages, ${doc.chunks} passages, ${dated(doc)}`);
      const score = el("p", "", `Found ${found} of ${test.length}`);
      const links = el("p", "doc-links");
      const open = el("a", "", "Open at RBI");
      open.href = doc.url;
      links.append(open);
      if (sample) {
        const link = el("a", "", `Try: ${sample.q}`);
        link.href = askLink(sample.q);
        links.append(link);
      }
      item.append(title, facts, score, links);
      return item;
    }),
  );
  document.querySelectorAll("[data-ready]").forEach((s) => (s.hidden = false));
} catch (error) {
  fail(error);
}
