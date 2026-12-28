# RegRAG architecture

Status: draft for approval (R0.3, 2026-11-16). Describes the v1 target in ROADMAP.md, adjusted by the decisions in `docs/DECISIONS.md` (ADR-001..008). Where today's code differs, the "Now" notes say so.

## 1. Context, goals, non-goals
**Context.** Indian banking rules live in long RBI Master Directions with chapters, numbered paragraphs, tables and frequent amendments. A wrong or unsupported answer is costly, so a useful system must cite pages and know when to refuse.

**Goals (v1).** A reproducible public benchmark: a versioned 150-question set (20% unanswerable) over a manifested corpus of public RBI documents; eight retrieval designs, each reproducible with one command; retrieval, answer, citation and abstention metrics; a risk-coverage curve; a leaderboard README; a hosted read-only demo; CI smoke on every PR.

**Non-goals.** Legal or compliance advice, covering all RBI publications, multi-tenant serving, fine-tuned models, anything that needs a GPU.

## 2. Pipeline
```mermaid
flowchart LR
  M[corpus/manifest.json] --> V[verify hand-saved PDFs<br/>SHA-256]
  V --> X[page-aware extraction<br/>flag low-text pages]
  X --> C[chunkers<br/>page / heading / parent-child]
  C --> I[indexers<br/>BM25 + dense]
  I --> R[retrieve top-20<br/>RRF fusion]
  R --> RR[reranker<br/>top-20 to top-5]
  RR --> G[generator<br/>cited answer]
  G --> E[evidence gate]
  E -->|supported| A[answer + page citations]
  E -->|not supported| D[declined + reason]
  Q[(questions-v1)] --> EV[eval runner]
  EV --> R
  EV --> REP[reports/]
```
The eval runner calls the same functions as the API, stage by stage, so only one heavy model is in memory at a time (8 GB laptop).

**"Fetch" means verify.** rbi.org.in blocks scripted downloads, and the project does not bypass that. PDFs are saved by hand into `corpus/raw/`; the fetch step checks each file against the manifest hash and reports missing or changed files.

## 3. Corpus design
**Manifest** (`corpus/manifest.json`, one entry per document):
`{doc_id, title, url, listing_page, version_date ("Updated as on"), retrieved, method: "browser save", pages, sha256, low_text_pages: []}`

**Chunk schema:** `{chunk_id, doc_id, direction (title), chapter, paragraph, page, page_end, text, parent_id?}`. Every chunk keeps the page it starts on and the page it ends on (today's chunks store only the start page, which made "loose" page recall guesswork).

**Chunkers:** `page` (one chunk per page, the baseline), `heading` (chapter and paragraph aware, today's chunker), `parent-child` (small child chunks for search, parent section returned to the generator).

**Scanned pages:** a page with fewer than N extracted characters (default 200) is flagged as low-text and listed in the index report. No OCR in v1.

**Reindex diff:** `regrag index` compares the manifest hash and per-document SHA-256 with the last index report and re-embeds only added or changed documents; removed documents are deleted from the index.

**Corpus for v1 (ADR-003):** the 14 commercial-bank Master Directions already saved, plus Digital Lending and the NBFC scale-based regulation / fair-practices directions (to be saved by hand).

## 4. Test-set design
**Question schema** (JSONL): `{id, text, type, doc_id, gold_pages[], gold_answer, gold_quote, source, notes}`
- `type` in {lookup, definition, multi-hop, unanswerable}
- `source` in {rbi_faq, quote_anchored, llm_judged}
- `gold_quote`: exact text from the gold page(s); empty for unanswerable

**How gold is established (ADR-002), with no human labelling and no single model deciding:**
1. **RBI FAQs (`rbi_faq`).** RBI's own published Q&A for a direction, saved by hand. The question and answer were written by the regulator. Gold pages are found by locating a quote from the FAQ answer in the corpus; FAQ items whose answer cannot be anchored to a corpus page are dropped. Unverified: which directions have FAQs; this is checked in R3.
2. **Quote-anchored (`quote_anchored`).** A candidate (LLM-drafted or one of the 57 existing questions) is kept only if its `gold_quote` is found by code, after whitespace and hyphen normalisation, on every listed gold page. The gold answer must be supported by that quote.
3. **Unanswerable.** Kept only if its key terms have zero hits across the whole corpus (keyword search over extracted text) and the item carries a written reason.
4. **Fallback (`llm_judged`).** Only for items where 1-3 cannot apply. Labelled as such in the data card and reported as a separate slice.

**Versioning and freeze.** `evals/data/questions-v1.jsonl` (150: 30 lookup, 40 definition, 50 multi-hop, 30 unanswerable) and `evals/data/heldout-v1.jsonl` (30). Once published they are never edited; any change creates `v2`. The held-out file is used only to pick thresholds.

**Data card** (`evals/data/DATA_CARD.md`, CC BY 4.0): sources, counts per type and source, how gold was checked, known limits.

## 5. Experiment configs
One YAML per design row in `evals/configs/`. Fixed in every row: corpus manifest hash, question-set version, top-k 20, generator prompt, seed, temperature 0. Varies per row:

| Row | Chunker | Retrieval | Embeddings | Rerank | Rewrite |
|---|---|---|---|---|---|
| bm25 | heading | BM25 | - | no | no |
| dense-bge-small | heading | dense | bge-small-en-v1.5 | no | no |
| dense-e5-small | heading | dense | e5-small-v2 | no | no |
| dense-bge-m3 | heading | dense | bge-m3 | no | no |
| hybrid-rrf | heading | BM25 + dense, RRF | bge-small | no | no |
| hybrid-rrf+rerank | heading | BM25 + dense, RRF | bge-small | bge-reranker-base | no |
| parent-child+rerank | parent-child | BM25 + dense, RRF | bge-small | bge-reranker-base | no |
| query-rewrite+hybrid+rerank | heading | BM25 + dense, RRF | bge-small | bge-reranker-base | yes |

The `bge-m3` row is the comparison asked for in ADR-004 (it can also be rerun with `bge-reranker-v2-m3`).

**Caching:** `.cache/` (gitignored), keyed by (model, prompt hash, text hash) for embeddings, reranker scores and LLM outputs. A rerun with the same config makes no new model calls.

## 6. Metric definitions
For an answerable question q with gold pages G(q) and ranked retrieved chunks c1..ck, a chunk is relevant if its page span [page, page_end] intersects G(q).
- **recall@k** = share of answerable questions with at least one relevant chunk in the top k.
- **MRR** = mean over questions of 1/rank of the first relevant chunk (0 if none in top 20).
- **nDCG@5** = DCG@5 / IDCG@5 with binary relevance, DCG = sum over i of rel_i / log2(i+1).
- **Correctness** = share of answered questions graded correct against the gold answer (judge; partial counts 0.5, reported separately too).
- **Faithfulness** = share of answer claims supported by the cited text (judge).
- **Citation precision** = cited pages that are relevant / all cited pages.
- **Coverage** = answered / all questions.
- **Selective accuracy** = correct answers / answered questions.
- **False-abstention rate** = answerable questions declined / answerable questions.
- **Risk-coverage curve**: sort questions by gate confidence, sweep the threshold, plot risk (1 - selective accuracy) against coverage; report the area under it.

Every metric gets a unit test against a hand-computed example (R4.3, R6.3).

## 7. Judge design and calibration
- Structured output: `{correctness: correct|partial|wrong, faithfulness: 0-1, unsupported_claims[]}` against a rubric file in `evals/judges/`. Temperature 0. Judge input: question, gold answer, gold quote, system answer, cited text.
- `JUDGE_MODEL` is never the generator being judged (Qwen answers judged by Gemini; Gemini answers judged by a different Gemini model or by Qwen; see Open questions).
- **Calibration without human labels (deviation from ROADMAP §2.6, ADR-002):** on quote-anchored items the gold answer has a verifiable quote, so a deterministic check (do the gold quote's key facts, such as numbers, dates and named terms, appear in the answer?) is compared with the judge's verdict. Agreement is reported as Cohen's kappa with a bootstrap 95% CI. Recalibrate whenever the rubric or judge prompt changes.
- RAGAS runs as a cross-check column only, with a note where it disagrees with the judge.

## 8. Serving contract
`POST /ask` with `{question: str (max 500 chars)}` returns
```
{answer: str, citations: [{doc_id, title, page, url, quote}], declined: bool,
 reason: "not_found" | "off_topic" | "gate_rejected" | null, latency_ms: int, cost_inr: float}
```
`GET /healthz` (process up), `GET /readyz` (index loaded, model endpoint reachable), `GET /metrics`. The HTMX page shows the answer, page-link citations, the "Updated as on" date and a "demo, not legal advice" banner.

## 9. Observability
- Traces per stage (retrieve, rerank, generate, gate) with OpenInference: Phoenix locally, Langfuse Cloud for the demo (`PHOENIX_COLLECTOR_ENDPOINT`, `LANGFUSE_*`).
- `structlog` JSON logs with request id, question id and design; the demo logs only a hash of the user's text. PII is masked before anything is logged (existing guardrail).
- `/metrics`: queries, abstentions, p50/p95 per stage, tokens, INR per query, cache hit rate. Prometheus + Grafana under the `monitoring` compose profile; Grafana Cloud for the demo.

## 10. Failure modes
| Failure | Handling |
|---|---|
| PDF missing or hash changed | fetch step reports it; index refuses to run on a changed file until the manifest is updated |
| Scanned / low-text page | flagged in the index report; its questions are excluded or marked |
| Empty retrieval | declined with reason `not_found` |
| Prompt injection inside a PDF | retrieved text is treated as data; two poisoned pages tested in `eval_smoke` |
| Judge disagreement / unparseable output | item left unscored (never counted as wrong), listed in the report |
| Provider outage or budget hit | runner stops, writes a partial report marked `partial`, exits non-zero |
| Low memory (8 GB) | stages run one model at a time; the runner can resume from its checkpoint |

## 11. Deployment and budgets
- `deploy/Dockerfile`: multi-stage `python:3.12-slim`, non-root, HEALTHCHECK, image under 600 MB. Whether the index is built at startup or shipped as a small Chroma folder (under 200 MB) is decided in DECISIONS.md during R1.3.
- `deploy/docker-compose.yml`: `api`, `phoenix`, profiles `monitoring` and `ollama`.
- Demo: Cloud Run (1 GB, min 0, concurrency 10, timeout 60 s) or Render free tier; generator for the demo must fit the free tier (open question); `slowapi` rate limit and a daily cost cap.
- Money: INR 0 target. Paid calls only inside budgeted eval runs (`RUN_BUDGET_MAX_CALLS`, `RUN_BUDGET_MAX_USD`). Expected calls per run are in `docs/PLAN.md`.
- Disk: corpus, indexes, caches and images under about 6 GB.

## 12. Decisions (ADR summary; full text in DECISIONS.md)
| Topic | Decision | Why |
|---|---|---|
| Vector store | Chroma (Faiss optional) | stores text and metadata with vectors; thousands of chunks, so speed is not the issue |
| Embedding model | bge-small-en-v1.5 default; e5-small-v2 and bge-m3 rows | fits 8 GB RAM; bge-m3 kept as comparison |
| Reranker | bge-reranker-base on CPU, top-20 to top-5 | smaller than v2-m3, which kept hitting memory limits |
| Chunk unit | heading-aware paragraph chunks; page and parent-child as rows | regulation answers live in numbered paragraphs |
| Judge model | Gemini, never the model being judged | strongest free-tier option available to us; local fallback |
| Threshold method | chosen on heldout-v1 only, maximising selective accuracy at a target coverage | test set never used for tuning |

## 13. Open questions
1. Judge for Gemini-generated answers: a different Gemini model, or local Qwen?
2. Which RBI directions have FAQs, and how many usable FAQ items exist? (checked in R3)
3. Can 150 + 30 questions be reached with FAQ + quote-anchored items only, or will part of the set need the LLM-judged fallback?
4. Gemini free-tier limits (requests per minute and per day) for judging and generation: not verified.
5. Demo generator: a hosted free-tier model (Gemini) or a small CPU model inside 1 GB? Qwen 4B will not fit in Cloud Run's 1 GB.
6. Kappa without human labels (section 7) is a deviation from ROADMAP §2.6; acceptable?
