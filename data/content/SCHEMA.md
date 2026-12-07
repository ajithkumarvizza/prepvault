# Content file schemas (for authors)

All IDs must reference real IDs in data/syllabus/*.json (subjectId, unitId, chapterId, topicId).
Paper-2 subjects in ugc-p2.json have units only (chapters: []), so for those set chapterId and topicId to null.

## Question bank file: data/question-bank/<bank>.json
{
  "bank": "<bank id>",
  "description": "...",
  "questions": [
    {
      "id": "<bank>-0001",                 // unique, stable
      "examId": "ugc-net" | "rbi-grade-b",
      "subjectId": "ugc-p1", "unitId": "...", "chapterId": "...", "topicId": "...",
      "type": "mcq" | "multi" | "assertion-reason" | "match" | "sequence" | "numerical" | "comprehension" | "di",
      "text": "Question text. Use \n for line breaks. For match type put List I / List II in the text as lines.",
      "passageId": "<id>" ,                // only for comprehension/di: questions sharing a passage share this id
      "passage": "Full passage or data table as text (repeat on every question of the set)",
      "options": [ {"id": "A", "text": "..."}, {"id": "B", "text": "..."}, {"id": "C", "text": "..."}, {"id": "D", "text": "..."} ],
      "answer": ["B"],                     // option ids; for "multi" possibly several; for "numerical": {"value": 12.5, "tolerance": 0}
      "explanation": "Why the answer is correct (and why key distractors are wrong).",
      "difficulty": "easy" | "medium" | "hard",
      "tags": ["..."],
      "source": { "type": "ai-generated", "label": "AI-generated practice question", "author": "Claude (AI)", "createdOn": "2026-12-07" },
      "verification": "unreviewed"
    }
  ]
}
Notes: "numerical" has "options": [] . "assertion-reason" / "match" / "sequence" use 4 options exactly like UGC NET style.

## Study material file: data/materials/<subjectId or group>.json
{
  "materials": [
    {
      "id": "mat-<topicId>",
      "examId": "...", "subjectId": "...", "unitId": "...", "chapterId": "...", "topicId": "...",
      "title": "...",
      "summary": "2-3 sentence overview",
      "sections": [ { "heading": "...", "paragraphs": ["...", "..."] } ],
      "definitions": [ { "term": "...", "meaning": "..." } ],
      "keyPoints": ["..."],
      "examples": ["..."],
      "table": { "caption": "...", "headers": ["..."], "rows": [["..."]] } | null,
      "formulas": [ { "name": "...", "expression": "...", "note": "..." } ],
      "examTips": ["exam-oriented points / frequently tested concepts"],
      "revisionNotes": ["one-line quick revision bullets"],
      "references": ["Official documents a student can verify against, e.g. 'NEP 2020 (Ministry of Education)'"],
      "source": { "type": "ai-authored", "author": "Claude (AI)", "reviewStatus": "pending-expert-review", "createdOn": "2026-12-07" }
    }
  ]
}
