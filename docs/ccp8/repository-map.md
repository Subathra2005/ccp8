# CCP8 source map

Start with [setup and teacher instructions](../../README.md). Run commands from the repository root using npm --prefix backend or npm --prefix frontend.

| Task | Source |
|---|---|
| Registration, sessions and storage | backend/src/server.ts, services/authService.ts and services/database.ts under backend/src, frontend/src/App.tsx |
| Key import and approval | backend/src/controllers/evaluationController.ts, backend/src/services/keyImport.ts, textKeyService.ts, backend/src/utils/rubric.ts |
| Grading and calculation | backend/lib/gemini.cjs and gemini.d.cts, backend/src/services/geminiService.ts |
| Teacher corrections | backend/src/routes/teacherHistory.ts, backend/src/services/markReview.ts, jobStore.ts and learningService.ts |
| Review interface | frontend/src/TeacherWorkspace.tsx and frontend/src/components/QuestionResult.tsx, ScoreCard.tsx and LearningWorksheet.tsx |
| Shared data shapes | backend/src/types/evaluation.ts and frontend/src/types/evaluation.ts |
| Worksheet creation and delivery | backend/src/controllers/worksheetController.ts and worksheet services in backend/src/services, frontend/src/components/WorksheetEmail.tsx |
| Student plans, tests and tutor | backend/src/routes/studentRoutes.ts, backend/src/services/studentLearning.ts and studentStore.ts, frontend/src/components/StudentWorkspace.tsx and AiTutor.tsx |
| Lesson resources and maths | backend/src/services/studentResources.ts and chapterResources.ts, frontend/src/utils/worksheetPrint.ts |
| Automated checks | backend/tests, especially mark-review.test.cjs and gemini-integration.test.cjs, and frontend/tests |

## Following a grade change

QuestionResult collects awards for one question. TeacherWorkspace sends them with the sheet revision to the teacher history route. The route loads the teacher-owned session. The review service checks the locked rubric, retains original AI marks, uses scorePaper to rank choices and calculate totals, and rebuilds topic evidence. The job store commits the session and matching batch in SQLite before updating the cache. Recovered evaluations may have no batch.

## References

- [API and request examples](api.md)
- [Teacher and student pages](pages.md)
- [Processing and troubleshooting](workflow.md)
- [Answer key format](text-key.md)
- [Worksheets and email](worksheets.md)
- [Optional grading diagnostics](gemini-trial.md)
