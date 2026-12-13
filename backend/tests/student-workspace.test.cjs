const { test } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
test("roadmaps isolate accounts, enforce capacity, grade in sequence and lock only interrupted attempts", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ccp8-students-"));
  process.env.STUDENT_DB = path.join(dir, "students.sqlite");
  let tutorInput, pauseTutor;
  const gemini = require("../lib/gemini.cjs");
  t.mock.method(gemini, "requestJson", async ({ responseSchema, input }) => {
    const keys = responseSchema.properties;
    if (keys.answer) {
      tutorInput = input[0].text;
      if (pauseTutor) await pauseTutor();
      return { result: { answer: "Try an example." } };
    }
    if (keys.steps)
      return {
        result: {
          steps: [1, 2, 3].map((i) => ({
            title: "Unit " + i,
            goal: "Study",
            notes: "Practice",
          })),
        },
      };
    if (keys.items) {
      const mcq = input[0].text.includes('"phase":"MCQ"');
      return {
        result: {
          items: [1, 2, 3].map((i) => ({
            prompt: "Question " + i,
            key: "A",
            options: mcq ? ["A", "B", "C", "D"] : [],
          })),
        },
      };
    }
    if (keys.marks)
      return { result: { marks: [1, 1, 1], feedback: "Mastered" } };
    return { result: { goal: "Adjusted goal", notes: "Adjusted practice" } };
  });
  const store = require("../dist/services/studentStore");
  const app = express();
  app.use(
    express.json(),
    (req, res, next) => {
      res.locals.studentEmail = req.get("test-user") || "a@test";
      next();
    },
    require("../dist/routes/studentRoutes").default,
  );
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  t.after(() => {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const base = "http://127.0.0.1:" + server.address().port;
  const post = (p, b = {}) =>
    fetch(base + p, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(b),
    });
  const prefs = {
    topic: "Sets",
    language: "Tamil",
    video: "One long video",
    formats: "Notes and PDFs",
    minutes: 30,
    level: "Beginner",
  };
  for (let i = 0; i < 6; i++)
    assert.equal((await post("/roadmaps", prefs)).status, 200);
  assert.equal((await post("/roadmaps", prefs)).status, 409);
  const dashboard = () => fetch(base).then((r) => r.json());
  const d = await dashboard(),
    road = "/" + d.roads[0].id,
    other = "/" + d.roads[1].id;
  assert.equal(
    (
      await fetch(base, { headers: { "test-user": "b@test" } }).then((r) =>
        r.json(),
      )
    ).roads.length,
    0,
  );
  const videoPath = other + "/video-preference";
  assert.equal((await post(videoPath,{video:"invalid"})).status,400);
  assert.equal((await post(videoPath,{video:"None"})).status,200);
  assert.equal((await dashboard()).roads[1].video,"None");
  store.change("a@test", s => { s.roads[1].topic = "CBSE Class12 differentiation"; });
  assert.equal((await dashboard()).roads[1].chapterVideos.length,0);
  assert.equal((await post(videoPath,{video:"Multiple short videos"})).status,200);
  assert.equal((await dashboard()).roads[1].chapterVideos.length,2);
  const chat = { question: "What is a set?", roadId: d.roads[0].id, index: 0 };
  assert.equal((await post("/tutor", { ...chat, roadId: "other" })).status, 400);
  assert.equal((await post("/tutor", { question: " " })).status, 400);
  assert.equal((await post("/tutor", chat).then(r=>r.json())).answer, "Try an example.");
  assert.match(tutorInput, /Tamil/);
  assert.match(tutorInput, /Unit 1/);
  assert.doesNotMatch(tutorInput, /Unit 2|a@test/);
  for (const phase of ["MCQ", "Summative"]) {
    assert.equal((await post(road + "/prepare")).status, 200);
    const started = Promise.withResolvers(), resume = Promise.withResolvers();
    pauseTutor = () => { started.resolve(); return resume.promise; };
    const pending = post("/tutor", chat);
    await started.promise;
    assert.doesNotMatch(tutorInput, /Question 1|"key"/);
    const a = await post(road + "/start").then((r) => r.json());
    resume.resolve();
    assert.equal((await post(videoPath,{video:"None"})).status,400);
    assert.equal((await pending).status, 400);
    pauseTutor = undefined;
    assert.equal((await post("/tutor", { question: "Help" })).status, 400);
    assert.equal((await post("/tutor", { ...chat, roadId: d.roads[1].id })).status, 400);
    assert.equal(a.items[0].key, undefined);
    assert.equal(
      (await post(road + "/submit", { testId: a.id, answers: ["A", "A", "A"] }))
        .status,
      200,
    );
    assert.equal((await post(road + "/grade")).status, 200);
    assert.equal((await dashboard()).results[0].kind, phase);
  }
  assert.equal((await dashboard()).roads[0].index, 1);
  await post(road + "/prepare");
  const attempt = await post(road + "/start").then((r) => r.json());
  await post(road + "/violate", { testId: attempt.id });
  assert.ok((await dashboard()).roads[0].lockedUntil > Date.now() + 14390000);
  assert.equal((await post(road + "/prepare")).status, 400);
  assert.equal((await post(other + "/prepare")).status, 200);
  await post(other + "/start");
  store.change("a@test", (s) => {
    s.roads[1].test.heartbeat = Date.now() - 100000;
  });
  assert.ok((await dashboard()).roads[1].lockedUntil > Date.now());
  assert.equal((await dashboard()).results.length, 4);
});
