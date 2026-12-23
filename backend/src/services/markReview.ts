import { scorePaper } from "../../lib/gemini.cjs";
import type { FinalEvaluation, Rubric } from "../types/evaluation";
import { buildLearningReport } from "./learningService";

export function reviewMarks(current: FinalEvaluation, rubric: Rubric, body: unknown) {
  if (!body || typeof body !== "object" || Object.keys(body).sort().join(",") !== "marks,questionNumber,revision")
    throw Error("Supply only the question number, revision and criterion marks.");
  const { questionNumber, marks } = body as Record<string, unknown>;
  const result = structuredClone(current);
  const q = result.questions.find(item => item.questionNumber === questionNumber);
  const key = rubric.questions.find(item => item.id === questionNumber);
  if (!q || !key || !Array.isArray(marks) || marks.length !== key.criteria.length)
    throw Error("Enter one mark for each part of the approved question.");

  for (const part of key.criteria) {
    const c = q.criteria.find(item => item.id === part.id);
    const award = marks.find(item => item?.id === part.id);
    const value = award?.mark;
    if (!c || !award || Object.keys(award).sort().join(",") !== "id,mark" ||
        !Number.isFinite(value) || value < 0 || value > part.maximumMarks ||
        Math.round(value * 10000) / 10000 !== value)
      throw Error(`Enter 0 to ${part.maximumMarks} for ${part.id} (up to four decimal places).`);
    if (value === c.obtainedMarks) continue;
    if (c.originalMarks === undefined) c.originalMarks = c.obtainedMarks;
    c.obtainedMarks = value;
    c.mistakeType = value === part.maximumMarks ? "none" : "unknown";
    c.learningNote = "Teacher-adjusted mark";
  }
  const sum = Math.round(q.criteria.reduce((n,c) => n + c.obtainedMarks!, 0) * 10000) / 10000;
  q.obtainedMarks = sum;
  q.manualReviewRequired = false;
  q.status = sum === key.maximumMarks ? "correct" : sum > 0 ? "partial" :
    q.status === "unanswered" ? "unanswered" : "incorrect";

  // Older saved reports also included a generic pending notice in the warnings.
  result.warnings = result.warnings.filter(w => w !== "Total withheld until unclear or incomplete question assessments have been reviewed.");
  const rows = result.questions.map(item => ({
    question: item.questionNumber, awarded_marks: item.obtainedMarks, counted: true as boolean | null,
  }));
  const score = scorePaper(rows, rubric, result.warnings);
  result.questions.forEach((item,i) => { item.counted = score.questions[i].counted; });
  result.manualReviewRequired = score.review_required;
  result.totalMarks = score.total_marks;
  result.percentage = score.total_marks === null ? null : Math.round(score.total_marks / rubric.totalMarks * 10000) / 100;
  result.learningReport = buildLearningReport(rubric, result);
  result.revision = (current.revision ?? 0) + 1;
  return result;
}
