---
name: ccp8-guide
description: Understand and modify Subathra2005/ccp8, the Gemini-only handwritten answer evaluator. Use for TXT keys, teacher approval, PDF batches, marking split-ups, fixed totals, question-ID recovery, APIs, page behavior, setup, debugging, weakness reports, free retrieval, personalised worksheets, teacher and student sign-in, worksheet email and source navigation.
---

# CCP8 project guide

Use [Subathra2005/ccp8](https://github.com/Subathra2005/ccp8). Check the current branch and implementation before editing; do not confuse similarly named CCP repositories.

## Read the relevant reference

- [API contracts](docs/ccp8/api.md): every inbound/outbound endpoint, payload, limit and failure.
- [Pages](docs/ccp8/pages.md): sign-in, the teacher workspace, worksheet review and student workspace.
- [Workflow](docs/ccp8/workflow.md): request lifecycle, configuration, tests and limitations.
- [TXT key and marking policy](docs/ccp8/text-key.md): record format, explicit split-ups and flexible grading rules.
- [Repository map](docs/ccp8/repository-map.md): every tracked file and change navigation.
- [Worksheets](docs/ccp8/worksheets.md): curriculum metadata, topic reports, free retrieval/fallback, review, separate PDFs and student email.
- [CLI trials](docs/ccp8/gemini-trial.md): optional all-question and Q19 diagnostics.
- [README](README.md): runnable Mac setup and teacher instructions.

## Preserve the working design

1. Default to `gemini-4-hydrogen`. The backend and full-sheet CLI accept an explicit `GEMINI_MODEL` of `gemini-3.8-flash`, `gemini-3.6-flash` or `gemini-3.5-flash-lite` for comparison. Each operation uses the configured Gemini model. For grading, send each original handwritten PDF and the immutable teacher-approved rubric in one request; worksheet gaps use a separate optional text-only request. Do not reintroduce an OCR/transcription pipeline or a local-model fallback. Use `backend/lib/gemini.cjs` for shared web/CLI transport, runtime validation and scoring; use `geminiService.ts` for the web adapter.
2. Parse structured UTF-8 TXT keys locally. Require teacher approval after edits to answers, maxima, criteria and choices. Never reparse the original key during grading and thereby lose approved edits.
3. Keep `GEMINI_API_KEY` only in backend `.env`. Do not log it, expose it in frontend variables, request it in chat, or commit student documents/results. Use `store:false` without claiming that it disables all provider processing. Explain that API quota/billing belongs to the selected key's project.
4. Lock all maxima to the key. Validate finite bounded criterion awards and compute question/paper sums in code. Preserve fractional marks. Do not rescale the denominator or trust a model total.
5. Constrain model question IDs to the rubric. Normalize only unambiguous plain numeric formatting (`Q19` / `19`). During model-result ID recovery, never merge subparts or OR alternatives (TXT parsing separately groups explicit subpart records into criteria). Leave duplicates unscored, report unknown IDs, preserve valid assessments and withhold the paper total on any unresolved mapping.
6. Keep unreadable, missing, ambiguous or review-required question/criterion marks null. Only genuinely unanswered work earns zero for absence. Withhold total and percentage until every assessment is resolved. Present “Not scored” and “Pending review”; never display null as zero.
7. Support disjoint equal-mark best-N choices with stable key-order ties. Require teacher acceptance. Reject nested, overlapping or unequal alternatives. Do not choose among unresolved alternatives.
8. Preserve explicit split-ups and the approved flexible policy: accept valid alternate methods and correctly filled Venn diagrams; require working where appropriate; award partial credit according to where an error occurred; avoid double-crediting formulas or repeatedly penalizing follow-through. A valid complete uncrossed-out solution may earn full credit despite a later redundant copying slip.
9. Process sheets sequentially in the global queue. Do not retry model calls automatically. Quota/auth/billing/access errors and timeouts stop remaining requests while retaining completed results. Keep invalid PDFs as independent per-file failures.
10. Preserve worksheet privacy and separation: aggregate only valid counted assessed evidence, never diagnose weakness from absence/unreadability. Use locked lesson/subtopic mappings. Search official board catalogues using the approved curriculum and cite paper, page and question number. Generate 15 slots, use one Gemini call only for missing questions/answers, retain source attribution and teacher review. Keep retrieved wording in the server-owned question and ask Gemini to leave its question field empty for answer-only tasks. Flag unexpected rewording so the teacher checks the generated solution against the original. Do not change grading totals. Print student and teacher documents separately; exclude all solutions from student markup.
11. Use email-verified registration and SQLite accounts, with legacy AUTH_ACCOUNTS imported on startup. Persist teacher uploads, marking schemes, results, worksheets, jobs and confirmed sends in the owner-scoped SQLite archive. Require teacher authorization at every scheme, grading, job and worksheet endpoint. Scope marking sessions, worksheet operations and job reads to the signed-in teacher. Student routes use requireStudent, server-derived email and persistent studentStore records. Preserve the six-roadmap cap, ordered MCQ and summative assessments, four-hour per-roadmap lock, worksheet ownership and result history.
12. Send the current approved worksheet to one validated student address through backend SMTP. Use server-stored questions, marks and source attribution. Preview worksheet edits with formatted mathematics before approval. Attach the approved student PDF to every worksheet email. Render supported equations as embedded PNGs in the HTML email and provide a plain-text alternative. Omit answers, marking guidance, grading results and upload filenames. Require the current approval ID and keep SMTP credentials backend-only. Preserve both PDF print actions.
13. Keep backend/frontend evaluation types aligned. Update these references after behavior changes. Run backend tests and frontend tests/build/lint; distinguish mocked checks from live accuracy/speed observations.

## Architecture and boundaries

Use React/TypeScript/Vite/Bootstrap, Express/TypeScript/Multer, native fetch and Poppler `pdfinfo` only for PDF validation. Accounts and session tokens use SQLite. HttpOnly cookies expire after eight hours. The SQLite archive retains teacher uploads, jobs and grading records. Keep Node 22.13+ compatibility.

Trace TXT upload → parser → editable draft → approval/lock → original PDF + locked rubric → strict result validation and code scoring → nullable web results. A complete model response is still a proposed grade, not proof of handwriting or mathematical correctness. The user's 76.5-second full-sheet trial is a single observation, not a latency guarantee.
