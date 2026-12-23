import {serviceMessage} from "./utils/serviceMessage";
import LearningWorksheet from './components/LearningWorksheet';
import { useState } from "react";
import FileUpload from "./components/FileUpload";
import ScoreCard from "./components/ScoreCard";
import QuestionResult from "./components/QuestionResult";
import { BASE, api, waitForJob } from "./api";
import type { FinalEvaluation, Rubric, SheetResult, Worksheet } from "./types/evaluation";
interface Draft {
  convertedText?: string;
  sessionId: string;
  rubric: Rubric;
  warnings: string[];
}
export default function TeacherWorkspace() {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editor, setEditor] = useState("");
  const [locked, setLocked] = useState<Rubric | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [results, setResults] = useState<SheetResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  async function run(action: () => Promise<void>) {
    setError("");
    setLoading(true);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed.");
    } finally {
      setLoading(false);
      setProgress("");
    }
  }
  const [history,setHistory]=useState<{id:string;title:string;updated:number}[]>([]);
  type Saved={sessionId:string;draft:Draft;locked?:Rubric;results:SheetResult[];worksheets:Worksheet[];documents:{id:string;name:string}[];deliveries:{date:number;recipient:string}[]};
  const [saved,setSaved]=useState<Saved|null>(null);
  async function restore(id:string){
    const data=await api<Saved>('/teacher/history/'+id);
    setSaved(data);setDraft({...data.draft,sessionId:id});setEditor(JSON.stringify(data.locked||data.draft.rubric,null,2));
    setLocked(data.locked||null);setResults(data.results);setConfirmed(false);
  }
  async function readKey(files: File[]) {
    await run(async () => {
      const form = new FormData();
      form.append("answerKey", files[0]);
      const job = await api<{ jobId: string }>("/schemes/extract", {
        method: "POST",
        body: form,
      });
      const data = await waitForJob<Draft>(job.jobId, setProgress);
      setDraft(data);
      setEditor(JSON.stringify(data.rubric, null, 2));
      setConfirmed(false);
    });
  }
  async function approve() {
    await run(async () => {
      const rubric = JSON.parse(editor) as Rubric;
      const data = await api<{ rubric: Rubric }>(
        `/schemes/${draft!.sessionId}/approve`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rubric, confirmed }),
        },
      );
      setLocked(data.rubric);
    });
  }
  async function evaluate(files: File[]) {
    await run(async () => {
      setResults([]);
      const form = new FormData();
      form.append("sessionId", draft!.sessionId);
      files.forEach((file) => form.append("answerSheets", file));
      const job = await api<{ jobId: string }>("/evaluate", {
        method: "POST",
        body: form,
      });
      const data = await waitForJob<{ results: SheetResult[] }>(
        job.jobId,
        setProgress,
      );
      setResults(data.results);
    });
  }
  let preview: Rubric | null = null;
  try {
    preview = JSON.parse(editor) as Rubric;
  } catch {
    /* Keep editable invalid JSON visible. */
  }
  return (
    <main className="container py-4" style={{ maxWidth: 1100 }}>
      <details className="mb-3" onToggle={e=>{if(e.currentTarget.open)run(async()=>setHistory(await api('/teacher/history')));}}><summary>Saved teacher work</summary>
        {history.length===0&&<p>No saved answer keys.</p>}{history.map(h=><button className="btn btn-link" key={h.id} disabled={loading} onClick={()=>run(()=>restore(h.id))}>{h.title} · {new Date(h.updated).toLocaleString()}</button>)}</details>
      {saved&&<details><summary>Stored files and worksheet deliveries</summary><ul>{saved.documents.map(d=><li key={d.id}><a href={BASE+'/teacher/documents/'+d.id}>{d.name}</a></li>)}{saved.deliveries.map((x,i)=><li key={i}>Sent to {x.recipient} · {new Date(x.date).toLocaleString()}</li>)}</ul></details>}
      <h1>One answer key. Multiple answer sheets.</h1>
      <p className="text-muted">
        Load an answer key, check the marking scheme, then evaluate each
        student with reasons for every mark.
      </p>
      <div className="alert alert-info">
        The grading service receives each original student PDF and your approved marking scheme.
        Sheets are evaluated one at a time; your API project quota/billing applies.
        {" "}Keep this tab open. Review marks against the handwriting before finalising.
      </div>
      <p><a href="/CCP8-Teacher-Template.txt" download>Download editable template</a> · <a href="/CCP8-Answer-Key.txt" download>Download sample answer key (.txt)</a> · Replace all placeholders, check the correct option and update marks, record count and total.</p>
      {draft?.convertedText && <p><a download="Converted-Key.txt" href={"data:text/plain;charset=utf-8," + encodeURIComponent(draft.convertedText)}>Download converted TXT before edits</a></p>}
      {!draft && (
        <FileUpload
          label="1. Upload answer key"
          loading={loading}
          onSubmit={readKey}
        />
      )}
      {draft && !locked && (
        <section className="card mb-4">
          <div className="card-body p-4">
            <h2 className="h4">2. Review and lock the marking scheme</h2>
            <p>
              Compare this draft with your original key. Check answers, source
              numbers, question marks and subpart/step split-ups. Question ids
              must match the student labels (for example 20). Criteria
              describe the subparts. Nothing is graded until you approve.
            </p>
            {draft.warnings.length > 0 && (
              <div className="alert alert-warning">
                <strong>Resolve extraction warnings before approval</strong>
                <ul>
                  {draft.warnings.map((w, i) => (
                    <li key={i}>{serviceMessage(w)}</li>
                  ))}
                </ul>
              </div>
            )}
            {preview && Array.isArray(preview.questions) && (
              <>
                <h3 className="h5">
                  {typeof preview.title === "string"
                    ? preview.title
                    : "Untitled scheme"}{" "}
                  · Paper total:{" "}
                  {typeof preview.totalMarks === "number"
                    ? preview.totalMarks
                    : "Invalid total"}
                </h3>
                <div className="table-responsive">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Question</th>
                        <th>Maximum</th>
                        <th>Split-up</th>
                        <th>Key source</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.questions
                        .filter((q) => q && typeof q.id === "string")
                        .map((q, i) => (
                          <tr key={i}>
                            <td>{q.id}</td>
                            <td>{q.maximumMarks}</td>
                            <td>
                              {Array.isArray(q.criteria)
                                ? q.criteria
                                    .filter(
                                      (c) => c && typeof c.id === "string",
                                    )
                                    .map(
                                      (c) =>
                                        `${c.id}: ${c.maximumMarks} (${c.description})${c.lesson || q.lesson ? ` — ${c.lesson || q.lesson} / ${c.subtopic || q.subtopic || "topic missing"}` : ""}`,
                                    )
                                    .join("; ")
                                : "Invalid criteria"}
                            </td>
                            <td>
                              {Array.isArray(q.keyPages)
                                ? q.keyPages.length ? q.keyPages.join(", ") : "TXT"
                                : "Invalid pages"}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            <p className="small">For personalised worksheets, add subject, classLevel, board (and optionally syllabus, language, lessons) to the scheme JSON. Add lesson and subtopic to each question or criterion. Existing keys still grade without topic metadata.</p>
            {preview && <p><strong>Curriculum:</strong> {[preview.subject,preview.classLevel && `Class ${preview.classLevel}`,preview.board,preview.syllabus].filter(Boolean).join(' · ') || 'Not supplied'}</p>}
            <details className="mb-3"><summary>Marking policy to approve</summary><p>{preview?.instructions}</p></details>
            <label className="form-label" htmlFor="scheme">
              Editable marking scheme (JSON)
            </label>
            <textarea
              id="scheme"
              className="form-control font-monospace"
              rows={20}
              value={editor}
              disabled={loading}
              spellCheck={false}
              onChange={(e) => {
                setEditor(e.target.value);
                setConfirmed(false);
              }}
            />
            <p className="small mt-2">
              Each question's criteria must add up to its maximum. Required
              questions plus the allowed choices must add up to totalMarks.
              Internal choices use questionIds and choose; the best N scores
              count, with earlier key order breaking ties. Unequal-mark or
              nested alternatives must be resolved into complete, equal-mark
              alternatives before approval.
            </p>
            <div className="form-check my-3">
              <input
                id="confirm"
                className="form-check-input"
                type="checkbox"
                checked={confirmed}
                disabled={loading}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              <label htmlFor="confirm" className="form-check-label">
                I checked all expected answers, the paper total, split-ups,
                diagram requirements and internal choices; I accept best-N
                scoring for the listed choices and resolved the warnings.
              </label>
            </div>
            <button
              className="btn btn-primary"
              disabled={!confirmed || loading}
              onClick={approve}
            >
              Approve and lock scheme
            </button>
          </div>
        </section>
      )}
      {locked && (
        <>
          <div className="alert alert-success">
            Scheme locked:{" "}
            <strong>
              {locked.title} · {locked.totalMarks} marks
            </strong>
            . All student sheets use this same maximum and split-up.
          </div>
          <FileUpload
            label="3. Upload student answer sheets"
            multiple
            loading={loading}
            onSubmit={evaluate}
          />
        </>
      )}
      {loading && (
        <div role="status" aria-live="polite" className="alert alert-primary">
          <span className="spinner-border spinner-border-sm me-2" />
          {progress || "Starting…"}
        </div>
      )}
      {error && (
        <div role="alert" className="alert alert-danger">
          {error}
        </div>
      )}
      {results.map((r, i) => (
        <article key={r.data?.evaluationId ?? draft?.sessionId+":"+i} className="mt-5">
          <h2>{r.filename}</h2>
          {r.success && r.data ? (
            <>
              <ScoreCard result={r.data} />
              {locked && draft && <LearningWorksheet saved={saved?.worksheets.filter(w=>w.evaluationId===r.data?.evaluationId)} result={r.data} sessionId={draft.sessionId} rubric={locked}/>}
              {r.data.questions.map((q) => (
                <QuestionResult key={q.questionNumber} question={q}
                  disabled={loading || !draft || !r.data?.evaluationId}
                  onSave={async marks => {
                    setLoading(true);
                    try {
                      const data = await api<FinalEvaluation>(
                        `/teacher/history/${draft!.sessionId}/evaluations/${r.data!.evaluationId}/marks`,
                        {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ revision: r.data!.revision ?? 0, questionNumber: q.questionNumber, marks }),
                        },
                      );
                      setResults(previous => previous.map(sheet =>
                        sheet.data?.evaluationId === data.evaluationId ? { ...sheet, data } : sheet));
                    } finally {
                      setLoading(false);
                    }
                  }}
                />
              ))}
            </>
          ) : (
            <div className="alert alert-danger">{serviceMessage(r.message || "Evaluation failed.")}</div>
          )}
        </article>
      ))}
      {draft && (
        <button
          className="btn btn-outline-secondary mt-3"
          disabled={loading}
          onClick={() => {
            setSaved(null);setDraft(null);
            setLocked(null);
            setResults([]);
            setError("");
            setEditor("");
          }}
        >
          Start with a different answer key
        </button>
      )}
    </main>
  );
}
