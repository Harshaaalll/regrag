# Changelog

Newest first. One short entry per piece of work, in plain words.

## 2026-12-29: ready for real visitors

- Questions now sit after `#` in the web address, which browsers never send. Before, the host could see a question when its link was opened or refreshed. Old links still work.
- New daily check of the live site (`npm run smoke`, `.github/workflows/site-check.yml`). GitHub emails if a page, the search or the written answers break.
- 7 automatic tests for the answer server, with a fake Gemini: bad requests, limits, no quota, and Gemini being down.
- When Gemini fails twice in a row, it is left alone for a minute, so visitors do not wait for nothing.
- Pages no longer jump while loading. On a 360 px phone the Benchmark page went from 0.64 to 0.01 and Regulations from 0.20 to 0.00 (0.1 or less is good).
- Added robots.txt, a sitemap, `llms.txt` and page details for search engines.
- GitHub now warns about risky dependencies, and nothing merges into `main` with failing tests.

## 2026-12-28: demo for recruiters

- The README now opens with a 19-second demo recorded on the live site: an answer with proof, a refusal, then the scores.

## 2026-12-28: written answers that must prove themselves

- New button on the Ask page: "Write a short answer". Google's Gemini reads the five passages and must quote them. Code checks each quote, and hides the answer if any quote or number is not in the rules.
- Trick questions were the weak spot. Search let 38 of 189 through; the AI turned away 37 of them, so 1 still gets a written answer.
- On a random 62 good questions: 58 answered, 4 hidden by the check. An AI judge found 53 right, 3 partly right, 2 wrong.
- The first sample was not truly random (a QA agent caught it), so it was drawn and scored again. The numbers above are from the second one.
- Saved answers are shown for free. The free Gemini key has a daily limit; when it runs out, search still works.
- Rules that only start on 1 April 2027 now say "not in force until". Two of the 14 documents were missing this.
- New page `/review`: 100 questions for a person to check blind on a phone. Not done yet, so nothing is human-verified.
- Links shared on LinkedIn or WhatsApp now show a preview image.

## 2026-12-28: new name, and a double-check before answering

- The app is now called CiteClause, at citeclause.vercel.app. The old link still works. Another project already used the name RegRAG.
- Smart search now re-reads the best 5 passages with a second small AI model before it decides to answer or refuse.
- Result on the 809 held-back questions: right passage shown rose from 404 to 442 of 620, wrong refusals fell from 148 to 109 of 620. Trick questions let through fell only a little, from 42 to 38 of 189. The tuning questions had suggested a bigger drop.
- The benchmark now sends questions to the model one at a time, like the app. Sending them in groups gave slightly different numbers.
- README rewritten: live link, screenshots and measured results first. Old notes moved to `docs/PIPELINE_NOTES.md`.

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
