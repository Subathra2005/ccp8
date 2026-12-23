# HTTP contracts

The frontend defaults to same-origin `/api`. All grading and worksheet routes require a teacher cookie. Session and job IDs are scoped to the teacher that created them.

## Authentication and teacher routes

| Method | Path | Request | Response |
|---|---|---|---|
| GET | `/api/health` | None | 200 `{success:true,message,provider,model}`; process check only |
| POST | `/api/auth/signup` | Email, password, role and optional code | Request verification, then submit the code to register |
| GET | `/api/teacher/history` | Teacher cookie | Saved keys with IDs, titles and timestamps |
| GET | `/api/teacher/history/:id` | Scheme ID | Draft, locked rubric, results, documents, worksheets and deliveries |
| GET | `/api/teacher/documents/:id` | Document ID | Original upload as an attachment |
| POST | `/api/teacher/history/:id/evaluations/:evaluationId/marks` | One question and its awards | Updated FinalEvaluation |
| POST | `/api/auth/login` | JSON `{email,password,role}` | 200 `{account:{email,role}}` and HttpOnly cookie |
| GET | `/api/auth/session` | Session cookie if signed in | 200 `{account}`, with null when signed out |
| POST | `/api/auth/logout` | Session cookie if signed in | 200 `{account:null}` and cookie cleared |
| POST | `/api/schemes/extract` | Multipart single `answerKey` TXT (1 MiB) or PDF/JPG/PNG (10 MiB) | 202 `{success:true,jobId}` |
| GET | `/api/jobs/:id` | Job UUID | 200 `{success:true,id,status,message,data?,expires}`; 404 if unavailable |
| POST | `/api/schemes/:id/approve` | JSON `{rubric,confirmed:true}` | 200 `{success:true,sessionId,rubric}` |
| POST | `/api/evaluate` | Multipart `sessionId` and 1–10 `answerSheets` PDFs | 202 `{success:true,jobId}` |
| POST | `/api/schemes/:id/worksheets` | JSON `{evaluationId,topicIds}` | 202 `{success:true,jobId}`; poll for `{worksheet}` |
| POST | `/api/schemes/:id/worksheets/:worksheetId/approve` | JSON `{questions,confirmed:true}` | Reviewed worksheet JSON |
| POST | `/api/schemes/:id/worksheets/:worksheetId/email` | JSON `{recipient,reviewId}` | 200 `{success:true}` after SMTP accepts the worksheet |
| GET (outbound) | Official board catalogues and linked papers | Class/subject selection and local PDF extraction | Cited questions |
| POST (outbound, default) | `https://generativelanguage.googleapis.com/v1beta/interactions` | PDF plus locked rubric for grading; text tasks for worksheet gaps; JSON schema | Completed structured assessment |

## Correct a graded question

Submit the current sheet revision (zero if absent), exact question number and every criterion once. For a whole question use its single criterion.

```json
{"revision":0,"questionNumber":"3","marks":[{"id":"a","mark":2},{"id":"b","mark":1.5}]}
```

Use numeric awards from zero through each approved maximum with at most four decimal places. A successful response includes an incremented revision, originalMarks on changed parts (null for previously unscored work), recalculated selections, total, percentage and learningReport. AI reasons remain historical. No additional Gemini call occurs.

Invalid awards, IDs and extra fields including totalMarks return 400. Missing login returns 401, student access 403, unavailable or foreign work 404, and a busy session or stale revision 409. Reload saved work before retrying a conflict.

## Authentication

The configured account role must match the selected sign-in. Invalid credentials return 401 and repeated failures return 429. The browser includes cookies on API calls. Cookies expire after eight hours and persist across server restarts. Protected routes return 401 without a valid session and 403 for a student. A different teacher's job returns 404. POST requests with a browser Origin must match FRONTEND_ORIGIN.

## Upload and transport

Keys accept .txt filenames with a 1 MiB server limit and UTF-8/content validation. Students use PDF MIME. Multer writes temporary files to the OS temp directory and limits each file to 10 MiB, limits ten files, two text fields, and 1 KiB per multipart field. Poppler subsequently checks PDF bytes (`%PDF-`) and 1–30 pages. Frontend and Gemini transport enforce the same 10 MiB limit. Upload size errors are 413; other Multer rejections are 400. Original uploads persist in SQLite. Temporary files are removed after processing.

Backend JSON body limit is 512 KiB. Allow frontend origin via FRONTEND_ORIGIN (default `http://localhost:5173`). Frontend API base is VITE_API_BASE_URL (default `/api`, forwarded by Vite during development). Let the multipart sender set Content-Type/boundary.

## Job lifecycle

`status` is queued, running, completed or failed. Poll every two seconds. `message` describes the current stage/sheet. Teacher grading and worksheet generation go through one process-wide sequential queue, with at most five pending/running jobs. SQLite retains completed jobs. Jobs interrupted by a restart report a failure.

Completed extraction `data`:

```json
{
  "sessionId": "uuid",
  "rubric": {"title":"Exam","totalMarks":40,"instructions":"...","questions":[],"choiceGroups":[]},
  "warnings": ["Resolve ambiguous marks before approval"]
}
```

This abbreviated example shows the envelope, not an approvable rubric: questions cannot be empty. Failed jobs expose the error in message; HTTP GET remains 200 because the job was retrieved successfully.

## Marking-scheme schema

| Field | Meaning |
|---|---|
| `title`, `instructions` | Strings; preserve exam instructions and choice policy |
| `totalMarks` | Positive finite paper maximum from teacher key |
| `questions` | 1–200 unique question ids |
| `questions[].id` | String matching main student label, e.g. `20`; use `20.A`/`20.B` for whole OR alternatives under number 20 |
| `question`, `expectedAnswer` | Question wording if available; non-empty expected answer including working |
| `maximumMarks` | Positive finite per-question maximum |
| `criteria` | Non-empty `{id,description,maximumMarks}` list with unique ids, non-empty descriptions, maxima summing exactly to question maximum (within numeric tolerance) |
| `keyPages` | Empty array for TXT; legacy PDF references are not used |
| `diagramRequired` | Boolean |
| `choiceGroups` | `{id,questionIds,choose}` list; unique ids, known disjoint question ids, equal maxima, 1 ≤ choose < alternatives |

Required question maxima plus choose-counted alternatives must sum to totalMarks. No automatic normalisation or rescaling. Each maximum ≤ 10,000; scheme JSON ≤ 100,000 characters. Approval validates again with a key page count of zero because the reference is TXT; keyPages must be empty. Approval requires confirmed=true and cannot replace an already approved rubric. A busy session returns 409 on approval; other approval validation failures return 400. Teacher must resolve compound/nested/unequal choices into supported alternatives first.

## Student batch response

Completed batch `data` is `{results: SheetResult[], rubric}`. A SheetResult is either `{filename,success:true,data:FinalEvaluation}` or `{filename,success:false,message}`. Every accepted file gets its own outcome; invalid PDF contents can fail one file without failing the batch.

FinalEvaluation:

- `totalMarks`: backend sum of counted criterion awards, or null when Gemini assessments are unresolved.
- `maximumMarks`: immutable approved rubric.totalMarks.
- `percentage`: ratio rounded to two decimals, or null.
- Gemini adds `provider`, `model`, `elapsedSeconds`, `usage` (provider token metadata).
- `manualReviewRequired`, `warnings`, `questions`.

Each question returns questionNumber (string), maximumMarks, obtainedMarks, status (`correct|partial|incorrect|unreadable|unanswered|not_evaluated`), confidence, studentAnswer, reason, methodAssessment, finalAnswerAssessment, diagramAssessment, criteria, sourcePages, counted and manualReviewRequired. Criteria include id, description, approved maximumMarks, obtainedMarks and a specific reason. Excluded choices remain visible with counted=false. Gemini question/criterion `obtainedMarks` can be null. Missing assessments are `not_evaluated`; unreadable/review-required results remain unscored. `counted` is null for unresolved choice selection. Any unresolved question withholds the total.

## Outbound Gemini contract (default)

Gemini only; backend-only `GEMINI_API_KEY`. `POST https://generativelanguage.googleapis.com/v1beta/interactions`, headers `x-goog-api-key` and `Api-Revision: 2026-05-20`. Native fetch sends the configured model (`gemini-4-hydrogen` by default, with `gemini-3.8-flash`, `gemini-3.6-flash` and `gemini-3.5-flash-lite` as opt-in `GEMINI_MODEL` values), `store:false`, base64 PDF `document` input and text containing the immutable approved rubric. Structured `response_format` supplies JSON schema; `generation_config.max_output_tokens=24576`. Timeout: 600 seconds. No automatic retries or provider fallback. Worksheet retrieval-to-Gemini gap generation is a separate teacher-triggered workflow.

Shared `backend/lib/gemini.cjs` powers the CLI and web adapter. It accepts only completed JSON, exact criterion IDs, bounded finite marks and valid source pages. The response schema enumerates approved question IDs. Unambiguous plain-number formatting such as Q19/19 is normalized; subparts and OR labels are never flattened. Duplicate questions remain unscored, unknown labels are reported in warnings, and either condition withholds the total while retaining other valid assessments. Missing questions are unscored. Code supplies maxima, sums and best-N choice selection. Error messages redact keys. HTTP 401/402/403/404/429 and timeouts stop the remaining batch; other per-sheet failures preserve independent processing. Missing API key fails before queueing. Health reports configuration, not credentials or verified provider access.

## Other failures

Missing uploads, missing/unapproved/busy sessions, malformed PDFs, missing Poppler and queue rejection produce a JSON error envelope `{success:false,message}` (usually 400 in controllers). Grading job-level model failures fail a sheet or return unscored questions when evidence is unresolved. Global unexpected errors return 500. Successful extraction does not imply approval, and process health does not check Poppler/Gemini availability.


## Learning and worksheets

Rubric metadata optionally includes subject, classLevel, board, syllabus, language and lessons; criteria/questions may carry lesson/subtopic. Each successful web evaluation adds evaluationId and learningReport, while criterion awards may add mistakeType and learningNote. Reports only aggregate valid counted assessed evidence. See [worksheet contracts](worksheets.md) for schemas, source limits, approval, provenance and local PDF printing.

## Student study tools

- GET /api/student/:id/resources returns requested groups with kind, search URL and ranked links. The chapter flag identifies curated references when no live lesson matches survive. The unavailable flag indicates both providers failed. An empty links array with unavailable false means no close matches.
- POST /api/student/tutor accepts a question (1–1500 characters), optional history (up to four question/answer pairs, answers up to 4000 characters), and optional roadId plus current index. Returns { answer }. Only the signed-in student's available current lesson can supply context. Active tests block general and lesson chat before and after generation (400). Concurrent chat requests for one account return 409. Never send test items or keys to the tutor.

- GET /api/student includes video and chapterVideos per roadmap so chapter links can appear independently of external searches. POST /api/student/:id/video-preference saves video as None, Multiple short videos or One long video. This requires an open, unlocked roadmap and no active test.
- When YOUTUBE_API_KEY is configured, video lookup first queries YouTube Data API v3 search.list. The optional youtube field on the video group is matched, empty or unavailable. Web searches remain available on errors and empty matches.

## Lesson assessment and progression

POST /api/student/:id/prepare takes index, optional doubts and, after grading, reviewId and feedback (easy, right, hard). The server chooses the skill, format and difficulty. Easy advances a practice level immediately. Right requires 8/10 to move on. Hard repeats with support. Only the final level is written. Keys stay server-side.

POST /api/student/:id/advance takes index, reviewId, optional doubts and feedback. Use right or easy after passing the written test, or scope to finish within syllabus without changing scores. Stale reviews, pending tests and locked lessons cannot advance.

## Student workspace routes

All paths below start with /api/student and use the signed-in student's account.

| Method | Path | Purpose |
|---|---|---|
| GET | / | Active roadmaps, worksheets and results |
| POST | /roadmaps | Plan a topic using the learner's preferences |
| POST | /:id/extend | Expand an eligible limits-only plan while preserving progress |
| POST | /:id/video-preference | Update video preferences |
| POST | /:id/start | Start a prepared test without returning the key |
| POST | /:id/heartbeat or /:id/violate | Maintain the active test or report interruption |
| POST | /:id/submit or /:id/grade | Submit answers or grade a submitted test |
| POST | /:id/archive | Archive a roadmap |
| GET | /worksheets/:id/pdf | Download the approved student copy |
| POST | /worksheets/:id/upload | Submit the completed PDF in multipart field answers |
