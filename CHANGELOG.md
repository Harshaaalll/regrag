# Changelog

Newest first. One short entry per piece of work, in plain words.

## 2026-12-28: four pages, search by meaning, 1,212 test questions

- The app now has four pages: Ask, Benchmark, Regulations, How it works.
- New switch: "Also search by meaning". A small AI model runs in the visitor's browser (about 40 MB, downloaded once).
- New question set `evals/data/questions-v1.jsonl`: 930 questions with an answer and 282 trick ones, over all 14 documents. AI agents wrote them; code checked every quote; a second AI check removed 31 doubtful trick questions.
- Result on the 809 held-back questions: wrong refusals fell from 269 to 148 of 620. Trick questions let through stayed about the same (44 to 43 of 189). Right passage shown and not refused rose from 307 to 404 of 620.
- The catch: on topics the rules never mention, meaning search is fooled more often (11 of 92, against 5).
- Lesson: the old 57-question test was too kind. It said 0 trick questions got through; the bigger test says about 1 in 4 do.

## 2026-12-28: first web app

- New page in `web/`: ask a banking-rule question, get the RBI page or a refusal. Runs fully in the browser.
- The benchmark uses the same search code as the page and saves its numbers in `reports/`.
- Finding: keyword search never let a trick question through (0 of 5) but wrongly refused 7 of 24 good ones. Meaning-based search is the next thing to test against that.
- Added agent roles in `.claude/agents/` (CEO, product manager, architect, designer, developer, QA). CEO, product manager and architect debated the plan; they cut three tabs to one page and had it labelled a keyword baseline.
