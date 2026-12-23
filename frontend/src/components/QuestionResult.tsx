import { useState } from "react";
import { mathHtml } from "../utils/worksheetPrint";
import "katex/dist/katex.min.css";
function EquationText({text}:{text?:string}) {
  return <span className="math-content" dangerouslySetInnerHTML={{__html:mathHtml(text || "")}} />;
}
import type { QuestionEvaluation } from "../types/evaluation";
export default function QuestionResult({
  question: q, disabled, onSave,
}: {
  question: QuestionEvaluation;
  disabled: boolean;
  onSave: (marks: { id: string; mark: number }[]) => Promise<void>;
}) {
  const [draft, setDraft] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const edited = q.criteria.some(c => c.originalMarks !== undefined);
  async function save() {
    if (!draft) return;
    const marks = q.criteria.map((c, i) => ({ id: c.id, mark: Number(draft[i]) }));
    if (marks.some(({mark}, i) => !draft[i].trim() || !Number.isFinite(mark) ||
      mark < 0 || mark > q.criteria[i].maximumMarks || Math.round(mark*10000)/10000 !== mark)) {
      setError("Enter every mark within its range, using up to four decimal places.");
      return;
    }
    try {
      await onSave(marks);
      setDraft(null);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save marks.");
    }
  }
  return (
    <section className="card mb-3 shadow-sm">
      <div className="card-body p-4">
        <div className="d-flex justify-content-between gap-3">
          <h3 className="h5">Question {q.questionNumber}</h3>
          <strong>
            {q.obtainedMarks === null ? "Not scored" : q.obtainedMarks} / {q.maximumMarks}
          </strong>
        </div>
        <p>
          <span
            className={`badge text-bg-${q.status === "correct" ? "success" : q.status === "incorrect" ? "danger" : "secondary"}`}
          >
            {q.status.replaceAll("_", " ")}
          </span>{" "}
          {q.counted === false && (
            <span className="badge text-bg-light ms-2">
              Not counted: internal choice
            </span>
          )}{" "}
          {q.counted === null && <span className="badge text-bg-light ms-2">Choice pending review</span>}
          {q.manualReviewRequired && (
            <span className="badge text-bg-warning ms-2">Teacher review</span>
          )}
        </p>
        {edited && <p className="text-primary">Teacher reviewed · Explanations below reflect the original AI assessment.</p>}
        {!draft && <button type="button" disabled={disabled} className="btn btn-outline-primary btn-sm mb-3"
          onClick={() => setDraft(q.criteria.map(c => String(c.obtainedMarks ?? "")))}>
          Edit marks
        </button>}
        <p><EquationText text={q.reason} /></p>
        <div className="table-responsive">
          <table className="table">
            <caption>Marking split-up for question {q.questionNumber}</caption>
            <thead>
              <tr>
                <th>Criterion / subpart</th>
                <th>Marks</th>
                <th>Why awarded or deducted</th>
              </tr>
            </thead>
            <tbody>
              {q.criteria.map((c, i) => (
                <tr key={c.id}>
                  <td>
                    {c.id}: <EquationText text={c.description} />
                  </td>
                  <td className="text-nowrap">
                    {draft ? <input type="number" min={0} max={c.maximumMarks} step="0.0001"
                      className="form-control form-control-sm d-inline-block" style={{width: "6rem"}}
                      aria-label={`Question ${q.questionNumber}, ${c.id} marks`}
                      disabled={disabled} value={draft[i]} onChange={event => {
                        setDraft(draft.map((v,j) => i === j ? event.target.value : v));
                        setError("");
                      }} /> : c.obtainedMarks ?? "Not scored"} / {c.maximumMarks}
                    {c.originalMarks !== undefined && <small className="d-block text-muted">AI: {c.originalMarks ?? "Not scored"}</small>}
                  </td>
                  <td><EquationText text={c.reason} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {draft && <div className="mb-3">
          {error && <div role="alert" className="alert alert-danger">{error}</div>}
          <button type="button" className="btn btn-primary me-2" disabled={disabled} onClick={save}>Save marks</button>
          <button type="button" className="btn btn-outline-secondary" disabled={disabled}
            onClick={() => { setDraft(null); setError(""); }}>Cancel</button>
        </div>}
        <p>
          <strong>Method:</strong> <EquationText text={q.methodAssessment} />
        </p>
        <p>
          <strong>Final answer:</strong> <EquationText text={q.finalAnswerAssessment} />
        </p>
        <p>
          <strong>Diagram:</strong> <EquationText text={q.diagramAssessment} />
        </p>
        <details>
          <summary>
            Read student evidence · pages{" "}
            {q.sourcePages.join(", ") || "unmatched"} · {q.confidence}{" "}
            confidence
          </summary>
          <div className="mt-3">
            <EquationText text={q.studentAnswer || "No matched transcription."} />
          </div>
        </details>
      </div>
    </section>
  );
}
