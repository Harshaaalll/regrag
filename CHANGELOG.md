# Changelog

Newest first. One short entry per piece of work, in plain words.

## 2026-12-28: first web app

- New page in `web/`: ask a banking-rule question, get the RBI page or a refusal. Runs fully in the browser.
- The benchmark uses the same search code as the page and saves its numbers in `reports/`.
- Finding: keyword search never let a trick question through (0 of 5) but wrongly refused 7 of 24 good ones. Meaning-based search is the next thing to test against that.
- Added agent roles in `.claude/agents/` (CEO, product manager, architect, designer, developer, QA). CEO, product manager and architect debated the plan; they cut three tabs to one page and had it labelled a keyword baseline.
