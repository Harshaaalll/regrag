# CiteClause

**Ask an Indian banking rule. Get the exact page, or an honest "not found".**

### [Try it live: citeclause.vercel.app](https://citeclause.vercel.app)

[![tests](https://github.com/Harshaaalll/regrag/actions/workflows/test.yml/badge.svg)](https://github.com/Harshaaalll/regrag/actions/workflows/test.yml)

<img src="docs/images/demo.gif" width="800" alt="Demo: a credit card question gets a short answer with its quote and page, an ATM limit question is refused, then the benchmark shows 1 of 189 trick questions answered">

Most "chat with a PDF" tools answer even when the document does not. In banking rules, a confident wrong answer is costly. CiteClause searches 14 Reserve Bank of India regulations (1,466 pages), shows the page behind every result, and refuses when the match is weak. An AI can then write a short answer, which is shown only if its quotes are really in the rules.

- **Written answers that must prove themselves.** Gemini has to quote the rule. Code checks each quote word for word, and one bad quote hides the whole answer.
- **Search runs in the browser,** with two small AI models and no search server.
- **Measured on 1,212 questions,** including 282 trick questions the rules do not answer.
- **The benchmark runs the same code as the app,** so the scores describe what you use.

## Results

On the 809 questions held back from tuning ([full report](reports/2026-12-28-web-search.json)):

| Check | Keyword | + Meaning | + Double-check |
|---|---|---|---|
| Right passage shown, and not refused (higher is better) | 307 of 620 | 404 of 620 | **442 of 620** |
| Right passage in the top 5, before any refusal (higher is better) | 482 of 620 | 511 of 620 | 511 of 620 |
| Good questions wrongly refused (lower is better) | 269 of 620 | 148 of 620 | **109 of 620** |
| Trick questions let through (lower is better) | 44 of 189 | 42 of 189 | **38 of 189** |

Trick questions are still the weak spot: about 1 in 5 gets through. Most of those ask for a detail that is missing from a topic the rules do cover.

**Written answers** ([full report](reports/2026-12-28-written-answers.json)), after search with the double-check:

| Check | Result |
|---|---|
| Trick questions that still got a written answer (lower is better) | **1 of 189** (search let 38 through, the AI turned away 37) |
| Written answers judged right | **53 of 58** (3 partly right, 2 wrong) |
| Answers hidden because the proof failed the check | 4 of 62 |

The last two rows are a random sample of 62 of the 511 good questions that search let through, kept small by the free AI limit. An AI judge read them, not a person.

How far to trust it: AI agents wrote the questions from the passages, and no human has verified them. Code confirmed each answer's quote is in its passage. A second AI check removed 31 doubtful trick questions. Settings were chosen on the other third of the questions. More in the [data card](evals/data/DATA_CARD.md).

## How it works

```mermaid
flowchart LR
  P[14 RBI PDFs] --> C[2,630 passages<br/>split by clause, page kept]
  Q[Question] --> K[Keyword search<br/>BM25]
  Q --> M[Meaning search<br/>bge-small, in browser]
  C --> K
  C --> M
  K --> J[Join the two lists]
  M --> J
  J --> R[Double-check the best 5<br/>MiniLM, in browser]
  R --> G{Strong enough<br/>match?}
  G -->|yes| A[Passages with page links]
  A -->|if asked| W[Gemini writes<br/>and quotes]
  W --> V{Quotes really<br/>in the rules?}
  V -->|yes| S[Short cited answer]
  V -->|no| H[Answer hidden]
  G -->|no| N[Not found]
```

**Built with:** RAG, hybrid search (BM25 + embeddings), cross-encoder re-ranking, structured LLM output, grounding checks, an evaluation set, JavaScript, Python, Vercel functions, GitHub Actions.

## What is here

| Part | Where | State |
|---|---|---|
| Browser app and search | [`web/`](web) | live and scored |
| Written answers | [`web/answer.mjs`](web/answer.mjs), [`web/api/`](web/api) | live, scored on a sample |
| Question set and data card | [`evals/data/`](evals/data) | 1,212 questions, AI-checked |
| Python pipelines: classic, hybrid, agentic, and a gate that checks each claim | [`src/regrag/`](src/regrag) | written and unit-tested, no end-to-end scores yet ([notes](docs/PIPELINE_NOTES.md)) |
| Decisions and why | [`docs/DECISIONS.md`](docs/DECISIONS.md) | kept up to date |

The project was called RegRAG at first, so the repository and Python package still use that name.

## Run it yourself

RBI blocks scripted downloads, so save the PDFs by hand into `data/raw/` ([list](data/SAMPLE_URLS.md)).

```
pip install -e .
python scripts/build_web_data.py    # PDFs to passages
cd web && npm install
npm run embed                       # passages to vectors, a few minutes on a CPU
npm run check                       # double-checks every question, about 15 minutes on a CPU
npm run eval                        # scores the questions, writes reports/
npm run answers                     # optional: written answers, needs GEMINI_API_KEY
npm test
npm run smoke                       # checks the live site
npm start                           # http://127.0.0.1:4173
```

## Disclaimer

This is a research and portfolio project. It is not legal, compliance or financial advice. Always check the current text on [rbi.org.in](https://www.rbi.org.in).

## Author

Harshal Bhambhani, [portfolio](https://harshaaalll.github.io/) · [GitHub](https://github.com/Harshaaalll)
