# questions-v1

1,212 questions over 14 RBI Master Directions for commercial banks. First line of the file is a header; each other line is one question.

| Kind | Count | Meaning |
|---|---|---|
| `answerable` | 930 | has a short answer and an exact quote from its passage |
| `missing_term` | 137 | asks about something the regulations never mention |
| `near_miss` | 145 | asks for a detail the regulations do not give, on a topic they do cover |

- **Made by:** AI agents (Claude), one passage at a time. **No human has verified them.**
- **Sampling:** passages of 60+ words from every document, with large documents capped so they do not dominate.
- **Checks:** code confirms every quote is in its passage. A second AI check removed 31 trick questions that had, or might have, an answer.
- **`gold`:** every passage that contains the quote. Another passage may also answer a question in different words, so retrieval scores can be a little low.
- **`split`:** `train` (a third) tunes settings, `test` is scored.
- **Known limits:** questions come from the text itself, so they are easier than real customer questions. Broken tables and forms were skipped. Some near misses may still have an answer that both checks missed.
- **Overlap:** the split is by question. In the scored part, 115 of 620 answerable questions share a passage with a tuning question. The effect is not measured.
- **Repeated text:** boilerplate rules appear in several documents, so a few questions accept a passage from another regulation.
- **Spot check:** a QA agent read 40 answerable questions and found 1 bad (`v1-0443` leaves out a condition), and searched for answers to 20 trick questions and found none.
- **Tied to** corpus version `b51d7c4a4eea7c4f`.
