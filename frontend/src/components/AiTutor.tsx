import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { mathHtml } from "../utils/worksheetPrint";

type Turn = { question: string; answer: string };
type Lesson = { roadId: string; index: number; title: string };

export default function AiTutor({ lesson }: { lesson?: Lesson }) {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [turns, waiting, open]);

  async function send() {
    const question = draft.trim();
    if (waiting || !question) return;
    setWaiting(true);
    setError("");
    try {
      const { answer } = await api<{ answer: string }>("/student/tutor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roadId: lesson?.roadId, index: lesson?.index,
          question, history: turns.slice(-4),
        }),
      });
      setTurns([...turns, { question, answer }]);
      setDraft("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not get a reply.");
    } finally {
      setWaiting(false);
    }
  }
  return (
    <aside aria-label="AI Tutor" className="position-fixed bottom-0 end-0 m-3 d-print-none"
      style={{ zIndex: 1030, maxWidth: "calc(100vw - 2rem)" }}>
      {!open ? (
        <button className="btn btn-primary rounded-pill shadow px-4" onClick={() => setOpen(true)}>
          AI Tutor
        </button>
      ) : (
        <section className="card shadow-lg overflow-auto" style={{ width: "min(25rem, 100%)", maxHeight: "82dvh" }}>
          <header className="card-header d-flex align-items-center gap-2">
            <div className="flex-grow-1">
              <strong>AI Tutor</strong>
              <div className="small text-secondary">{lesson?.title || "General study help"}</div>
            </div>
            <button className="btn-close" aria-label="Close AI Tutor" onClick={() => setOpen(false)} />
          </header>
          <div ref={log} role="log" className="p-3 overflow-auto text-break" style={{ height: "36dvh", minHeight: "6rem" }}>
            {!turns.length && !waiting && (
              <p>{lesson ? "Ask about this lesson, request a worked example or try a practice question." : "Ask a study question or open a roadmap for help with that lesson."}</p>
            )}
            {turns.map((t, i) => (
              <div key={i}>
                <div className="math-content bg-primary-subtle rounded p-2 ms-4" dangerouslySetInnerHTML={{__html:mathHtml(t.question)}} />
                <div className="math-content mb-3" dangerouslySetInnerHTML={{ __html: mathHtml(t.answer) }} />
              </div>
            ))}
            {waiting && <p role="status">Thinking…</p>}
            {error && <p role="alert" className="text-danger">{error}</p>}
          </div>
          <form className="border-top p-3" onSubmit={e => { e.preventDefault(); void send(); }}>
            <textarea className="form-control mb-2" aria-label="Ask AI Tutor" placeholder="Ask a question…"
              rows={2} maxLength={1500} value={draft} disabled={waiting} autoFocus
              onChange={e => setDraft(e.target.value)}
              onKeyDown={e => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send();
                }
              }} />
            <div className="d-flex align-items-center gap-2">
              <small className="text-secondary me-auto">Check important answers.</small>
              <button type="button" className="btn btn-sm btn-light" disabled={waiting}
                onClick={() => { setTurns([]); setDraft(""); setError(""); }}>Clear</button>
              <button className="btn btn-primary" disabled={waiting || !draft.trim()}>Send</button>
            </div>
          </form>
        </section>
      )}
    </aside>
  );
}
