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
