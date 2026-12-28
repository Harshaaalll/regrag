# RegRAG plan (v1)

Status: draft for approval (R0.4, 2026-11-16). Phases follow ROADMAP.md §6, adjusted by `docs/DECISIONS.md` (ADR-001..008). One branch per phase (`phase/r1-standard`, ...); Claude gives the git commands, Harshal runs them. Estimates are Claude's guesses, not measured.

## API-call budget per eval run
Only Gemini calls cost anything; Ollama is local. Free-tier limits are **not verified**; check Google AI Studio before R5.

| Run | What runs | Gemini calls (expected) |
|---|---|---|
| Retrieval eval, all 8 rows | BM25, embeddings, reranker (local) | 0 |
| Generation, 2 best rows x 2 generators x 150 q | Qwen answers (local) + Gemini answers | 300 (Gemini generator) |
| Judge, 600 answers, one structured call each | correctness + faithfulness in one call | 600 |
| Query-rewrite row | rewriting with local Qwen | 0 |
| **Full run total** | | **about 900 calls** |
| `eval_smoke` in CI (20 recorded questions) | replays vcrpy cassettes | 0 live |

Defaults: `RUN_BUDGET_MAX_CALLS=1000`, `RUN_BUDGET_MAX_USD=0` (free tier only; a call that would cost money aborts the run with a partial report). Generation for all 8 rows x 2 generators would be 2,400 answers and 3,600 Gemini calls; that is not planned.

## Tasks
| ID | Task | Files touched | Acceptance command -> expected result | Est. h | Depends on | Risks |
|---|---|---|---|---|---|---|
| R0.1-0.4 | Audit, tier, ARCHITECTURE, PLAN | ROADMAP.md, docs/* | Harshal approves both docs | 2 | - | - |
| R1.1 | Move code to the §2.2 layout; uv, ruff, mypy, pre-commit, Makefile | src/regrag/**, pyproject.toml, uv.lock, Makefile, .pre-commit-config.yaml | `make lint typecheck test-unit` -> all pass | 3 | R0 | import breakage; mypy noise on existing code |
| R1.2 | Unit tests offline; `unit` / `eval_smoke` / `eval_full` markers; vcrpy | tests/unit/**, tests/cassettes/ | `make test-unit` -> passes in < 60 s, no network | 1 | R1.1 | tests that load real models |
| R1.3 | Dockerfile + compose; `/healthz` | deploy/Dockerfile, deploy/docker-compose.yml, src/regrag/api/ | `docker compose up` then `curl localhost:8000/healthz` -> 200 | 1.5 | R1.1 | Docker Desktop RAM on 8 GB; image size |
| R1.4 | `ci.yml` (lint, typecheck, unit) | .github/workflows/ci.yml | CI run on the PR -> green | 0.5 | R1.2 | - |
| R1.5 | `v0.1.0`, repo public, WIP README, CHANGELOG | README.md, CHANGELOG.md | tag exists; repo public | 0.5 | R1.4 | README must not show unreported numbers (ADR-008) |
| R2.1 | `corpus/manifest.json` (14 + Digital Lending + NBFC directions) | corpus/manifest.json, src/regrag/corpus/manifest.py | `regrag corpus check` -> all files present, hashes match | 1.5 | R1; Harshal saves new PDFs | RBI pages change; files saved under other names |
| R2.2 | Verify-and-extract (no scripted download); low-text page flag | src/regrag/corpus/extract.py | index report lists pages and low-text pages per doc | 2 | R2.1 | scanned annexes |
| R2.3 | Page, heading, parent-child chunkers with full metadata | src/regrag/corpus/chunkers.py | unit tests; chunk counts in the index report | 2.5 | R2.2 | paragraph regex misses on new docs |
| R2.4 | Reindex diff | src/regrag/corpus/reindex.py | change one file -> only that doc re-embedded | 1.5 | R2.3 | - |
| R2.x | Re-run exploratory retrieval check and Chroma/Faiss timing into `reports/` (ADR-008) | reports/ | `make report` lists both | 1 | R2.3, R4.2 | old numbers will change with the new models |
| R3.1 | Candidates: 57 existing + RBI FAQ items + LLM-drafted from random pages (balanced types, 20% unanswerable) | evals/data/candidates.jsonl, src/regrag/eval/candidates.py | >= 300 candidates with type and source | 3 | R2 | few FAQs available |
| R3.2 | Automatic gold check: quote match on gold pages; corpus-wide zero-hit check for unanswerables; LLM-judge fallback flagged | src/regrag/eval/goldcheck.py | report: kept / dropped / fallback counts | 3 | R3.1 | normalisation misses (hyphens, line breaks) |
| R3.3 | Freeze `questions-v1.jsonl` (150: 30/40/50/30) + `heldout-v1.jsonl` (30) | evals/data/* | validator -> 150 + 30 valid rows, no id overlap | 1 | R3.2 | not enough multi-hop items |
| R3.4 | Data card (source mix, method, limits); replaces the second-labeller step (ADR-002) | evals/data/DATA_CARD.md | card present, counts match files | 1 | R3.3 | - |
| R4.1 | 8 design configs | evals/configs/*.yaml | `regrag eval --config <row> --dry-run` works for all 8 | 1 | R3, R2 | - |
| R4.2 | `regrag eval` -> `reports/<date>-<design>.json/.md`, cached, seeded | src/regrag/eval/runner.py, src/regrag/cli.py | rerun with same config -> 0 new model calls | 3 | R4.1 | RAM when loading bge-m3 row |
| R4.3 | Retrieval metrics with hand-computed unit tests | src/regrag/eval/metrics.py, tests/unit/ | tests pass | 1.5 | - | - |
| R5.1 | Generator via `LLM_BASE_URL` (Ollama + Gemini OpenAI-compatible endpoint), same prompt, page citations | src/regrag/generate/* | 150 answers per generator in reports/ | 2.5 | R4 | Gemini endpoint differences |
| R5.2 | Evidence gate; threshold chosen on heldout-v1 | src/regrag/gate/* | threshold + its held-out score in the report | 2 | R5.1 | 30 held-out items is small |
| R5.3 | Unanswerable handling measured | reports/ | per-type abstention table | 1 | R5.2 | - |
| R6.1 | Judge (structured, rubric); calibration vs deterministic quote checks; kappa + bootstrap CI | src/regrag/eval/judge.py, evals/judges/* | kappa and CI in the report | 3 | R5 | judge bias; budget |
| R6.2 | Citation precision | src/regrag/eval/metrics.py | reported per row | 1.5 | R5 | - |
| R6.3 | Abstention metrics + risk-coverage PNG | src/regrag/eval/abstention.py | `reports/risk-coverage.png` | 2 | R5.2 | - |
| R6.4 | RAGAS cross-check column | src/regrag/eval/ragas_check.py | column + disagreement note | 1.5 | R6.1 | RAGAS needs an LLM; budget |
| R6.5 | p50/p95 latency and INR per query | reports/ | per design x provider | 1 | R5 | - |
| R7.1-7.2 | Leaderboard README, failures, badge, "reproduce this row" | README.md, reports/leaderboard.md | clean clone + one command reproduces a row | 3 | R6 | - |
| R8.1 | `POST /ask` + HTMX page | src/regrag/api/* | local `/ask` returns the §8 contract | 3 | R5 | - |
| R8.2 | Deploy (Cloud Run or Render), rate limit, daily cost cap | deploy/* | public URL answers a KYC question and declines an out-of-corpus one | 3 | R8.1; Harshal creates accounts | free-tier memory vs model size |
| R8.3 | Langfuse, Grafana Cloud, UptimeRobot | deploy/monitoring/* | traces and uptime visible | 2 | R8.2 | - |
| R9.1 | `eval_smoke` (20 recorded) on PR; fail on recall@5 drop > 2 pts | .github/workflows/ci.yml | deliberate regression branch -> CI red | 2 | R4, R1.2 | cassette drift |
| R9.2 | `eval-nightly.yml` (150, budget cap, commits report) | .github/workflows/eval-nightly.yml | nightly run writes a report | 2 | R6 | runner time limits; replaces `benchmark.yml` |
| R10 | Write-up, README nine sections, CHANGELOG, `v1.0.0`, fact-bank line | docs/writeup.md, README.md | release tagged | 4 | all | - |

Total estimate: about 66 hours, plus Harshal's time to save new PDFs and FAQ pages (R2.1, R3.1).
