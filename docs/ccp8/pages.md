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

- `FileUpload.tsx`: reusable key or multi-sheet uploader. Accept one .txt key (1 MiB) or PDF/JPG/PNG key (10 MiB) or ≤10 student PDFs (10 MiB each). Clear stored selection on invalid replacement. List filename and size, disable during work.
- `TeacherWorkspace.tsx`: owns draft/editor/approval/results/loading/progress/error state. Scheme edits reset confirmation; server approval is required. Start different key clears client state; archived work remains available.
- `ScoreCard.tsx`: total / fixed maximum, percentage and progress, or “Pending review” without a progress bar when null. Elapsed seconds appear when available. Prominent provisional-result warning when review is required; show all transcription warnings.
- `QuestionResult.tsx`: question marks/status (“Not scored” for null), counted/excluded/pending-choice flag, review badge, explanation, criterion table (awarded/max and why), method assessment, final answer assessment, diagram assessment. Expand source-page transcription and confidence.
- `api.ts`: configurable API base, JSON error handling, queued/running/completed/failed polling every two seconds. No durable browser job recovery after refresh.
- `main.tsx`: React StrictMode mount; Bootstrap and index.css imports.

## Reviewing awards

Open **Saved teacher work** to restore a key, its results, worksheets, deliveries and original documents. On a successful sheet, **Edit marks** opens one input per criterion. **Cancel** leaves the saved result unchanged. **Save marks** submits that question and updates the sheet from the server response. An error keeps the inputs visible. Edited rows retain their AI award and the original explanations are labelled. ScoreCard has no editable total.

Question evidence and worksheet previews render mathematics with KaTeX. The answer-key JSON editor changes the draft rubric before approval. The question editor changes awarded marks after grading.

## Topic reports and worksheets

LearningWorksheet.tsx appears per successful sheet: topic evidence table, mistake types, topic selection, create-15 action, asynchronous progress/errors, source/generation counts, question/solution preview, JSON edits, confirmation and approval. Student PDF and Teacher answer key PDF stay disabled until approval; editing clears approval. The PDF buttons open the browser print dialog. The approved worksheet also shows a form for emailing the questions to one student address. The form reports SMTP acceptance or a sending error. Missing curriculum metadata explains how to enable the feature without breaking grading. See [worksheets](worksheets.md).

## Student study tools

Open AI Tutor for general study or select a roadmap for contextual help. Enter sends and Shift+Enter inserts a line break. Close preserves the thread in the same context. Clear resets it. The tutor disappears during tests. The lesson offers printable notes and source-labelled video, notes and PDF matches with direct searches.

Students progress through concept practice, applied skills and a written summative assessment. Feedback guides the next practice round. A written score of 8/10 completes the lesson. Students can mark material outside their syllabus separately. Broad differentiation plans cover limits through applications of derivatives.

Student MCQs show A–D alongside each option. New missed-question reviews include the original choices, selected response and correct response in both the lesson and Results. Previously saved feedback has no recoverable choices. Written tests request self-contained prompts. Detected incomplete ready sets must be prepared again before fullscreen.
