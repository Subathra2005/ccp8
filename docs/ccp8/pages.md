# Complete page and component guide

App.tsx restores the login session and offers separate teacher and student sign-in choices at `http://localhost:5173/`. Teachers open the grading workspace. Students see their private roadmap workspace, worksheets and assessment history. Both roles can sign out.

| State | Contents | Action |
|---|---|---|
| Initial | AI Answer Evaluator navbar, one-key/multiple-sheets heading, Gemini processing/data-sharing guidance, key uploader | Upload one TXT, PDF, JPG or PNG and Read answer key |
| Extracting | Disabled uploader, spinner and polled job message | Wait; no cancellation or ETA |
| Review | Draft title/fixed total, question/max/split-up/page table, extraction warnings, editable scheme JSON, marking policy | Correct scheme; checkbox confirms key answers, total, split-ups, diagrams, choices and best-N policy |
| Approving | Disabled review controls | Backend validates and locks rubric |
| Ready | Locked scheme summary, multiple student PDF uploader | Select 1–10 PDFs and Evaluate answer sheets |
| Grading | Disabled controls and current job/sheet message | Poll job; process sequentially |
| Results | One article per filename, score summary, per-question results or independent file error | Upload another batch using the same locked key |
| Error | Alert with server/network/JSON/model validation message | Correct/retry where possible |
| Start different key | Button after draft creation; disabled while loading | Clear current client state and begin again |

## Components

- `FileUpload.tsx`: reusable key or multi-sheet uploader. Accept one .txt key (1 MiB) or PDF/JPG/PNG key (10 MiB) or ≤10 student PDFs (10 MiB each). Clear stored selection on invalid replacement (fixes the former stale-file bug). List filename and size, disable during work.
- `TeacherWorkspace.tsx`: owns draft/editor/approval/results/loading/progress/error state. No storage or router. Scheme edits reset confirmation; server approval is required. Start different key clears client state; server session expires later.
- `ScoreCard.tsx`: total / fixed maximum, percentage and progress, or “Pending review” without a progress bar when null. Gemini model and elapsed seconds are shown. Prominent provisional-result warning when review is required; show all transcription warnings.
- `QuestionResult.tsx`: question marks/status (“Not scored” for null), counted/excluded/pending-choice flag, review badge, explanation, criterion table (awarded/max and why), method assessment, final answer assessment, diagram assessment. Expand source-page transcription and confidence.
- `api.ts`: configurable API base, JSON error handling, queued/running/completed/failed polling every two seconds. No durable browser job recovery after refresh.
- `main.tsx`: React StrictMode mount; Bootstrap and index.css imports.

Global CSS includes pre-wrapped evidence and top-aligned table cells. Tables scroll horizontally inside their own responsive container. Unused starter CSS and artwork have been removed. index.html still provides root div, favicon and entry module. There is no PDF annotation/editor or editable awarded-grade workflow. Worksheets have their own draft editor, approval and separate print-to-PDF views. Grading evidence is displayed as plain text/LaTeX source; worksheet print views render mathematical LaTeX with KaTeX.

The current review editor is JSON plus a readable summary table. Teachers compare it with their original key externally. It does not yet offer a dedicated form editor or embedded PDF viewer. Do not describe this as automatic approval or a polished one-click review flow.

## Topic reports and worksheets

LearningWorksheet.tsx appears per successful sheet: topic evidence table, mistake types, topic selection, create-15 action, asynchronous progress/errors, source/generation counts, question/solution preview, JSON edits, confirmation and approval. Student PDF and Teacher answer key PDF stay disabled until approval; editing clears approval. The PDF buttons open the browser print dialog. The approved worksheet also shows a form for emailing the questions to one student address. The form reports SMTP acceptance or a sending error. Missing curriculum metadata explains how to enable the feature without breaking grading. See [worksheets](worksheets.md).

## Student study tools

Open AI Tutor for general study or select a roadmap for contextual help. Enter sends and Shift+Enter inserts a line break. Close preserves the thread in the same context. Clear resets it. The tutor disappears during tests. The lesson offers printable notes and source-labelled video, notes and PDF matches with direct searches.

After each graded roadmap test, the lesson shows the latest feedback and both mastery scores. Students can enter doubts, choose a test format, style and difficulty, then study revision notes before starting a fresh set. Next lesson and Finish roadmap appear only after both mastery goals are met. Completed lessons retain expandable notes.

Student MCQs show A–D alongside each option. New missed-question reviews include the original choices, selected response and correct response in both the lesson and Results. Previously saved feedback has no recoverable choices. Written tests request self-contained prompts. Detected incomplete ready sets must be prepared again before fullscreen.
