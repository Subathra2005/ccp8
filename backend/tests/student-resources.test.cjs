const { test } = require("node:test");
const assert = require("node:assert/strict");
const { resources, rankResources } = require("../dist/services/studentResources");
const road = {
  topic:"Python", index:0, language:"Tamil", level:"Beginner",
  steps:[{title:"Module 1: Getting started", focus:"Python loops", goal:"Use for loops"}],
  formats:"Notes and PDFs", video:"One long video"
};
const item = (title,url,snippet="") => ({title,url,snippet});
test("filters subject-only, wrong-domain and wrong-format links and prioritizes the preferred lecture", () => {
  const list = [
    item("Python basics","https://youtube.com/watch?v=12345678901"),
    item("Java loops","https://youtube.com/watch?v=12345678902"),
    item("Python loops","https://fake.youtube.com/watch?v=12345678903"),
    item("Python loops","https://youtu.be/12345678904","03:12"),
    item("Python loops in Tamil","https://www.youtube.com/watch?v=12345678905&t=15","45:00"),
    item("Python loops beginner","https://youtu.be/12345678905","45:00"),
  ];
  assert.deepEqual(rankResources(road,"Video",list).map(l=>l.url),["https://www.youtube.com/watch?v=12345678905"]);
  const short = rankResources({...road,video:"Multiple short videos"},"Video",list);
  assert.equal(short.length,2);
  assert.ok(short[0].url.endsWith("04"));
  assert.deepEqual(rankResources(road,"Video",list.slice(0,3)),[]);
});
test("separates notes from PDFs, handles redirects and keeps focused search links on failure", async t => {
  const urls = [];
  t.mock.method(global,"fetch",async url=>{
    urls.push(url);
    return new Response(`<div class="result">
      <a class="result__a" href="https://example.edu/notes">Python loops</a>
      <a class="result__a" href="/l/?uddg=https%3A%2F%2Fexample.edu%2Flesson.pdf">Loops worksheet</a>
      <span class="result__snippet">Python practice</span></div>`);
  });
  const groups = await resources({...road,video:"None"});
  assert.equal(urls.length,2);
  assert.deepEqual(groups.map(g=>g.links.map(l=>l.url)),[["https://example.edu/notes"],["https://example.edu/lesson.pdf"]]);
  global.fetch.mock.mockImplementation(async()=>{throw Error("offline")});
  const [video] = await resources(road);
  assert.equal(video.links.length,0);
  assert.match(decodeURIComponent(video.search),/youtube.com.*Python loops Tamil/);
});

const cbse = {
  ...road, topic: "CBSE Class 12 differentiation", language: "English",
  steps: [{ title: "Introduction to differentiation", goal: "Learn derivative rules" }],
};
test("Class 12 differentiation accepts chapter synonyms but rejects biology and mismatched grades", () => {
  const notes = rankResources(cbse, "Notes", [
    item("Class 11 derivatives", "https://example.edu/eleven"),
    item("Class 12 cell differentiation", "https://example.edu/bio"),
    item("Class XII Continuity and Differentiability", "https://example.edu/twelve"),
  ]);
  assert.deepEqual(notes.map(x => x.url), ["https://example.edu/twelve"]);
});
test("a search challenge switches to a shorter query and uses relevant feed results", async t => {
  const calls = [];
  t.mock.method(global, "fetch", async url => {
    calls.push(decodeURIComponent(url));
    if (url.includes("duckduckgo")) return new Response("challenge", { status: 202 });
    return new Response(`<rss><channel><item><title>Chain rule for derivatives Class 12</title>
      <link>https://www.youtube.com/watch?v=12345678901</link>
      <description>CBSE Class 12</description></item></channel></rss>`);
  });
  const [group] = await resources({ ...cbse, formats: "", steps: [
    { title: "Mastering the chain rule for composite functions and nested derivatives", goal: "Chain rule" },
  ] });
  assert.equal(calls.length, 2);
  assert.match(calls[1], /bing.com.*differentiation chain rule English/);
  assert.equal(group.chapter, false);
  assert.equal(group.links[0].url, "https://www.youtube.com/watch?v=12345678901");
});
test("offline retrieval supplies labelled chapter references for existing and new CBSE roadmaps", async t => {
  t.mock.method(global, "fetch", async () => { throw Error("offline"); });
  for (const focus of [undefined, "Implicit differentiation"]) {
    const groups = await resources({...cbse, steps:[{...cbse.steps[0], focus}]});
    assert.ok(groups.every(g => g.chapter && g.unavailable && g.links.length));
    assert.match(groups[0].links[0].url, /youtube.com\/watch/);
    assert.match(groups[1].links[0].url, /learncbse.in/);
    assert.match(groups[2].links[0].url, /\.pdf$/);
    assert.match(groups[2].search, /google.com/);
  }
  const unrelated = await resources({...cbse, topic: "CBSE Class 12 Biology cell differentiation"});
  assert.ok(unrelated.every(g => g.unavailable && !g.links.length));
});

test("direct YouTube search keeps the key server-side and falls back when quota fails", async t => {
  const previous = process.env.YOUTUBE_API_KEY;
  process.env.YOUTUBE_API_KEY = "private-test-token";
  t.after(() => {
    if (previous === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = previous;
  });
  const calls = [];
  t.mock.method(global, "fetch", async (url, options) => {
    calls.push({url, options});
    return Response.json({items:[
      {id:{videoId:"12345678901"},snippet:{title:"Class 12 Derivatives &amp; Differentiation",description:"CBSE"}},
      {id:{videoId:"12345678902"},snippet:{title:"CBSE Class 12 Biology",description:"Cell differentiation"}},
    ]});
  });
  const [group] = await resources({...cbse, formats:""});
  assert.equal(calls.length,1);
  assert.match(calls[0].url,/googleapis.com\/youtube\/v3\/search/);
  assert.match(calls[0].url,/videoDuration=long/);
  assert.equal(calls[0].options.headers["X-Goog-Api-Key"], "private-test-token");
  assert.ok(!calls[0].url.includes("private-test-token"));
  assert.equal(group.youtube,"matched");
  assert.equal(group.links[0].title,"Class 12 Derivatives & Differentiation");
  global.fetch.mock.mockImplementation(async()=>new Response("",{status:403}));
  const [fallback] = await resources({...cbse, topic:"CBSE Class12th differentiation", formats:""});
  assert.equal(fallback.youtube,"unavailable");
  assert.ok(fallback.chapter && fallback.links.length);
});
