# CCP8 — handwritten answer evaluator

Upload one structured UTF-8 TXT answer key, review its directly parsed marking scheme, and evaluate up to ten handwritten student PDFs against the same approved scheme. Results include each question's criteria/subpart marks, why credit was awarded or deducted, method/final-answer/diagram assessments, and a fixed-total summary.

## Run on a MacBook Air M1 (8 GB)

Install Node 22.12+ and Poppler (`brew install poppler`). Gemini is the only evaluation provider.

From the repository root:

```bash
cd backend
npm ci
# Only if .env does not already exist:
cp -n .env.example .env
npm run dev
```

Before starting, put these settings in `backend/.env` using your editor. Keep your existing private key; never paste it into chat or frontend code:

```dotenv
GEMINI_API_KEY=your_actual_key
```

In a second terminal, from the repository root:

```bash
cd frontend
npm ci
npm run dev
```

Open `http://localhost:5173`. Backend defaults to `http://localhost:5001`. Restart the backend after editing `.env`. See each package's `.env.example` for port/origin overrides.

Gemini receives the original student PDF plus the teacher-approved rubric in one request per sheet, using `gemini-4-hydrogen`. No preliminary OCR pipeline is used. The TXT key is parsed locally without a model.

The user's full-sheet CLI trial returned 24 assessments in 76.5 seconds. This is one observed run, not a guaranteed latency or accuracy benchmark. Your API project's quota/billing applies. `store:false` disables interaction history, not all provider data processing.

## Create teacher and student accounts

CCP8 reads its account list from `backend/.env`. Generate a salted password hash for each account. From a terminal with Node installed, run:

```bash
printf 'Account password: '
IFS= read -rs ccp8_password
printf '\n'
printf '%s' "$ccp8_password" | node -e 'const {randomBytes,scryptSync}=require("node:crypto"); const salt=randomBytes(16); const password=require("node:fs").readFileSync(0); if(!password.length) process.exit(1); console.log(salt.toString("hex")+":"+scryptSync(password,salt,64).toString("hex"));'
unset ccp8_password
```

Add the email, role and output hash for each account on one line in your private backend configuration. Use a separate password for each account and replace both placeholders below.

```dotenv
AUTH_ACCOUNTS='[{"email":"teacher@example.com","role":"teacher","passwordHash":"REPLACE_WITH_TEACHER_HASH"},{"email":"student@example.com","role":"student","passwordHash":"REPLACE_WITH_STUDENT_HASH"}]'
```

Restart the backend and choose **Sign in as teacher** or **Sign in as student**. Grading and worksheet tools are available to teachers. Student accounts open a placeholder. For HTTPS use `AUTH_COOKIE_SECURE=true`, serve the frontend and API on the same site, and set `FRONTEND_ORIGIN` to the exact frontend origin. Keep `localhost` consistent in both URLs during local development.

## Enable worksheet email

Configure an authenticated SMTP account in `backend/.env` and restart the backend:

```dotenv
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=your_smtp_username
SMTP_PASSWORD=your_smtp_password
SMTP_FROM=worksheets@example.com
```

Use a sender address permitted by your mail provider. Port 587 requires STARTTLS. Port 465 uses TLS from connection start. After approving a worksheet, enter the student's email address under **Email worksheet** and choose **Send worksheet**. The message includes all 15 practice questions, marks and any source credits as text in the email body. It excludes solutions, marking guidance and grading results. The student can receive the worksheet at any valid email address, including an address without a CCP8 account. For a print layout with rendered formulas, use **Student PDF**.

## Teacher workflow

1. Upload the structured TXT key (UTF-8, up to 1 MiB). See [TXT format](docs/ccp8/text-key.md). No model or Poppler call is made to prepare the key.
2. Review the draft's expected answers, question/criterion marks, page references, diagrams, and choice rules against the original TXT. The editable JSON allows correction of key content; this review is essential.
3. Correct missing or conflicting marks. The sum of criterion maxima must equal each question maximum. The paper maximum must equal required question maxima plus the permitted internal choices. The server rejects inconsistent totals instead of guessing or rescaling.
4. Confirm and lock the scheme. It stays immutable for that session. To revise it, start with the key again.
5. Upload 1–10 student PDFs for the same scheme. Students are processed sequentially. A failed sheet does not discard successful sheets. Keep the tab open while polling; the status describes the current stage/sheet, not a precise ETA.
6. Read each question's mark split-up and explanations, then the total. Check flagged, unreadable and unmatched answers before finalising. With Gemini, unresolved questions have null marks and the paper total/percentage is withheld, not counted as zero. Confirmed unanswered work may receive zero.

### Marking split-ups and choices

A question contains `criteria`: separately marked subparts or method/final/diagram steps. Use the key's exact split-ups. If the key specifies only a total, one criterion may cover the whole answer and the evaluator can award partial credit with reasons. Correct alternative methods are accepted after checking the reasoning, rather than requiring the key's exact steps.

Use a `choiceGroups` entry such as `{"id":"or20","questionIds":["20.A","20.B"],"choose":1}` for internal OR alternatives sharing a question number. The underlying student question label remains `20`. Use whole, equal-mark alternatives; `choose: 2` supports answer-any-two groups. The best permitted N scores count; ties use key order. All assessed alternatives remain visible, with excluded ones marked not counted. Teachers explicitly approve this selection policy. Other selection policies, unequal-mark alternatives and nested/overlapping choices must be resolved into independent complete equal-mark alternatives before approval; they are not silently interpreted.

### Limits and retention

- Per file: PDF MIME and `%PDF-` header checks, Poppler parsing, 10 MiB, 1–30 pages. Password-protected/unreadable PDFs fail with a message. Upload limits also apply on the server.
- Gemini uses a 10-minute timeout and a 24,576 output-token cap. No automatic retries or provider fallback. Truncated/invalid responses fail explicitly. Quota/auth/billing/model-access errors stop remaining sheets in the batch; completed results are preserved. Check usage before manually retrying a timeout.
- Jobs and approved schemes live in memory. Restarting the backend loses them; there is no durable student history or resume-after-refresh UI.
- Uploaded keys remain in an OS temporary directory for the session. Idle sessions/results expire after two hours. Student PDFs are removed after processing. Abnormal process termination can leave OS temporary files; these are not a durable storage feature.
- Teacher marking sessions and jobs are scoped to the account that created them. Sign-in lasts up to eight hours. Restarting the backend signs everyone out.

## Checks

```bash
cd backend
npm test
cd ../frontend
npm test
npm run build
npm run lint
```

Tests use a controlled Gemini HTTP stub and real Poppler validation to verify original PDF transport, scheme approval, fixed scoring, choices, invalid uploads and batch failures. They do not measure model handwriting or mathematics accuracy. No teacher/student PDF is committed. The backend build removes stale compiled files before compiling.

## Agent and API documentation

Read [SKILL.md](SKILL.md) and [docs/ccp8](docs/ccp8/) before modifying the project. Gemini is the only full-PDF provider. No fixed `answer_key.txt` is read.

See the CLI trial guide for the verified Gemini API references.

## Optional Gemini grading trials

See [the API trial instructions](docs/ccp8/gemini-trial.md) to test direct PDF grading with your own key. The web app now uses the same full-sheet Gemini engine. This separate script reports response time, usage and a reviewable Q19 assessment; it does not automatically retry or change providers.

For all questions, use `node scripts/gemini-all.cjs "/path/Answer sheet.pdf" "/path/Answer key.txt"` from `backend` after building. This reports criterion-level reasons and a key-locked total, withheld when any assessment is unresolved. See the trial instructions above.

## Topic reports and 15-question worksheets

Add SUBJECT, CLASS and BOARD headers and LESSON/SUBTOPIC to each key record (optional SYLLABUS, LANGUAGE and LESSONS). Review these mappings before approval. After evaluation, select topics in the teacher report and choose **Create 15-question worksheet**.

The app searches free, openly licensed Wikibooks material, then uses Gemini only for missing questions or solutions. Coverage is limited and source questions need syllabus review; no paid search API is used. Gemini fallback consumes your project's quota. Review/edit the questions and teacher solutions, approve, then select **Student PDF** or **Teacher answer key PDF** and choose **Save as PDF** in the browser dialog.

See [key example and full worksheet guide](docs/ccp8/worksheets.md). Old keys continue to grade; missing metadata simply disables or limits this feature. Supports arbitrary subjects/classes through supplied curriculum context, not a built-in syllabus catalogue. The frontend also has `npm test` checks for answer-free student print output.
