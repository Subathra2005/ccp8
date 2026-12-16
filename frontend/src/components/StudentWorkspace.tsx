import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { api, BASE } from "../api";
import { mathHtml, printNotes } from "../utils/worksheetPrint";
import "katex/dist/katex.min.css";

const AiTutor = lazy(() => import("./AiTutor"));

interface Road {
  id: string;
  topic: string;
  index: number;
  language: string;
  video: string;
  chapterVideos?: { title: string; url: string }[];
  phase: string;
  target: number;
  scores: { MCQ?: number; Summative?: number };
  reviewId?: string;
  mastered: boolean;
  practice?: { difficulty: string; style: string; doubts: string };
  lockedUntil: number;
  status: string;
  testId?: string;
  steps: { title: string; focus?: string; notes?: string; revisionNotes?: string; goal?: string }[];
}
interface Result {
  id: string;
  title: string;
  kind: string;
  date: number;
  score: number | null;
  max: number;
  feedback: string;
}
interface Workspace {
  roads: Road[];
  results: Result[];
  worksheets: {
    id: string;
    title: string;
    questions: { question: string; marks: number }[];
  }[];
}
interface Attempt {
  road: string;
  id: string;
  items: { prompt: string; options: string[] }[];
}
interface Resource {
  kind: string;
  youtube?: "matched" | "unavailable" | "empty";
  unavailable: boolean;
  chapter: boolean;
  search: string;
  links: { title: string; url: string }[];
}
function lessonQuery(road?: Road) {
  if (!road) return "";
  const step = road.steps[road.index];
  return encodeURIComponent([road.topic, step?.focus || step?.title, road.language].filter(Boolean).join(" "));
}
function MathText({ value }: { value: string }) {
  return <div dangerouslySetInnerHTML={{ __html: mathHtml(value) }} />;
}
const post = <T,>(path: string, data: unknown = {}) =>
  api<T>("/student/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
function PracticeForm({road, result, busy, run}: {
  road: Road;
  result?: Result;
  busy: boolean;
  run: (fn: () => Promise<unknown>) => Promise<void>;
}) {
  const last = road.index === road.steps.length - 1;
  const reviewing = !!road.reviewId;
  return (
    <form className="border rounded p-3 my-3 bg-light" onSubmit={event => {
      event.preventDefault();
      const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") || "prepare";
      const values = Object.fromEntries(new FormData(event.currentTarget));
      run(() => post(road.id + "/" + action, {
        ...values, index: road.index, reviewId: road.reviewId,
      }));
    }}>
      {result && (
        <>
          <h5>{result.kind} result · {result.score}/{result.max}</h5>
          <MathText value={result.feedback} />
        </>
      )}
      <p className="mt-2 mb-1">
        <strong>Mastery goal</strong> · Score at least {road.target}/10 on your latest test in each format.
      </p>
      <p>MCQ · {road.scores.MCQ ?? "–"}/10 &nbsp; Written · {road.scores.Summative ?? "–"}/10</p>
      <label className="w-100">
        {reviewing ? "What doubts do you still have?" : "What would you like to focus on?"}
        <textarea name="doubts" className="form-control mt-1" rows={2} maxLength={1500}
          placeholder="Optional · e.g. I confuse the product rule and chain rule. Show me when to use each." />
      </label>
      {reviewing && (
        <div className="my-3">
          <h5>{last ? "Finish the roadmap or keep practising?" : "Move to the next lesson or keep practising?"}</h5>
          {road.mastered ? (
            <button className="btn btn-success" disabled={busy} value="advance">
              {last ? "Finish roadmap" : "Next lesson · " + road.steps[road.index + 1].title}
            </button>
          ) : (
            <p className="mb-1">Reach the goal in both formats to {last ? "finish the roadmap" : "unlock the next lesson"}. Suggested next test · {road.phase}.</p>
          )}
          {last && road.mastered && <p className="small">Answers to any remaining doubts will appear in your final lesson notes.</p>}
        </div>
      )}
      <div className="row g-2 my-2">
        <label className="col-sm-4">Test format
          <select name="phase" className="form-select" defaultValue={road.phase} disabled={!reviewing}>
            <option value="MCQ">MCQ</option>
            <option value="Summative">Summative (written)</option>
          </select>
        </label>
        <label className="col-sm-4">Difficulty
          <select name="difficulty" className="form-select" defaultValue={road.practice?.difficulty || "Adaptive"}>
            {["Adaptive","Easy","Medium","Hard"].map(d => <option key={d}>{d}</option>)}
          </select>
        </label>
        <label className="col-sm-4">Question style
          <select name="style" className="form-select" defaultValue={road.practice?.style || "Mixed"}>
            {["Mixed","Conceptual","Application","Problem solving","Case study"].map(d => <option key={d}>{d}</option>)}
          </select>
        </label>
      </div>
      <p className="small">Your doubts, choices and previous results guide the new notes and questions. Review the notes before starting.</p>
      {busy && <p role="status">Please wait while your study plan updates…</p>}
      <button disabled={busy} className="btn btn-primary" value="prepare">
        {reviewing ? "Keep practising · Create notes and 10 questions" : "Prepare notes and 10 questions"}
      </button>
    </form>
  );
}

export default function StudentWorkspace() {
  const [data, setData] = useState<Workspace>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("Roadmaps"),
    [selected, setSelected] = useState(""),
    [links, setLinks] = useState<Resource[]>([]);
  const [searchAttempt, setSearchAttempt] = useState(0);
  const [resourceStatus, setResourceStatus] = useState("");
  const [attempt, setAttempt] = useState<Attempt>(),
    [answers, setAnswers] = useState<string[]>([]);
  const live = useRef<{ road: string; id: string } | undefined>(undefined);
  const area = useRef<HTMLDivElement>(null);
  const channel = useRef<BroadcastChannel | null>(null);
  const refresh = async () => setData(await api<Workspace>("/student"));
  useEffect(() => {
    const sync = () => refresh().catch((e) => setError(e.message));
    sync();
    if (typeof BroadcastChannel === "undefined") return;
    const events = new BroadcastChannel("student-assessment");
    channel.current = events;
    events.onmessage = sync;
    return () => { events.close(); channel.current = null; };
  }, []);
  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed.");
      await refresh().catch(() => {});
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    function leave() {
      const a = live.current;
      if (!a) return;
      live.current = undefined;
      setAttempt(undefined);
      fetch(BASE + "/student/" + a.road + "/violate", {
        method: "POST",
        credentials: "include",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ testId: a.id }),
      })
        .finally(() => { channel.current?.postMessage("end"); return refresh(); })
        .catch(() =>
          setError(
            "Connection lost. Open the roadmap again to check the lock.",
          ),
        );
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    }
    const visibility = () => {
      if (document.hidden) leave();
    };
    const fullscreen = () => {
      if (!document.fullscreenElement) leave();
    };
    document.addEventListener("visibilitychange", visibility);
    document.addEventListener("fullscreenchange", fullscreen);
    window.addEventListener("pagehide", leave);
    const timer = setInterval(() => {
      const a = live.current;
      if (a) post(a.road + "/heartbeat", { testId: a.id }).catch(leave);
    }, 20000);
    return () => {
      leave();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visibility);
      document.removeEventListener("fullscreenchange", fullscreen);
      window.removeEventListener("pagehide", leave);
    };
  }, []);
  async function start(r: Road) {
    if (!area.current?.requestFullscreen)
      throw Error("Open this test in a browser with fullscreen support.");
    await area.current.requestFullscreen();
    try {
      const a = await post<Omit<Attempt, "road">>(r.id + "/start");
      channel.current?.postMessage("start");
      live.current = { road: r.id, id: a.id };
      if (document.hidden || !document.fullscreenElement) {
        live.current = undefined;
        await post(r.id + "/violate", { testId: a.id });
        channel.current?.postMessage("end");
        throw Error("Fullscreen was interrupted.");
      }
      setAnswers(a.items.map(() => ""));
      setAttempt({ ...a, road: r.id });
    } catch (e) {
      if (document.fullscreenElement) await document.exitFullscreen();
      throw e;
    }
  }
  const road = data?.roads.find((r) => r.id === selected);
  const moduleId =
    road && road.index < road.steps.length && road.lockedUntil <= Date.now()
      ? road.id
      : "";
  const moduleIndex = road?.index;
  const alert = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error) alert.current?.scrollIntoView({block: "center"});
  }, [error]);
  const lessonTop = useRef<HTMLHeadingElement>(null);
  const lessonStatus = road?.status;
  useEffect(() => {
    if (moduleId && !attempt) lessonTop.current?.scrollIntoView({block: "start"});
  }, [moduleId, moduleIndex, lessonStatus, attempt]);
  const videoQuery = lessonQuery(road);
  const chapterVideos = road?.chapterVideos || [];
  const lesson = road && moduleId && tab === "Roadmaps"
    ? { roadId: road.id, index: road.index, title: road.steps[road.index].title }
    : undefined;
  useEffect(() => {
    let current = true;
    setLinks([]);
    setResourceStatus(moduleId ? "Finding lesson resources…" : "");
    if (moduleId)
      api<Resource[]>("/student/" + moduleId + "/resources")
        .then((groups) => {
          if (current) { setLinks(groups); setResourceStatus(""); }
        })
        .catch(() => { if (current) setResourceStatus("Could not load resources. Please try again."); });
    return () => {
      current = false;
    };
  }, [moduleId, moduleIndex, searchAttempt, road?.video]);
  const button = (name: string, fn: () => Promise<unknown>) => (
    <button
      className="btn btn-outline-primary me-2 my-1"
      disabled={busy}
      onClick={() => run(fn)}
    >
      {name}
    </button>
  );
  return (
    <main className="container py-4">
      {data && !attempt && !data.roads.some(r => r.status === "active") && (
        <Suspense fallback={null}>
          <AiTutor key={lesson ? lesson.roadId + ":" + lesson.index : "general"} lesson={lesson} />
        </Suspense>
      )}
      <div
        ref={area}
        style={{ background: "white", overflow: "auto", padding: "1rem" }}
      >
        {error && (
          <p ref={alert} role="alert" className="alert alert-danger">
            {error}
          </p>
        )}
        {busy && <p role="status">Working…</p>}
        {attempt ? (
          <>
            <h1>Assessment</h1>
            <p>{attempt.items.length} questions · Stay in fullscreen until you submit.</p>
            {attempt.items.map((item, i) => (
              <fieldset key={i} className="border rounded p-3 mb-3">
                <legend className="h6">Question {i + 1}</legend>
                <MathText value={item.prompt} />
                {item.options.length ? (
                  item.options.map((o, optionIndex) => (
                    <label key={o} className="d-flex gap-2">
                      <input
                        type="radio"
                        name={"q" + i}
                        checked={answers[i] === o}
                        onChange={() =>
                          setAnswers(answers.map((a, k) => (k === i ? o : a)))
                        }
                      />
                      <strong>{String.fromCharCode(65 + optionIndex)}.</strong>
                      <MathText value={o} />
                    </label>
                  ))
                ) : (
                  <textarea
                    aria-label={"Answer " + (i + 1)}
                    className="form-control"
                    value={answers[i]}
                    onChange={(e) =>
                      setAnswers(
                        answers.map((a, k) => (k === i ? e.target.value : a)),
                      )
                    }
                  />
                )}
              </fieldset>
            ))}
            {button("Submit test", async () => {
              await post(attempt.road + "/submit", {
                testId: attempt.id,
                answers,
              });
              channel.current?.postMessage("end");
              live.current = undefined;
              setAttempt(undefined);
              if (document.fullscreenElement) await document.exitFullscreen();
              await post(attempt.road + "/grade");
            })}
          </>
        ) : (
          <>
            <h1>Student workspace</h1>
            <nav className="nav nav-pills my-3">
              {["Roadmaps", "My worksheets", "Results"].map((t) => (
                <button
                  className={"nav-link " + (tab === t ? "active" : "")}
                  key={t}
                  onClick={() => setTab(t)}
                >
                  {t}
                </button>
              ))}
            </nav>
            {tab === "Roadmaps" && (
              <>
                <h2>Learning roadmaps</h2>
                <p>
                  {data?.roads.filter((r) => r.index < r.steps.length).length ||
                    0}{" "}
                  of 6 active roadmaps
                </p>
                <form
                  className="card card-body mb-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const prefs = Object.fromEntries(
                      new FormData(e.currentTarget),
                    );
                    run(() => post("roadmaps", prefs));
                  }}
                >
                  <label>
                    What do you want to study?
                    <input
                      required
                      name="topic"
                      maxLength={200}
                      className="form-control"
                    />
                  </label>
                  <div className="row g-2 my-1">
                    {[
                      ["language", "Learning language", "English"],
                      ["level", "What do you already know?", "Beginner"],
                    ].map(([name, title, value]) => (
                      <label key={name} className="col-md-4">
                        {title}
                        <input
                          required
                          name={name}
                          defaultValue={value}
                          className="form-control"
                        />
                      </label>
                    ))}
                    <label className="col-md-4">
                      Minutes per day
                      <input
                        type="number"
                        required
                        min="5"
                        max="480"
                        name="minutes"
                        defaultValue="30"
                        className="form-control"
                      />
                    </label>
                  </div>
                  <div className="row g-2 mb-2">
                    {[
                      [
                        "video",
                        "Video preference",
                        "Multiple short videos",
                        "One long video",
                        "None",
                      ],
                      [
                        "formats",
                        "Reading resources",
                        "Notes and PDFs",
                        "Notes",
                        "PDFs",
                      ],
                    ].map(([name, title, ...options]) => (
                      <label key={name} className="col-md-6">
                        {title}
                        <select name={name} className="form-select">
                          {options.map((o) => (
                            <option key={o}>{o}</option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                  <button
                    disabled={
                      busy ||
                      (data?.roads.filter((r) => r.index < r.steps.length)
                        .length || 0) >= 6
                    }
                    className="btn btn-primary"
                  >
                    Create roadmap
                  </button>
                </form>
                {data?.roads.map((r) => (
                  <button
                    className="btn btn-outline-secondary me-2 mb-2"
                    key={r.id}
                    onClick={() => {
                      setSelected(r.id);
                      if (selected !== r.id) setLinks([]);
                    }}
                  >
                    {r.topic}
                  </button>
                ))}
                {road && (
                  <section className="card card-body">
                    <h3>{road.topic}</h3>
                    <ol>
                      {road.steps.map((s, i) => (
                        <li key={i}>
                          {s.title}
                          {i < road.index && (
                            <details className="mb-2">
                              <summary className="text-success">Completed · Review notes</summary>
                              <MathText value={[s.notes, s.revisionNotes].filter(Boolean).join("\n\n")} />
                            </details>
                          )}
                        </li>
                      ))}
                    </ol>
                    {road.lockedUntil > Date.now() ? (
                      <p>
                        Locked until{" "}
                        {new Date(road.lockedUntil).toLocaleString()}.{" "}
                        {button("Check availability", refresh)}
                      </p>
                    ) : road.index >= road.steps.length ? (
                      <p>Roadmap completed. Expand any completed lesson above to review its notes.</p>
                    ) : (
                      <>
                        <h4 ref={lessonTop}>{road.steps[road.index].title}</h4>
                        {road.status === "study" && road.reviewId &&
                          <PracticeForm key={road.reviewId} road={road} busy={busy} run={run}
                            result={data?.results.find(result => result.id === road.reviewId)} />}
                        <p>{road.steps[road.index].goal}</p>
                        {road.steps[road.index].revisionNotes && (
                          <section className="border-start border-primary border-3 ps-3 mb-3">
                            <h5>Personalised revision notes</h5>
                            <p className="small">{road.practice?.difficulty} · {road.practice?.style}</p>
                            {road.practice?.doubts && <p>Your focus · {road.practice.doubts}</p>}
                            <MathText value={road.steps[road.index].revisionNotes || ""} />
                          </section>
                        )}
                        <h5>Lesson notes</h5>
                        <MathText value={road.steps[road.index].notes || ""} />
                        <button className="btn btn-outline-primary btn-sm mt-2 mb-4" onClick={() => {
                          const step = road.steps[road.index];
                          printNotes(step.title, step.goal || "", [step.notes,step.revisionNotes].filter(Boolean).join("\n\n")).catch(() => setError("Could not print notes."));
                        }}>Print / Save notes as PDF</button>
                        <div className="d-flex align-items-center justify-content-between mb-2">
                          <h5 className="mb-0">Study resources</h5>
                          <button className="btn btn-sm btn-outline-secondary"
                            disabled={resourceStatus.startsWith("Finding")}
                            onClick={() => setSearchAttempt(n => n + 1)}>Refresh links</button>
                        </div>
                        <section className="border rounded p-3 mb-3" aria-label="Video lessons">
                          <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2">
                            <strong>Video lessons</strong>
                            <select aria-label="Video preference for this roadmap" className="form-select form-select-sm w-auto"
                              value={road.video || "Multiple short videos"} disabled={busy}
                              onChange={e => {
                                const video = e.target.value;
                                run(() => post(road.id + "/video-preference", { video }));
                              }}>
                              <option>Multiple short videos</option>
                              <option>One long video</option>
                              <option>None</option>
                            </select>
                          </div>
                          {road.video === "None" ? (
                            <p className="mb-0">Videos are off for this roadmap. Choose a video preference above to see lessons.</p>
                          ) : (
                            <>
                              {chapterVideos.length > 0 && (
                                <>
                                  <small className="text-secondary">Chapter references</small>
                                  <ul>
                                    {chapterVideos.map(v => (
                                      <li key={v.url}><a href={v.url} target="_blank" rel="noreferrer">{v.title}</a></li>
                                    ))}
                                  </ul>
                                </>
                              )}
                              {links.filter(g => g.kind === "Video").map(g => {
                                const extra = g.links.filter(l => !chapterVideos.some(v => v.url === l.url));
                                return <div key={g.kind}>
                                  {g.youtube === "unavailable" && <p>Direct YouTube search failed. Check the server key and quota.</p>}
                                  {extra.length > 0 ? (
                                    <ul>{extra.map(l => <li key={l.url}><a href={l.url} target="_blank" rel="noreferrer">{l.title}</a></li>)}</ul>
                                  ) : !chapterVideos.length && <p>{g.unavailable ? "Live search unavailable." : "No close lesson match."} Try the searches below.</p>}
                                </div>;
                              })}
                              <div className="d-flex gap-2 flex-wrap">
                                <a className="btn btn-sm btn-outline-danger" target="_blank" rel="noreferrer"
                                  href={"https://www.youtube.com/results?search_query=" + videoQuery}>Search YouTube</a>
                                <a className="btn btn-sm btn-outline-primary" target="_blank" rel="noreferrer"
                                  href={"https://www.google.com/search?tbm=vid&q=" + videoQuery}>Search Google Videos</a>
                              </div>
                            </>
                          )}
                        </section>
                        {resourceStatus && <p role="status">{resourceStatus}</p>}
                        {links.filter(g => g.kind !== "Video").map((g) => (
                          <div key={g.kind}>
                            <strong>{g.kind}</strong>
                            {g.chapter && <span className="text-secondary"> · Chapter reference</span>}
                            {g.unavailable && <span className="text-secondary"> · Live search unavailable</span>}
                            {!g.links.length && !g.unavailable && <span className="text-secondary"> · No close lesson match</span>}
                            <ul>
                              {g.links.map((l) => (
                                <li key={l.url}>
                                  <a
                                    href={l.url}
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    {l.title}
                                  </a> <small className="text-secondary">{new URL(l.url).hostname}</small>
                                </li>
                              ))}
                              <li>
                                <a
                                  href={g.search}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  {"Search Google for lesson " + g.kind.toLowerCase()}
                                </a>
                              </li>
                            </ul>
                          </div>
                        ))}
                        {road.status !== "study" && <h4 className="mt-3">{road.phase} test</h4>}
                        <p>
                          Starting opens fullscreen. Switching tabs, minimizing,
                          leaving fullscreen or disconnecting for over 90
                          seconds locks this test and the rest of this roadmap
                          for four hours.
                        </p>
                        {road.status === "study" ? (
                          !road.reviewId && <PracticeForm key={road.id + road.index} road={road} busy={busy} run={run} />
                        ) : road.status === "ready" ? (
                          button("Enter fullscreen and start", () =>
                            start(road),
                          )
                        ) : road.status === "submitted" ? (
                          button("Grade submitted test", () =>
                            post(road.id + "/grade"),
                          )
                        ) : (
                          <p>
                            An attempt is active. Return to its test window.
                          </p>
                        )}
                        {(road.status === "study" || road.status === "ready") &&
                          button("Archive roadmap", () =>
                            post(road.id + "/archive"),
                          )}
                      </>
                    )}
                  </section>
                )}
              </>
            )}
            {tab === "My worksheets" && (
              <>
                <h2>My worksheets</h2>
                {!data?.worksheets.length && (
                  <p>Worksheets sent to your sign-in email will appear here.</p>
                )}
                {data?.worksheets.map((w) => (
                  <section className="card card-body mb-3" key={w.id}>
                    <h3>{w.title}</h3>
                    <details>
                      <summary>View questions</summary>
                      <ol>
                        {w.questions.map((q, i) => (
                          <li key={i}>
                            <MathText value={q.question} />
                            {q.marks} marks
                          </li>
                        ))}
                      </ol>
                    </details>
                    <a href={BASE + "/student/worksheets/" + w.id + "/pdf"}>
                      Download worksheet PDF
                    </a>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const body = new FormData(e.currentTarget);
                        run(async () => {
                          await api("/student/worksheets/" + w.id + "/upload", {
                            method: "POST",
                            body,
                          });
                          setTab("Results");
                        });
                      }}
                    >
                      <label>
                        Completed answers (PDF)
                        <input
                          name="answers"
                          className="form-control"
                          type="file"
                          accept="application/pdf"
                          required
                        />
                      </label>{" "}
                      <button className="btn btn-primary" disabled={busy}>
                        Submit for grading
                      </button>
                    </form>
                  </section>
                ))}
              </>
            )}
            {tab === "Results" && (
              <>
                <h2>Assessment history</h2>
                {!data?.results.length && (
                  <p>Your results will appear here after an assessment.</p>
                )}
                {data?.results.map((x) => (
                  <article className="card card-body mb-2" key={x.id}>
                    <strong>
                      {x.title} · {x.kind}
                    </strong>
                    <small>{new Date(x.date).toLocaleString()}</small>
                    <p>
                      {x.score === null
                        ? "Not scored"
                        : x.score + " / " + x.max}
                    </p>
                    <MathText value={x.feedback} />
                  </article>
                ))}
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}
