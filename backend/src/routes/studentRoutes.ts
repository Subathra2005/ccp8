import { Router } from "express";
import { randomUUID } from "node:crypto";
import multer from "multer";
import { tmpdir } from "node:os";
import { rm } from "node:fs/promises";
import { change, history, lock, state, Road } from "../services/studentStore";
import {
  bridge, count, mastered, preferences, target,
  label,
  mark,
  plan,
  questions,
  tutor,
} from "../services/studentLearning";
import { chapterResources } from "../services/chapterResources";
import { resources } from "../services/studentResources";
import { inspectPdf } from "../services/pdfService";
import { gradeGeminiSheet } from "../services/geminiService";
import { worksheetMessage } from "../services/worksheetMailService";
import type { Rubric } from "../types/evaluation";

const router = Router(),
  busy = new Set<string>();
const upload = multer({
  dest: tmpdir(),
  limits: { files: 1, fileSize: 10 * 1024 * 1024 },
});
function available(r: Road) {
  if (r.archived || r.index >= r.steps.length)
    throw Error("This roadmap is closed.");
  if (r.lockedUntil > Date.now())
    throw Error(
      "This roadmap is locked until " + new Date(r.lockedUntil).toISOString(),
    );
}
router.get("/", (_req, res) => {
  const s = state(res.locals.studentEmail);
  res.json({
    roads: s.roads
      .filter((r) => !r.archived)
      .map((r) => ({
        id: r.id,
        topic: r.topic,
        index: r.index,
        phase: r.phase,
        target,
        scores: r.scores || {},
        reviewId: r.reviewId,
        mastered: mastered(r),
        practice: r.lockedUntil <= Date.now() ? r.practice : undefined,
        lockedUntil: r.lockedUntil,
        language: r.language,
        video: r.video,
        chapterVideos: r.video !== "None" && r.test?.status !== "active" && r.index < r.steps.length &&
          r.lockedUntil <= Date.now() ? chapterResources(r, "Video") : [],
        minutes: r.minutes,
        steps: r.steps.map((step, i) =>
          i <= r.index && r.lockedUntil <= Date.now()
            ? step
            : { title: step.title },
        ),
        status: r.test?.status === "ready" && r.test.items.length !== count
          ? "study" : r.test?.status || "study",
        testId: r.test?.id,
      })),
    results: [
      ...s.roads
        .filter((r) => r.test?.status === "submitted")
        .map((r) => ({
          id: r.test!.id,
          title: r.steps[r.index].title,
          kind: r.phase,
          date: r.test!.heartbeat,
          score: null,
          max: r.test!.items.length,
          feedback: "Submitted. Grading pending.",
        })),
      ...s.results,
    ],
    worksheets: Object.entries(s.worksheets).map(([id, w]) => ({
      id,
      title: w.title,
      questions: w.questions.map((q) => ({
        question: q.question,
        marks: q.marks,
      })),
    })),
  });
});
router.get("/worksheets/:id/pdf", async (req, res) => {
  const w = state(res.locals.studentEmail).worksheets[req.params.id];
  if (!w?.reviewed) return res.sendStatus(404);
  const m = await worksheetMessage(w);
  res
    .type("pdf")
    .attachment("practice-worksheet.pdf")
    .send(m.attachments.at(-1)!.content);
});
router.post(
  "/worksheets/:id/upload",
  upload.single("answers"),
  async (req, res) => {
    if (!req.file)
      return res.status(400).json({ message: "Select a completed PDF." });
    try {
      const email = res.locals.studentEmail,
        w = state(email).worksheets[String(req.params.id)];
      if (!w?.reviewed) throw Error("Worksheet unavailable.");
      const pages = await inspectPdf(req.file.path);
      const rubric: Rubric = {
        title: w.title,
        totalMarks: w.questions.reduce((n, q) => n + q.marks, 0),
        instructions: "Grade the approved practice worksheet.",
        choiceGroups: [],
        questions: w.questions.map((q, i) => ({
          id: String(i + 1),
          question: q.question,
          expectedAnswer: q.answer,
          maximumMarks: q.marks,
          keyPages: [],
          diagramRequired: false,
          criteria: [
            {
              id: String(i + 1),
              description: q.markingGuidance || q.answer,
              maximumMarks: q.marks,
            },
          ],
        })),
      };
      const result = await gradeGeminiSheet(rubric, req.file.path, pages);
      change(email, (s) =>
        s.results.unshift(
          history(
            w.title,
            result.totalMarks,
            rubric.totalMarks,
            result.questions
              .map((q) => "Q" + q.questionNumber + " " + q.reason)
              .join("\n"),
          ),
        ),
      );
      res.json({ ok: true });
    } catch (e) {
      res.status(400).json({ message: (e as Error).message });
    } finally {
      await rm(req.file.path, { force: true });
    }
  },
);
router.get("/:id/resources", async (req, res) => {
  const r = state(res.locals.studentEmail).roads.find(
    (x) => x.id === req.params.id,
  );
  if (!r) return res.sendStatus(404);
  available(r);
  res.json(await resources(r));
});
router.post("/roadmaps", async (req, res) => {
  const email = res.locals.studentEmail;
  const count = () =>
    state(email).roads.filter((r) => !r.archived && r.index < r.steps.length)
      .length;
  if (count() >= 6 || busy.has(email))
    return res
      .status(409)
      .json({
        message:
          "Finish or archive a roadmap before adding another, or wait for the current request.",
      });
  busy.add(email);
  try {
    const { topic, language, level, video, formats, minutes } = req.body;
    const prefs = {
      topic: label(topic),
      language: label(language, 60),
      level: label(level, 200),
      video: label(video, 60),
      formats: label(formats, 60),
      minutes: Number(minutes),
    };
    if (
      !Number.isInteger(prefs.minutes) ||
      prefs.minutes < 5 ||
      prefs.minutes > 480
    )
      throw Error("Choose 5–480 minutes per day.");
    const steps = await plan(prefs);
    change(email, (s) =>
      s.roads.push({
        ...prefs,
        id: randomUUID(),
        steps,
        index: 0,
        phase: "MCQ",
        lockedUntil: 0,
        archived: false,
      }),
    );
    res.json({ ok: true });
  } finally {
    busy.delete(email);
  }
});
const tutoring = new Set<string>();
router.post("/tutor", async (req, res) => {
  const email = res.locals.studentEmail;
  const { roadId, index } = req.body || {};
  function context() {
    const { roads } = state(email);
    if (roads.some(r => r.test?.status === "active"))
      throw Error("AI Tutor is unavailable during a test.");
    if (roadId === undefined) return;
    const road = roads.find(r => r.id === roadId);
    if (!road || road.index !== index) throw Error("Refresh the lesson before asking.");
    available(road);
    return road;
  }
  if (tutoring.has(email))
    return res.status(409).json({ message: "Wait for the current tutor reply." });
  const road = context();
  tutoring.add(email);
  try {
    const answer = await tutor(road, req.body);
    context(); // A test may have started in a second tab while awaiting the model.
    res.json({ answer });
  } finally {
    tutoring.delete(email);
  }
});
router.post("/:id/:action", async (req, res) => {
  const email = res.locals.studentEmail,
    id = req.params.id,
    action = req.params.action;
  const snapshot = state(email),
    r = snapshot.roads.find((x) => x.id === id);
  if (!r) return res.sendStatus(404);
  const update = (fn: (current: Road) => void) =>
    change(email, (s) => fn(s.roads.find((x) => x.id === id)!));
  if (
    action === "archive" &&
    (!r.test || r.test.status === "ready") &&
    !busy.has(id) &&
    r.lockedUntil <= Date.now()
  ) {
    update((x) => {
      x.archived = true;
    });
    return res.json({ ok: true });
  }
  available(r);
  if (action === "video-preference") {
    const video = req.body?.video;
    if (!["None", "One long video", "Multiple short videos"].includes(video) ||
        snapshot.roads.some(x => x.test?.status === "active"))
      throw Error("Video preference unavailable.");
    update(x => { x.video = video; });
    return res.json({ ok: true });
  }
  if (action === "violate" || action === "heartbeat") {
    if (r.test?.status !== "active" || r.test.id !== req.body.testId)
      throw Error("Attempt closed.");
    change(email, (s) => {
      const current = s.roads.find((x) => x.id === id)!;
      if (action === "violate") lock(s, current, Date.now());
      else current.test!.heartbeat = Date.now();
    });
    return res.json({ ok: true });
  }
  if (busy.has(id))
    return res
      .status(409)
      .json({ message: "An operation is already running." });
  busy.add(id);
  try {
    const legacyReady = r.test?.status === "ready" && r.test.items.length !== count;
    if ((action === "prepare" || action === "advance") &&
        (req.body?.reviewId !== r.reviewId || req.body?.index !== r.index))
      throw Error("Lesson changed. Refresh and try again.");
    if (action === "advance" && !r.test && r.reviewId && mastered(r)) {
      const { doubts } = preferences(req.body);
      const extra = doubts ? await bridge(r, doubts) : "";
      update(x => {
        x.index++;
        x.phase = "MCQ";
        if (extra) {
          const destination = x.steps[x.index] ?? x.steps[x.index - 1];
          destination.notes = extra + "\n\n" + destination.notes;
        }
        delete x.scores;
        delete x.reviewId;
        delete x.practice;
        delete x.recentPrompts;
      });
    } else if (action === "prepare" && (!r.test || legacyReady)) {
      const phase = req.body.phase ?? r.phase;
      if (!["MCQ","Summative"].includes(phase) || (!r.reviewId && phase !== r.phase))
        throw Error("Choose an available test format.");
      const practice = preferences(req.body);
      const {items, notes} = await questions({...r, phase}, snapshot.results, practice);
      update((x) => {
        x.phase = phase;
        x.practice = practice;
        x.steps[x.index].revisionNotes = notes;
        x.test = {
          id: randomUUID(),
          kind: phase,
          status: "ready",
          items,
          started: 0,
          heartbeat: 0,
        };
      });
    } else if (action === "start" && !legacyReady && r.test?.status === "ready") {
      update((x) => {
        x.test!.status = "active";
        x.test!.started = x.test!.heartbeat = Date.now();
      });
      return res.json({
        id: r.test.id,
        items: r.test.items.map(({ prompt, options }) => ({ prompt, options })),
      });
    } else if (
      action === "submit" &&
      r.test?.status === "active" &&
      r.test.id === req.body.testId
    ) {
      const a = req.body.answers;
      if (
        !Array.isArray(a) ||
        a.length !== r.test.items.length ||
        a.some(
          (v, i) =>
            typeof v !== "string" ||
            v.length > 6000 ||
            (r.phase === "MCQ" &&
              v !== "" &&
              !r.test!.items[i].options.includes(v)),
        )
      )
        throw Error("Invalid answers.");
      update((x) => {
        x.test!.answers = a;
        x.test!.heartbeat = Date.now();
        x.test!.status = "submitted";
      });
    } else if (action === "grade" && r.test?.status === "submitted") {
      const t = r.test,
        result = await mark(r);
      change(email, (s) => {
        const current = s.roads.find((x) => x.id === id)!;
        s.results.unshift({
          id: t.id,
          road: id,
          title: r.steps[r.index].title,
          kind: t.kind,
          date: Date.now(),
          score: result.score,
          max: t.items.length,
          feedback: result.feedback,
          duration: Math.max(0, t.heartbeat - t.started),
        });
        current.reviewId = t.id;
        current.recentPrompts = t.items.map(item => item.prompt);
        current.scores ??= {};
        if (t.items.length === count) current.scores[t.kind] = result.score;
        current.phase = (current.scores.MCQ ?? 0) < target ? "MCQ" : "Summative";
        delete current.test;
      });
    } else throw Error("This action is unavailable at this stage.");
    res.json({ ok: true });
  } finally {
    busy.delete(id);
  }
});
router.use(((error, req, res, next) => {
  res.status(400).json({ message: error.message || "Student request failed." });
}) as import("express").ErrorRequestHandler);
export default router;
