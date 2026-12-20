const { test } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
test("roadmaps isolate accounts, enforce capacity, grade in sequence and lock only interrupted attempts", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ccp8-students-"));
  process.env.STUDENT_DB = path.join(dir, "students.sqlite");
  let tutorInput, pauseTutor, setNumber = 0, requested, size = 10;
  const gemini = require("../lib/gemini.cjs");
  t.mock.method(gemini, "requestJson", async ({ responseSchema, input }) => {
    const keys = responseSchema.properties;
    if (keys.answer) {
      tutorInput = input[0].text;
      if (pauseTutor) await pauseTutor();
      return { result: { answer: "Try an example." } };
    }
    if (keys.definition) return {result:Object.fromEntries(Object.keys(keys).map(id=>[id,{
      title:id,goal:id,notes:"New",applications:["Basic","Advanced"]
    }]))};
    if (keys.steps)
      return {
        result: {
          steps: [1, 2, 3].map((i) => ({
            title: "Unit " + i,
            goal: "Study", applications:["Union","Intersection"],
            notes: "Practice",
          })),
        },
      };
    if (keys.items) {
      requested = JSON.parse(input[0].text.split("\n").at(-1));
      const mcq = requested.phase === "MCQ";
      setNumber++;
      return {
        result: {
          notes: "New notes " + setNumber,
          items: Array.from({length:size}, (_, i) => ({
            prompt: "Question " + i + " set " + setNumber,
            key: "A",
            options: mcq ? ["A", "B", "C", "D"] : [],
          })),
        },
      };
    }
    if (keys.marks)
      return { result: { marks: Array(10).fill(1), feedback: "Mastered" } };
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
  const legacy = "/" + d.roads[2].id;
  store.change("a@test", s=>{
    const r=s.roads[2];
    r.topic="I want to learn differentiation";
    r.language="English";
    r.index=1;
    r.steps.forEach((s,i)=>{s.title="Limits "+i;});
    r.steps[1].stage=2;
  });
  assert.equal((await dashboard()).roads[2].canExtend,true);
  assert.equal((await post(legacy+"/extend")).status,200);
  const repaired=(await dashboard()).roads[2];
  assert.equal(repaired.steps.length,7);
  assert.equal(repaired.steps[1].stage,2);
  assert.equal(repaired.index,1);
  assert.match(repaired.steps[2].title,/first principles/);
  assert.equal((await post(legacy+"/extend")).status,400);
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
  const current = async () => (await dashboard()).roads[0];
  const options = async () => {
    const r = await current();
    return {index:r.index, reviewId:r.reviewId};
  };
  size = 3;
  assert.equal((await post(road + "/prepare", await options())).status, 400);
  assert.equal((await current()).status, "study");
  size = 10;
  assert.equal((await post(road + "/prepare", { index:0, phase:"Summative" })).status, 400);
  let round = 0;
  for (const phase of ["MCQ", "MCQ", "MCQ", "MCQ", "Summative"]) {
    round++;
    const prefs = {...await options(), phase, feedback:"right", doubts:"Explain union"};
    assert.equal((await post(road + "/prepare", prefs)).status, 200);
    assert.equal(requested.practice.doubts, "Explain union");
    assert.equal(requested.practice.style, round <= 2 ? "Conceptual" : "Problem solving");
    assert.equal(requested.activeSkill, ["Concepts","Concepts","Union","Intersection","Written summative"][round-1]);
    assert.equal((await current()).steps[0].revisionNotes, "New notes " + setNumber);
    assert.equal((await current()).steps[0].notes, "Practice");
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
    assert.equal(a.items.length,10);
    assert.equal(a.items[0].key, undefined);
    assert.equal(
      (await post(road + "/submit", { testId: a.id, answers: Array.from({length:10},(_,i)=> i < (round === 1 ? 7 : 8) ? "A" : "B") }))
        .status,
      200,
    );
    assert.equal((await post(road + "/grade")).status, 200);
    assert.equal((await dashboard()).results[0].kind, phase);
    assert.equal((await current()).index,0);
    assert.equal((await current()).mastered,round >= 5);
    if (round < 5) assert.equal((await post(road + "/advance",await options())).status,400);
  }
  const go = {...await options(), feedback:"right", doubts:"How does this connect?"};
  assert.equal((await post(road + "/advance", go)).status,200);
  assert.equal((await post(road + "/advance", go)).status,400);
  assert.equal((await current()).index, 1);
  assert.deepEqual((await current()).scores,{});
  assert.match((await current()).steps[1].notes,/Adjusted practice/);
  await post(road + "/prepare",await options());
  const scopeTest = await post(road + "/start").then(r=>r.json());
  await post(road + "/submit",{testId:scopeTest.id,answers:Array(10).fill("B")});
  assert.equal((await post(road + "/grade")).status,200);
  assert.equal((await post(road + "/prepare",await options())).status,400);
  assert.equal((await post(road + "/advance",{...await options(),feedback:"scope"})).status,200);
  assert.equal((await current()).steps[1].completion,"Within syllabus");
  assert.equal((await dashboard()).results[0].score,0);
  await post(road + "/prepare",await options());
  const attempt = await post(road + "/start").then((r) => r.json());
  await post(road + "/violate", { testId: attempt.id });
  assert.ok((await dashboard()).roads[0].lockedUntil > Date.now() + 14390000);
  assert.equal((await post(road + "/prepare")).status, 400);
  assert.equal((await post(other + "/prepare",{index:0})).status, 200);
  await post(other + "/start");
  store.change("a@test", (s) => {
    s.roads[1].test.heartbeat = Date.now() - 100000;
  });
  assert.ok((await dashboard()).roads[1].lockedUntil > Date.now());
  assert.equal((await dashboard()).results.length, 8);
});
