# RegRAG — decisions

ADR-style log. Newest first. The section "Original plan" below is the pre-ROADMAP plan (moved here from docs/PLAN.md on 2026-11-16, unchanged); where it conflicts with the ADRs above it, the ADRs win.

## ADR-013 (2026-12-28) Written answers
Harshal chose AI-written answers with a free-tier Gemini key, stored only as a secret on Vercel. `gemini-3.5-flash-lite`, then `gemini-3.1-flash-lite` when the first has no quota. The function takes passage ids, not text. It runs only on a tap, logs no questions (until 2026-12-29 a question was also in the page address, which the host could see; it now sits after `#`), blocks obvious personal numbers, and does not serve the EU/EEA, UK or Switzerland, because Google's terms do not allow free keys there. Limits per visitor and per day live in one server copy's memory, so Google's free quota is the real cap. The check proves a quote is real, not that the sentence follows from it.

The human check (`web/review.mjs`) is 100 questions, stratified by kind, judged blind. Until it is scored, nothing may be called human-verified.

## ADR-012 (2026-12-28) Name and double-check
Public name: CiteClause (Harshal asked for a new name that helps with recruiters; picked by Claude, only a quick search for conflicts, no trademark check). The repository and Python package stay `regrag`. The browser re-ranker is `ms-marco-MiniLM-L-6-v2`, not the `bge-reranker-base` of ADR-004, because that one is too large for a phone. It re-reads 5 passages.

## ADR-011 (2026-12-28) Test size and question set
Harshal's rule: every benchmark uses 1,000+ questions. `questions-v1` has 1,212 (930 answerable, 282 unanswerable). Written by AI agents from sampled passages; quotes checked by code; unanswerable ones checked by a second AI against the full text. This is larger than the 150 in ROADMAP and has no human verification. A third of the questions tunes settings, the rest is scored. The set is frozen: changes make a v2.

Search by meaning uses `bge-small-en-v1.5` (ADR-004) through Transformers.js, approved as the browser model. Lists are joined with equal weight; the refusal weight is chosen on the tuning third.

## ADR-010 (2026-12-28) Web app and hosting
First public version is a static page (`web/`, no server) on Vercel, using keyword search in the browser. This is an early step before the R8 `/ask` demo. The site includes the extracted RBI text; Harshal approved this knowing RBI's current reuse terms are not confirmed. Next: meaning-based search in the browser.

## ADR-009 (2026-12-28) Git
Replaces the git part of ADR-001. Claude may commit and push feature branches. Simple messages, no AI attribution. Ask before `main` changes.

## ADR-008 (2026-11-16) README numbers
Numbers appear in the README only if a committed file under `reports/` produced them. The exploratory recall table and the Chroma vs Faiss timings are re-run into `reports/` (not deleted).

## ADR-007 (2026-11-16) Dependencies
Approved exceptions to the ROADMAP §2.3 allowlist: pymupdf, PyYAML, ollama, transformers, faiss-cpu, boto3. Anything else: ask.

## ADR-006 (2026-11-16) Hosted demo
R8 hosted demo is in scope (free tier, rate-limited, daily cost cap, "not legal advice" banner). Replaces "live demo out of scope".

## ADR-005 (2026-11-16) Designs
v1 rows = the 7 ROADMAP R4 retrieval designs + one `dense-bge-m3` row. Graph (LightRAG), STAIR-inspired and OKF-style are dropped for v1; agentic is a post-v1 stretch row (code kept).

## ADR-004 (2026-11-16) Models
Default embeddings `BAAI/bge-small-en-v1.5`, reranker `BAAI/bge-reranker-base` (ROADMAP §2.4). `intfloat/e5-small-v2` and `BAAI/bge-m3` (+ `bge-reranker-v2-m3`) are comparison rows.

## ADR-003 (2026-11-16) Corpus
Keep the 14 commercial-bank Master Directions and add the ROADMAP R2.1 documents not yet collected (Digital Lending; NBFC scale-based regulation / fair practices), saved by hand (RBI blocks scripted downloads).

## ADR-002 (2026-11-16) Gold labels
No human labelling and no single-model labelling. Gold comes from (a) RBI's own FAQs (regulator-written Q&A, saved by hand) and (b) quote-anchored answers: every gold answer contains an exact quote that code finds on the gold page. An LLM judge is the fallback only where neither applies. The 57 existing questions become candidates and are re-checked under this rule.

## ADR-001 (2026-11-16) Layout and git
Restructure to the ROADMAP §2.2 layout in R1.1. Claude never runs git add/commit/push; Harshal runs them (branch per phase via the commands Claude gives).

# Original plan (pre-ROADMAP)

**Thesis:** No single RAG fits all. Measure which pipeline wins per question type, with an evidence gate that abstains when sources don't support an answer. Fully local at query time.

## Decisions
| Area | Choice |
|---|---|
| Corpus | RBI circulars + Master Directions (public PDFs) |
| Stack | Ollama (qwen3:4b), bge-m3 embeddings, bge-reranker-v2-m3; CPU-only machine (7.7 GB RAM) |
| Compute | Local-first; cloud (Gemini/Groq) opt-in only for one-time graph indexing / judging, flagged in README |
| Gate | NLI entailment (DeBERTa) + LLM-judge fallback in the borderline band; ablate vs none / reranker-threshold / LLM-only |
| Pipelines | classic (dense), hybrid (BM25+dense+RRF+rerank), graph (LightRAG), agentic (route/evaluate/refine) |
| Evals | RAGAS + DeepEval in GitHub Actions with thresholds; own golden set |
| Multimodal | Docling/MinerU tables+figures; table-QA subset shows text-only failures |
| Golden set | LLM-drafted with page citations, checked against the PDFs by Claude (changed 2026-11-03: not hand-verified by Harshal); kappa only if a human sample is labelled later |
| Out of scope (later) | Video RAG, live demo |
| Timeline | ~3 weeks |

## Milestones
1. **Wk1** corpus (30-50 docs) → ingestion → classic + hybrid baselines → 30-question golden seed
2. **Wk2** LightRAG graph pipeline → agentic pipeline → gate + ablation → Docling tables
3. **Wk3** RAGAS/DeepEval CI → full golden set (~100, tagged: lookup, table, multi-hop, amendment, unanswerable) → results tables, diagrams, README

## Question-type tags (drive the per-type winner table)
lookup · table · multi-hop · amendment-tracking · unanswerable

## Guardrails (added 2026-11-03)
**Answer-time** (config.yaml `guardrails:`): scope-only, citation required else abstain, no legal/compliance advice, show "Updated as on" date + stale warning, retrieved text treated as data (anti prompt-injection), PII masking, off-topic refusal.
**Safety test set:** `evals/golden/safety_seed.yaml` (~20 items: advice, off-topic, injection, unanswerable, PII, stale). Pass rate reported in README.
**Data rules:** official rbi.org.in / rbidocs sources only; every PDF recorded in `data/raw/MANIFEST.json` (URL, retrieved date, pages, SHA-256); no scripted bulk downloading (RBI blocks it) - save by hand; re-check "Updated as on" dates before each benchmark run.

## Added to scope (2026-11-03)
- Compare RAG vs STAIR-style (table-of-contents guided) vs OKF-style (Markdown knowledge bundle). Read the original sources before making any claims.
- Apply the 6 techniques one at a time with before/after scores: smart chunking, metadata, hybrid search, query rewriting, reranking, strict prompt.
