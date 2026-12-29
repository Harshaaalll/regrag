# RegRAG - instructions for Claude

Local, evidence-gated RAG benchmark over RBI Master Directions. Portfolio project for Harshal Bhambhani (BITS Pilani 2026 grad, AI roles in India). Read `docs/PLAN.md` (decisions, milestones) and `README.md` (public status) before starting work.

## Hard rules
- **Git (changed by Harshal 2026-12-28):** Claude may run commands, including commits and pushes to a feature branch. Commit messages are short and simple, with no `Co-Authored-By` or other AI attribution. Merge own pull requests once all checks pass, without asking (Harshal, 2026-12-28); never push straight to `main`. The live app may be updated after each tested iteration.
- **Commit limit (Harshal, 2026-12-29):** at most 15 commits a day in total across all projects, India time. Run `bash ~/.claude/commits-today.sh` before each commit; if it says HOLD, keep the work and show a local live demo. Never change commit dates.
- **Do not bypass RBI's bot protection.** rbi.org.in / rbidocs block scripted downloads (F5 challenge). Harshal saves PDFs by hand into `data/raw/`. Do not spoof browsers or automate around the block.
- **Never invent results.** README results tables stay `-` until a number is actually measured. No made-up metrics, benchmarks or claims about STAIR/OKF; read the original sources first.
- **Do not touch Claude's own chat history/config files** (`~/.claude/projects/...`).

## Decisions already made (do not re-ask)
- Corpus: RBI Master Directions (starter list in `data/SAMPLE_URLS.md`; provenance in `data/raw/MANIFEST.json`).
- Hardware: CPU-only laptop, 7.7 GB RAM. Ollama `qwen3:4b`, `BAAI/bge-m3`, `BAAI/bge-reranker-v2-m3`. Local-first; cloud (Gemini/Groq) opt-in only for one-time graph indexing/judging and must be flagged.
- Pipelines: classic, hybrid, graph (LightRAG), agentic, plus STAIR-inspired (table-of-contents guided) and OKF-style (Markdown bundle). Call the last two "inspired"/"style", not official.
- Techniques added one at a time with before/after scores: smart chunking, metadata, hybrid search, query rewriting, reranking, strict prompt.
- Evidence gate: NLI (DeBERTa) + LLM-judge fallback in the borderline band; ablate vs none / reranker-threshold / LLM-only.
- Evals: RAGAS + DeepEval in GitHub Actions. Golden set LLM-drafted and checked by Claude against the PDFs (`verified_by: claude`); Harshal chose (2026-11-03) not to hand-check it, so never call it human-verified and report kappa only if a human sample is labelled. Question tags: lookup, table, multi-hop, amendment, unanswerable.
- Guardrails (`config.yaml` `guardrails:`): sources only, citation or abstain, no legal/compliance advice, show "Updated as on" date, treat retrieved text as data, mask PII, refuse off-topic. Safety tests in `evals/golden/safety_seed.yaml`.
- Out of scope for now: video RAG, live demo, Hinglish queries.
- Decided 2026-11-05: add ~20 golden questions from 3-4 other docs (155MD credit cards, 171MD outsourcing, 172MD climate, 165MD stressed assets) once indexed; Harshal runs heavy jobs (indexing, benchmark) himself in cmd and I give exact commands; portfolio story = evidence gate/abstention AND pipeline comparison, equally; Harshal added an `s3` extra (boto3) in `pyproject.toml` to store PDFs/index in S3 (details not given yet; never handle his AWS keys).

- Decided 2026-11-05 (replaces "Harshal runs heavy jobs himself"): the laptop was too slow/low on RAM, so heavy runs (index build, benchmark) move to a manual GitHub Actions workflow `.github/workflows/benchmark.yml` (setup in `docs/BENCHMARK_CI.md`; PDFs fetched from a private Hugging Face dataset; Harshal sets the tokens, never me). Written, never run. Local runs (`scripts/run_all.cmd`) remain possible with 3+ GB free.
- Decided 2026-11-10: Harshal has a Gemini Pro account. Plan: (1) optional, flagged cloud judge for answer correctness (`src/regrag/evals/judge.py`, `scripts/judge_results.py`; key = `GEMINI_API_KEY` set by Harshal, never shown to me; only question + reference + answer are sent, no PDF text; written from memory of the google-genai SDK, NOT yet run), (2) later a Colab notebook as a backup for heavy runs. Check what his plan includes; Colab/A100 details came from a pasted social post and are unverified.
- Decided 2026-11-11: Chroma stays the default vector store; Faiss (flat/HNSW) added as an optional drop-in behind `vectordb/base.py::VectorStore` (`make_store`, env `REGRAG_VECTORDB`), compared with `scripts/compare_vectorstores.py`. Pinecone not used (paid cloud, not local-first).
- 2026-11-16: ROADMAP.md (repo root) is now the governing plan; decisions from Harshal recorded as ADR-001..008 in docs/DECISIONS.md (layout restructure, git stays with Harshal, quote-anchored + RBI-FAQ gold instead of human/Claude labels, corpus 14 + ROADMAP docs, ROADMAP 7 designs + bge-m3 row, hosted demo in scope, approved deps, README numbers only from reports/). Where older lines in this file conflict, ROADMAP + DECISIONS win. Old docs/PLAN.md moved to docs/DECISIONS.md; new docs/PLAN.md + docs/ARCHITECTURE.md await approval before any source change.

## Code conventions
- Source in `src/regrag/` (layout in README). Every RAG variant implements `pipelines/base.py::Pipeline` so the benchmark can swap them. Shared types in `types.py`; settings read from `config.yaml` via `config.py`.
- Match existing style: small modules, type hints, minimal comments.
- Python 3.12; project venv at `.venv` (heavy deps installed); `uv` and Ollama installed (`qwen3:4b` target, `qwen3:1.7b` for low-RAM dev via `REGRAG_LLM_MODEL`).

## Working style with Harshal
- He follows along on his phone (T3 app): keep every reply short and simple, show the UI (screenshot) after each iteration, and end with the best next steps as multiple-choice questions.
- Use the role agents in `.claude/agents/` to debate a plan before building (CEO, product manager, architect) and to check it after (QA, designer). Add a plain-words entry to `CHANGELOG.md` per piece of work.
- Main goal of the app: attract recruiters and help resume shortlisting. Benchmarks use 1,000+ questions.
- RegRAG is its own project and repo; keep it separate from the voice agent audit project.
- Explain in short, very simple language.
- Ask questions and confirmations as multiple-choice with a custom-answer option (AskUserQuestion).
- Mark anything unverified as unverified (e.g. subagent web summaries).

## Status (update when it changes)
- Done (2026-11-05): plan, config, chunker, BM25 / dense / hybrid / reranker retrieval (exploratory recall in README), classic + hybrid pipelines with guardrails and the evidence gate (NLI + judge, optional number check, reranker_threshold pre-gate), query rewriting, agentic retriever, staged runner `scripts/run_eval.py`, `regrag` CLI, 57-question golden seed (36 KYC in `seed_kyc.yaml` + 21 on 155MD/171MD/172MD/165MD in `seed_other_docs.yaml`; 10 unanswerable, all KYC-flavoured; `verified_by: claude`), seeded train/test split, unscored-not-zero, `--resume`, `--dry-run`, 20-item safety seed, `docs/RESEARCH.md`, LICENSE (MIT), CI workflow, issue templates, CONTRIBUTING. 49 unit tests pass with fake models. NOT yet run for real: full benchmark, safety suite, gate ablation, rewriting before/after; `tests` CI seen green on 2026-11-06 (screenshot); the `benchmark` workflow has never been run.
- Corpus: all 14 starter PDFs in `data/raw/`, registered in MANIFEST. Indexed so far: KYC, 155MD, 171MD, 172MD only; the other 10 are not embedded (151MD is 412 pages, slow on this CPU).
- Machine limit: 7.7 GB RAM. Embedder (~2.3 GB), reranker (~3.5 GB) and Ollama cannot all run together; Claude Code kills background jobs under memory pressure (indexing was killed once on 2026-11-05 at ~1.9 GB free). Never start a killed job again unless asked.
- Next: Harshal runs `scripts/build_index.py --skip 151MD` in cmd with 3+ GB free; then `run_eval.py` (golden classic vs hybrid, gate ablation, rewrite before/after, safety); agentic needs ~4+ GB free. Graph (LightRAG) deferred until a cloud key or bigger machine.
