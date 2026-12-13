import { useEffect, useRef, useState } from "react";
import { api, BASE } from "../api";
import AiTutor from "./AiTutor";
import { mathHtml, printNotes } from "../utils/worksheetPrint";
import "katex/dist/katex.min.css";

interface Road {
  id: string;
  topic: string;
  index: number;
  language: string;
  video: string;
  chapterVideos?: { title: string; url: string }[];
  phase: string;
  lockedUntil: number;
  status: string;
  testId?: string;
  steps: { title: string; focus?: string; notes?: string; goal?: string }[];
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
        <AiTutor key={lesson ? lesson.roadId + ":" + lesson.index : "general"} lesson={lesson} />
      )}
      <div
        ref={area}
        style={{ background: "white", overflow: "auto", padding: "1rem" }}
      >
        {error && (
          <p role="alert" className="alert alert-danger">
            {error}
          </p>
        )}
        {busy && <p role="status">Working…</p>}
        {attempt ? (
          <>
            <h1>Assessment</h1>
            <p>Stay in fullscreen until you submit.</p>
            {attempt.items.map((item, i) => (
              <fieldset key={i} className="border rounded p-3 mb-3">
                <legend className="h6">Question {i + 1}</legend>
                <MathText value={item.prompt} />
                {item.options.length ? (
                  item.options.map((o) => (
                    <label key={o} className="d-flex gap-2">
                      <input
                        type="radio"
                        name={"q" + i}
                        checked={answers[i] === o}
                        onChange={() =>
                          setAnswers(answers.map((a, k) => (k === i ? o : a)))
                        }
                      />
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
                          {i < road.index ? " · Completed" : ""}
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
                      <p>Roadmap completed.</p>
                    ) : (
                      <>
                        <h4>{road.steps[road.index].title}</h4>
                        <p>{road.steps[road.index].goal}</p>
                        <MathText value={road.steps[road.index].notes || ""} />
                        <button className="btn btn-outline-primary btn-sm mt-2 mb-4" onClick={() => {
                          const step = road.steps[road.index];
                          printNotes(step.title, step.goal || "", step.notes || "").catch(() => setError("Could not print notes."));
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
                        <h4 className="mt-3">{road.phase} test</h4>
                        <p>
                          Starting opens fullscreen. Switching tabs, minimizing,
                          leaving fullscreen or disconnecting for over 90
                          seconds locks this test and the rest of this roadmap
                          for four hours.
                        </p>
                        {road.status === "study" ? (
                          button("Prepare test", () =>
                            post(road.id + "/prepare"),
                          )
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
