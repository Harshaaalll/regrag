"""Freeze the large question set from agent-written drafts: evals/data/questions-v1.jsonl.

Input folder holds merged.json (drafts) and verdict_<k>.jsonl (second check of the trick questions).
Every answerable question must have its exact quote in its passage, or the build fails. Trick questions are
kept only if the second check also called them unanswerable. Run: python scripts/build_question_set.py <folder>
"""
from __future__ import annotations

import json
import random
import re
import sys
from collections import Counter
from pathlib import Path

from regrag.config import ROOT

OUT = ROOT / "evals" / "data" / "questions-v1.jsonl"


def norm(text: str) -> str:
    return " ".join(re.sub(r"[^\w]+", " ", text.lower()).split())


def main() -> None:
    folder = Path(sys.argv[1])
    corpus = json.loads((ROOT / "web" / "data" / "corpus.json").read_text(encoding="utf-8"))
    chunks = corpus["chunks"]
    texts = [norm(c["text"]) for c in chunks]
    verdicts = {}
    for path in sorted(folder.glob("verdict_*.jsonl")):
        for line in path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                row = json.loads(line)
                verdicts[row["i"]] = row["verdict"]

    items, dropped = [], Counter()
    for r in json.loads((folder / "merged.json").read_text(encoding="utf-8")):
        if r["kind"] == "answerable":
            quote = norm(r["quote"])
            if quote not in texts[r["p"]]:
                raise SystemExit(f"quote not in its passage: {r['q']}")
            # A rule repeated elsewhere is also a right answer.
            gold = [i for i, t in enumerate(texts) if quote in t]
            items.append({"kind": "answerable", "doc": chunks[r["p"]]["doc"], "page": chunks[r["p"]]["page"],
                          "q": r["q"], "a": r["a"], "quote": r["quote"], "gold": gold})
        elif verdicts[r["i"]] == "unanswerable":
            items.append({"kind": r["kind"], "doc": None, "page": None, "q": r["q"], "a": None, "quote": None,
                          "gold": []})
        else:
            dropped[f"{r['kind']}: {verdicts[r['i']]}"] += 1

    by_kind: dict[str, list[dict]] = {}
    for item in items:
        by_kind.setdefault(item["kind"], []).append(item)
    for kind, group in by_kind.items():  # a third tunes the cut-off, the rest is only scored
        random.Random(f"v1:{kind}").shuffle(group)
        for i, item in enumerate(group):
            item["split"] = "train" if i < len(group) // 3 else "test"
    rows = [{"id": f"v1-{n:04d}", **item} for n, item in enumerate((x for g in by_kind.values() for x in g), 1)]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    header = {"corpusVersion": corpus["version"], "questions": len(rows)}
    OUT.write_text("\n".join(json.dumps(x, ensure_ascii=False) for x in [header, *rows]) + "\n", encoding="utf-8", newline="\n")
    print(Counter((r["kind"], r["split"]) for r in rows), "dropped", dict(dropped))
    print("gold passages per question", Counter(min(len(r["gold"]), 5) for r in rows if r["gold"]))


if __name__ == "__main__":
    main()
