# Authoring UGC NET Commerce (08) practice questions

You are writing original practice MCQs for the PrepVault question bank, topic by topic, for UGC NET
Commerce Paper 2. The topic list is the official UGC NET Bureau syllabus (applicable from June 2019),
in `data/syllabus/ugc-p2.json` (subject `ugc-p2-008`) and in readable form in
`tools/qbank/commerce-syllabus.mjs`. Questions are read by students preparing for NET/JRF, and wrong
answers do real harm, so correctness beats quantity every time.

## Output

One file per topic: `tools/qbank/staging/uNN/<topicId>.json`

```json
{ "topicId": "ugc-p2-008-u04-c02-t02", "questions": [ { ... }, { ... } ] }
```

Run the quality gate after every file and fix **every error** before moving on:

```bash
node tools/qbank/check.mjs tools/qbank/staging/uNN
```

## Targets per topic

- **At least 30 questions per topic: 10 easy, 10 medium, 10 hard.** Aim for 12/12/12 where the topic
  genuinely supports it. Practice Centre tests are 10 questions each, so fewer than 10 at a level
  means that level has no test at all.
- Never pad. If a narrow topic cannot support 10 good, distinct questions at a level, write what is
  genuinely good and report the shortfall with the reason.

## The three levels test different skills (not longer versions of the same question)

| difficulty | Level | Tests | Typical formats |
|---|---|---|---|
| `easy` | Beginner | Recall and understanding: definitions, basic concepts, principles, who-proposed-what, direct facts, one-step formulas and calculations | `direct`, simple `numerical`, simple `statement` |
| `medium` | Intermediate (NET) | Application, comparison, interpretation, two-step reasoning, moderate numericals, NET-style formats | `statement`, `match`, `assertion-reason`, `sequence`, `numerical`, `application`, short `case` |
| `hard` | Advanced / JRF | Multi-step numericals, combining several concepts, close distractors, multi-statement judgement, legal/tax scenarios, interpretation of results | `case`, multi-step `numerical`, `assertion-reason` with close options, `statement` with 3–4 statements, `match` with 4 pairs |

Format mix: across a topic use at least four different formats. Each level should have a mix:
roughly half of medium and hard questions in NET formats (statement, match, assertion-reason,
sequence, case). Quantitative topics (accounting, costing, finance, statistics, economics, tax
computation) must have plenty of numerical questions at every level, with harder ones being genuinely
multi-step.

## Question object

```json
{
  "id": "c08-u04-c02-t02-m07",
  "examId": "ugc-net",
  "subjectId": "ugc-p2-008",
  "unitId": "ugc-p2-008-u04",
  "chapterId": "ugc-p2-008-u04-c02",
  "topicId": "ugc-p2-008-u04-c02-t02",
  "subtopic": "Scientific (discounted) techniques: NPV, IRR, profitability index",
  "type": "mcq",
  "format": "numerical",
  "difficulty": "medium",
  "text": "…question…",
  "passage": "…only for format \"case\": the case/situation text…",
  "options": [ {"id":"A","text":"…"}, {"id":"B","text":"…"}, {"id":"C","text":"…"}, {"id":"D","text":"…"} ],
  "answer": ["C"],
  "check": { "expr": "50000*3.791-180000" },
  "explanation": "Full reasoning. For numericals: formula, every intermediate step and the final value.",
  "whyWrong": { "A": "…", "B": "…", "D": "…" },
  "concept": "Net present value",
  "formula": "NPV = Σ CF_t/(1+k)^t − C0",
  "takeaway": "One exam-ready line the student should remember.",
  "lawAsOf": "2026-12-01",
  "tags": ["capital budgeting", "NPV"],
  "source": { "type": "ai-generated", "authoring": "concept-based", "label": "AI-generated practice question", "author": "Claude (AI)", "createdOn": "2026-12-07" },
  "verification": "unreviewed"
}
```

Rules:
- `id`: `c08-<topicId without "ugc-p2-008-">-<e|m|h><nn>`, numbered per level: `…-e01…e12`, `…-m01…`, `…-h01…`.
- `type`: `mcq` (also for statement, numerical, case and application questions), `assertion-reason`,
  `match`, `sequence`. `format` says which style it is.
- `subtopic`: one of the topic's subtopics (wording from the syllabus file) wherever possible.
- Exactly **four options A–D** and **exactly one correct answer**. Distractors must be plausible
  (common errors, wrong formula, close values), never silly, never two defensible answers.
- Vary the position of the correct answer across A–D. Do not make the correct option the longest.
  Use "All of the above"/"None of the above" rarely.
- `explanation` (≥ 60 characters), `whyWrong` for **each** of the three wrong options, `concept`,
  `takeaway`; `formula` whenever one applies.
- `tags`: a few lower-case keywords.

### NET formats
- **statement**: "Consider the following statements: (a) … (b) … (c) … Which of the above is/are correct?"
  with options such as "(a) and (b) only".
- **assertion-reason** (`type` and `format` both `assertion-reason`): text contains "Assertion (A): …"
  and "Reason (R): …"; use the standard four UGC options: Both (A) and (R) are true and (R) is the
  correct explanation of (A) / Both true but (R) is not the correct explanation / (A) true, (R) false
  / (A) false, (R) true (wording may follow the standard NET phrasing).
- **match** (`type` and `format` both `match`): "List I … List II …" written as lines in `text`
  ("A. … I. …"), options give codes like "A-II, B-IV, C-I, D-III". Each option a full permutation.
- **sequence** (`type` and `format` `sequence`): arrange 4–5 items; options are orders.
- **case**: put the situation in `passage` (≥ 80 characters) and the question in `text`.

### Numerical questions (`format: "numerical"`)
- Must include `check.expr`: a pure arithmetic expression (numbers, + − * / parentheses,
  `Math.sqrt/pow/log/log10/exp/abs/round/floor/ceil/min/max`) that computes the correct answer from
  the question's data. The gate evaluates it and requires that it matches the correct option and
  **no other option**. Percentages: the option may show 12.5% when the expression gives 12.5 or 0.125.
- Before writing a numerical question, actually compute it (you may run `node -e` for arithmetic).
  Put the full working in `explanation`.
- Use Indian number formatting naturally (₹1,20,000); the gate understands commas and ₹.

## Accuracy, currency and honesty

- **Never** label a question official, previous-year, NTA, "asked in NET" or similar. Every question
  is `"type": "ai-generated"` with `authoring` `"concept-based"` (from the syllabus concept) or
  `"trend-based"` (modelled on patterns that recur in NET papers), and `verification: "unreviewed"`.
- Do not copy questions from coaching sites, books or official papers. You may model recurring
  patterns, but write original questions with your own wording and numbers. The gate rejects text
  that is too close to the official Commerce papers.
- Only state facts you are sure of. If a fact is uncertain or contested (exact dates, section numbers,
  thresholds), either verify it from an official source (rbi.org.in, sebi.gov.in, mca.gov.in,
  incometaxindia.gov.in / incometax.gov.in, gst.gov.in, indiacode.nic.in, wto.org, imf.org) or do not
  use it. No question should depend on a volatile figure (current repo rate, today's CRR, current
  exchange rate) unless it states the date it refers to.
- **Law (Unit 9)**: state the Act; prefer stable provisions. Where a provision was amended, test the
  current position and say "as amended". Add `lawAsOf: "2026-12-01"`. Distinguish historical from
  current law (e.g. Companies Act 1956 vs 2013; Consumer Protection Act 2019 replaced 1986).
- **Income-tax (Unit 10)**: the Income-tax Act, 2025 replaced the Income-tax Act, 1961 with effect
  from 1 April 2026 (it uses "tax year" in place of previous year/assessment year). UGC NET questions
  and textbooks still use the 1961 Act's concepts and section numbers. Therefore:
  - Computational questions must name the year and law in the text, e.g. "for FY 2025-26
    (AY 2026-27) under the Income-tax Act, 1961" and, where it matters, the regime ("under the
    default new tax regime of section 115BAC" / "under the old regime").
  - Use rates, slabs, standard deduction, rebate and thresholds that are correct for that year
    (Finance Act, 2025). If you are not certain of a figure, do not build a question on it.
  - Conceptual questions may use 1961 terms (previous year, assessment year, section 10, 80C);
    mention the 2025 Act only for facts you are certain of.
  - Add `lawAsOf: "2026-12-01"`.
- **Accounting**: name the standard (AS / Ind AS) when treatment depends on it; avoid treatments that
  differ between AS and Ind AS unless the question says which applies.
- **Labour/industrial relations (Unit 6)**: the four Labour Codes were brought into force in
  November 2025, replacing the earlier labour Acts; avoid questions that depend on the repealed Acts'
  specific provisions, or label them historical.

## Mapping official PYQs to topics

`tools/qbank/pyq-map/pyq-uNN.json` lists the official Commerce Paper II questions (2013–2014, with
official keys) that are already in the app, tagged to unit NN. For **your chapters only**, decide
which topic each belongs to and write `tools/qbank/pyq-map/map-<your-agent-key>.json`:

```json
{ "ugc-2013-12-p2-008-q017": "ugc-p2-008-u04-c02-t02", "…": "…" }
```

Skip questions that belong to chapters you were not assigned. Never edit the official question files.

## When you finish

Report, per topic: easy/medium/hard counts, formats used, any shortfall and why, any facts you were
unsure of and left out, and the number of PYQs you mapped. The gate's final summary line must say
`0 errors`.
