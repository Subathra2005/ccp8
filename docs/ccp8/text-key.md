# Structured TXT answer keys

Key upload accepts UTF-8 `.txt`, at most 1 MiB. PDF (up to 30 pages), JPG and PNG keys up to 10 MiB go to Gemini for conversion into the same structured TXT. Download the conversion before edits. Check every symbol and split before approval. See the [sample](../../frontend/public/CCP8-Answer-Key.txt) and [template](../../frontend/public/CCP8-Teacher-Template.txt). Student uploads remain handwritten PDFs. The existing `/api/schemes/extract` job envelope and approval endpoint are retained.

Example:

```text
Mathematics
TOTAL_MARKS: 3
RECORD_COUNT: 1
INTERNAL_CHOICES: none
BEGIN_RECORD: Q01
QUESTION_NUMBER: 1
SUBPART: none
MARKS: 3
QUESTION: Find the domain and range of sqrt(9-x²).
ANSWER: Domain [-3,3]; range [0,3].
MARKING_CRITERIA: [{"id":"domain","description":"Domain with valid justification","maximumMarks":1},{"id":"range","description":"Range with valid justification","maximumMarks":2}]
STEPS: Require 9-x² >= 0; function values run from 0 to 3.
END_RECORD: Q01
```

Fields begin at the start of a line. Indented continuation lines belong to the preceding field. Required record fields: QUESTION_NUMBER, MARKS, QUESTION, ANSWER. Record labels must be unique and matched. Repeated QUESTION_NUMBER values require distinct SUBPART values; these become one question with separately capped criteria. Options and CASE_STUDY_CONTEXT are preserved. SOURCE_PAGES are historical metadata, not renderable images; rubric keyPages is empty.

MARKS supports a number followed by optional parenthetical commentary. Explicit MARKING_CRITERIA is preferred. The parser also recognises `SOURCE_NOTE: Marks breakdown: modulus 1 mark, argument 2 marks.` and validates its sum. Otherwise it creates one flexible criterion per record, not guessed equal step splits. Review unsupported prose allocations in the JSON editor. SOURCE_NOTE and confidence warnings are shown for review. ADDITIONAL_VERIFICATION does not override ANSWER/CORRECT_OPTION.

Use `CHOICE_GROUPS: [{"id":"choice","questionIds":["20.A","20.B"],"choose":1}]` for complete equal-mark alternatives; their QUESTION_NUMBER fields can be 20.A and 20.B. Missing choice declarations warn for teacher confirmation. Invalid groups or totals fail instead of rescaling.

## Agreed marking policy

The approved key governs selected options, assumptions and principal arguments (the sample's Q3 accepts only Elements, Q15 assumes everyone likes a sport, Q22 requires the principal argument). Valid alternative methods and equivalent forms within those requirements are accepted. Worked questions require supporting working even when the result is correct. MCQs and direct-answer questions do not require unnecessary steps. A correctly labelled and filled Venn diagram is valid working.

For incorrect final answers, judge valid progress and the first substantive error: small late errors earn most credit; substantial valid progress may justify half the question marks plus 0.5 for a correct relevant formula; early errors earn only demonstrated credit. The half-plus-formula rule is never automatic. A relevant formula alone earns at most 0.5. Explicit split-ups take priority; do not count formula marks twice or exceed criterion caps. Credit valid follow-through without repeatedly penalising one error. Explanations identify the error location and awarded/lost credit.

These qualitative judgments are model instructions, not a deterministic mathematical proof checker. Backend code validates award bounds and computes the fixed total. Teacher review remains necessary for uncertain handwriting and reasoning. Key import is tested without model calls; live M1 latency and grading quality have not been benchmarked.


## Lessons and subtopics

Optional SUBJECT, CLASS, BOARD, SYLLABUS, LANGUAGE and LESSONS headers plus LESSON/SUBTOPIC per record enable topic reports and personalised worksheets. See [worksheet format and workflow](worksheets.md). These fields do not change the marking maxima or bypass teacher approval.

## How the split affects teacher corrections

A single criterion gives the teacher one mark field for the question. Use separate criteria for independently editable parts such as (a) and (b). Approval fixes these maxima. A later correction affects only the selected student's awards.
