"""Build the data files the web app reads: web/data/corpus.json and web/data/questions.json.

Uses the same loader, chunker and train/test split as the Python benchmark. No model is loaded.
Run: python scripts/build_web_data.py
"""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

import yaml

from regrag.chunking.heading_aware import chunk_pages
from regrag.config import ROOT, load_config
from regrag.evals.retrieval_recall import page_spans
from regrag.evals.split import split_items
from regrag.ingestion.loader import load_pdf

OUT = ROOT / "web" / "data"
UPDATED = re.compile(r"updated as on\s+(\w+)\s+0?(\d{1,2}),\s*(\d{4})", re.I)


def listed_titles(text: str) -> dict[str, str]:
    """URL -> full title, read from data/SAMPLE_URLS.md (a numbered title line, then its URL)."""
    pairs = re.findall(r"^\d+\.\s+(.+)\n\s+(https\S+)", text, re.M)
    return {url.strip().lower(): title.strip() for title, url in pairs}


def short_title(title: str) -> str:
    """'Reserve Bank of India (Commercial Banks – Governance) Directions, 2025' -> 'Governance'."""
    m = re.search(r"\(Commercial Banks\s*[-–]\s*(.+?)\)\s*Directions", title)
    return m.group(1) if m else title


def updated_on(title: str) -> str | None:
    m = UPDATED.search(title)
    return f"{m.group(2)} {m.group(1)} {m.group(3)}" if m else None


def build_corpus(cfg: dict) -> dict:
    raw = ROOT / cfg["paths"]["raw"]
    titles = listed_titles((ROOT / "data" / "SAMPLE_URLS.md").read_text(encoding="utf-8"))
    docs, chunks = [], []
    for entry in json.loads((raw / "MANIFEST.json").read_text(encoding="utf-8")):
        path = raw / entry["file"]
        full = titles[entry["source_url"].lower()]
        pieces = chunk_pages(load_pdf(path), cfg["chunking"]["max_tokens"], cfg["chunking"]["overlap_tokens"])
        spans = page_spans(pieces)
        docs.append({"id": path.stem, "title": short_title(full), "fullTitle": full, "updated": updated_on(full),
                     "url": entry["source_url"], "pages": entry["pages"], "sha256": entry["sha256"],
                     "chunks": len(pieces)})
        for c in pieces:
            chunks.append({"doc": path.stem, "page": c.page, "pageEnd": spans[c.id][1], "section": c.section,
                           "text": " ".join(c.text.split())})
    version = hashlib.sha256(json.dumps(chunks, ensure_ascii=False).encode("utf-8")).hexdigest()[:16]
    return {"version": version, "docs": docs, "chunks": chunks}


def build_questions(folder: Path) -> list[dict]:
    items = []
    for name in ("seed_kyc.yaml", "seed_other_docs.yaml"):
        data = yaml.safe_load((folder / name).read_text(encoding="utf-8"))
        items += [{"id": i["id"], "doc": i.get("doc", data["doc"]), "tag": i["tag"], "pages": i["pages"],
                   "q": i["q"], "a": i["a"]} for i in data["items"]]
    train = {i["id"] for i in split_items(items)[0]}
    return [{**i, "split": "train" if i["id"] in train else "test"} for i in items]


def main() -> None:
    cfg = load_config()
    OUT.mkdir(parents=True, exist_ok=True)
    for name, data in (("corpus", build_corpus(cfg)), ("questions", build_questions(ROOT / cfg["paths"]["golden"]))):
        path = OUT / f"{name}.json"
        path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        print(f"{path.relative_to(ROOT)}: {path.stat().st_size / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
