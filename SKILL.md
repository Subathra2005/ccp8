---
name: ccp8-guide
description: Understand and modify Subathra2005/ccp8, the Gemini-only handwritten answer evaluator. Use for TXT keys, teacher approval, PDF batches, marking split-ups, teacher corrections, derived totals, question-ID recovery, APIs, page behavior, setup, debugging, weakness reports, free retrieval, personalised worksheets, teacher and student sign-in, worksheet email and source navigation.
---

# CCP8 project guide

Use [Subathra2005/ccp8](https://github.com/Subathra2005/ccp8). Check the current branch and implementation before editing; do not confuse similarly named CCP repositories.

## Read the relevant reference

- [API contracts](docs/ccp8/api.md): request shapes, limits and failures.
- [Pages](docs/ccp8/pages.md): sign-in, the teacher workspace, worksheet review and student workspace.
- [Workflow](docs/ccp8/workflow.md): request lifecycle, configuration, tests and limitations.
- [TXT key and marking policy](docs/ccp8/text-key.md): record format, explicit split-ups and flexible grading rules.
- [Repository map](docs/ccp8/repository-map.md): main source files by task.
- [Worksheets](docs/ccp8/worksheets.md): curriculum metadata, topic reports, free retrieval/fallback, review, separate PDFs and student email.
- [CLI trials](docs/ccp8/gemini-trial.md): optional all-question and Q19 diagnostics.
- [README](README.md): runnable Mac setup and teacher instructions.

## Preserve the working design

1. Default to `gemini-4-hydrogen`. The backend and full-sheet CLI accept an explicit `GEMINI_MODEL` of `gemini-3.8-flash`, `gemini-3.6-flash` or `gemini-3.5-flash-lite` for comparison. Each operation uses the configured Gemini model. For grading, send each original handwritten PDF and the immutable teacher-approved rubric in one request; worksheet gaps use a separate optional text-only request. Do not reintroduce an OCR/transcription pipeline or a local-model fallback. Use `backend/lib/gemini.cjs` for shared web/CLI transport, runtime validation and scoring; use `geminiService.ts` for the web adapter.
2. Parse structured UTF-8 TXT keys locally. Convert PDF and handwritten photo keys with keyImport.ts using Gemini before the same validation. Require teacher approval after edits to answers, maxima, criteria and choices. Never reparse the original key during grading and thereby lose approved edits.
3. Keep `GEMINI_API_KEY` only in backend `.env`. Do not log it, expose it in frontend variables, request it in chat, or commit student documents/results. Use `store:false` without claiming that it disables all provider processing. Explain that API quota/billing belongs to the selected key's project.
4. Lock all maxima to the key. Validate finite bounded criterion awards and compute question/paper sums in code. Preserve fractional marks. Do not rescale the denominator or trust a model total.
5. Constrain model question IDs to the rubric. Normalize only unambiguous plain numeric formatting (`Q19` / `19`). During model-result ID recovery, never merge subparts or OR alternatives (TXT parsing separately groups explicit subpart records into criteria). Leave duplicates unscored, report unknown IDs, preserve valid assessments and withhold the paper total on any unresolved mapping.
6. Keep unreadable, missing, ambiguous or review-required question/criterion marks null. Only genuinely unanswered work earns zero for absence. Withhold total and percentage until every assessment is resolved. Present “Not scored” and “Pending review”; never display null as zero.
7. Support disjoint equal-mark best-N choices with stable key-order ties. Require teacher acceptance. Reject nested, overlapping or unequal alternatives. Do not choose among unresolved alternatives.
8. Preserve explicit split-ups and the approved flexible policy: accept valid alternate methods and correctly filled Venn diagrams; require working where appropriate; award partial credit according to where an error occurred; avoid double-crediting formulas or repeatedly penalizing follow-through. A valid complete uncrossed-out solution may earn full credit despite a later redundant copying slip.
9. Process sheets sequentially in the global queue. Do not retry model calls automatically. Quota/auth/billing/access errors and timeouts stop remaining requests while retaining completed results. Keep invalid PDFs as independent per-file failures.
10. Preserve worksheet privacy and separation: aggregate only valid counted assessed evidence, never diagnose weakness from absence/unreadability. Use locked lesson/subtopic mappings. Search official board catalogues using the approved curriculum and cite paper, page and question number. Generate 15 slots, use one Gemini call only for missing questions/answers, retain source attribution and teacher review. Keep retrieved wording in the server-owned question and ask Gemini to leave its question field empty for answer-only tasks. Flag unexpected rewording so the teacher checks the generated solution against the original. Do not change grading totals. Print student and teacher documents separately; exclude all solutions from student markup.
11. Use email-verified registration and SQLite accounts, with legacy AUTH_ACCOUNTS imported on startup. Persist teacher uploads, marking schemes, results, worksheets, jobs and confirmed sends in the owner-scoped SQLite archive. Require teacher authorization at every scheme, grading, job and worksheet endpoint. Scope marking sessions, worksheet operations and job reads to the signed-in teacher. Student routes use requireStudent, server-derived email and persistent studentStore records. Preserve the six-roadmap cap, student-directed mastery checks, four-hour per-roadmap lock, worksheet ownership and result history.
12. Send the current approved worksheet to one validated student address through backend SMTP. Use server-stored questions, marks and source attribution. Preview worksheet edits with formatted mathematics before approval. Attach the approved student PDF to every worksheet email. Render supported equations as embedded PNGs in the HTML email and provide a plain-text alternative. Omit answers, marking guidance, grading results and upload filenames. Require the current approval ID and keep SMTP credentials backend-only. Preserve both PDF print actions.
13. Keep backend/frontend evaluation types aligned. Update these references after behavior changes. Run backend tests and frontend tests/build/lint; distinguish mocked checks from live accuracy/speed observations.

## Architecture and boundaries

Use React/TypeScript/Vite/Bootstrap, Express/TypeScript/Multer, native fetch and Poppler `pdfinfo` only for PDF validation. Accounts and session tokens use SQLite. HttpOnly cookies expire after eight hours. The SQLite archive retains teacher uploads, jobs and grading records. Keep Node 22.13+ compatibility.

## Teacher corrections

Follow the approved rubric from key import through evaluation and review. The teacher can save the complete set of criterion awards for one question. A single criterion represents a whole unsplit question. Validate ownership, sheet revision, IDs and bounds. Never accept paper totals, percentages, choice flags or maxima from the browser. Preserve original AI marks and explanations.

Use scorePaper for choice ranking and totals, then refresh learning evidence. Persist the scheme and batch together. A teacher can resolve unscored parts after checking the original. Other unresolved questions and unmatched IDs still withhold the total. Existing worksheets and sent copies retain their contents.

## Run CCP8 on another laptop

Install Git, Node.js 22.13 or later with npm, Poppler (both pdfinfo and pdftotext), and unzip. On a Mac with Homebrew use `brew install poppler`. On Ubuntu or Debian use `sudo apt install poppler-utils unzip`. On Windows, both Poppler executables and unzip must be on PATH, or run both servers inside WSL with the Linux prerequisites. SQLite is included with the supported Node runtime.

Clone the project and run these commands from the repository root. A private repository requires GitHub access for the person cloning it.

```sh
git clone --branch main https://github.com/Subathra2005/ccp8.git
cd ccp8
npm --prefix backend ci
npm --prefix frontend ci
cp backend/.env.example backend/.env
```

Edit the new backend/.env locally. Supply GEMINI_API_KEY for grading and learning plans. Set GEMINI_MODEL to a model supported by CCP8 and available to the key, for example gemini-3.5-flash-lite. For Gmail SMTP, use smtp.gmail.com, port 587, the sender's email as SMTP_USER and SMTP_FROM, and their Google app password without spaces as SMTP_PASSWORD. Email registration codes and worksheet delivery use these settings. AUTH_ACCOUNTS='[]' allows a fresh install to use verified sign-up. For preconfigured accounts follow the password-hash instructions in README.md. Keep AUTH_COOKIE_SECURE=false for local HTTP.

Open two terminals in the repository root. Run `npm --prefix backend run dev` in the first and `npm --prefix frontend run dev` in the second. Visit the local URL printed by Vite, normally http://localhost:5173. Select a role, choose Create an account, and verify the emailed code. Use separate email addresses for teacher and student accounts.

If the shell prompt already shows backend or frontend, use `npm run dev` in that folder. An error containing backend/backend/package.json means the backend prefix was applied twice. For an existing Node 22.12.0 installation on macOS or Linux, launch the backend from its directory with `NODE_OPTIONS=--experimental-sqlite npm run dev`. Prefer the supported version for a new installation. For a sign-in connection error, open http://localhost:5001/api/health, check the backend terminal, and use VITE_API_BASE_URL=/api in an existing frontend/.env. Restart both servers after configuration changes.

## Workflows and persistence

- Teachers upload a structured TXT, PDF, PNG or JPEG key, approve the rubric, grade student PDFs, inspect marks and select practice topics. The worksheet searches CBSE, NCERT or Tamil Nadu sources according to the approved curriculum. Review formatted questions and solutions before approving. The email attaches the student PDF. Saved teacher work reopens submitted keys, uploads, evaluated batches, worksheets and delivery records.
- Students receive worksheets addressed to their sign-in email, can download the PDF, upload completed work for grading, and inspect Results. A roadmap uses their topic, starting knowledge, language, daily minutes, video preference, and notes/PDF preferences. Search uses a lesson-specific phrase for new roadmaps and the lesson title for older ones. For direct video matching, optionally enable YouTube Data API v3 in Google Cloud, create a key restricted to this API, set YOUTUBE_API_KEY in backend/.env and restart the backend. Search uses API quota and sends topic, lesson keywords and language. No YouTube credentials are needed for the built-in chapter links or external search buttons. Set the video preference on an existing roadmap to change it, including turning videos back on. With no key or no usable YouTube hits, DuckDuckGo receives the topic, lesson keywords and language. When no usable matches survive title, snippet and URL filtering, the backend tries a shorter Bing RSS search. Direct Google and YouTube searches are available. CBSE Class 12 differentiation has chapter references in chapterResources.ts for gaps. These are labelled separately and may differ in language or duration. Refresh links reruns retrieval. Language and video length are preferences. The app does not inspect complete external files or videos. Use Print / Save notes as PDF for a copy of the lesson itself.
- AI Tutor supports general questions and help with the selected lesson. Each send uses a separate Gemini request with the question, up to four previous exchanges and optional lesson context. Avoid private information. Chat is held in the browser component and resets on context change or reload. Block tutor requests account-wide during active MCQ and summative tests, including replies still in flight.
- Each student can have six active roadmaps. New lessons start with concepts, then 2–7 ordered applied skills and a written summative test. Each round includes notes and ten questions. After grading, Too easy advances one practice level, Just right advances at 8/10, and Too difficult repeats with scaffolding. Written completion requires 8/10. Outside my syllabus closes this lesson as Within syllabus without changing marks. Earlier plans use fallback levels.
- The test requests fullscreen before showing questions. Hiding the tab, leaving fullscreen, or a heartbeat gap beyond 90 seconds interrupts the attempt. The server locks that roadmap for four hours and records the interruption. Browser supervision cannot block operating-system shortcuts.
- Starting the backend from its package directory stores data at backend/student-data/workspace.sqlite. STUDENT_DB can select another persistent path. A fresh clone creates a separate database. Keep database files, uploads, SMTP credentials and API keys private. For an authorized migration, stop the backend before copying the database and any SQLite sidecar files.
- Verify a release from the root using `npm --prefix backend test`, `npm --prefix frontend test`, `npm --prefix frontend run lint` and `npm --prefix frontend run build`. The automated suite uses mocked external services for integration checks. For a live setup check, register a test account and deliver an approved worksheet to an inbox you control.

Keep question formats separate in studentLearning.ts. MCQs require four distinct options and a matching key. Store the full missed question with its options and selected and correct answers after grading. Written prompts must stand alone. Reject missing statements and unexpected written-test options before storing a set. Use needsReplacement for previously prepared incomplete tests. Never return keys with the start response.

## Roadmap coverage and equations

Keep prerequisite practice inside its lesson. Broad differentiation requests use six named fields, from limits to applications of derivatives. POST /api/student/:id/extend can add the five derivative lessons to an eligible limits-only plan when unlocked and without a pending test. Preserve all completed steps, current progress and results. For equation display use mathHtml with paired TeX delimiters before bare-expression detection.
