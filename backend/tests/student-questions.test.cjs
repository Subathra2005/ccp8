const {test} = require("node:test");
const assert = require("node:assert/strict");
const gemini = require("../lib/gemini.cjs");
const {questions, mark, needsReplacement} = require("../dist/services/studentLearning");

const prompt = "Which of the following statements is always true for any set A?";
const options = ["A ∪ ∅ = A", "A ∩ ∅ = A", "A ∪ A = ∅", "A ∩ A = ∅"];
const item = {prompt, options, key:options[0]};
const road = {index:0, steps:[{title:"Sets"}], phase:"Summative"};
test("review of a missed set identity includes the statements, selection and key", async () => {
  const result = await mark({test:{kind:"MCQ",items:[item,item],answers:[options[1],options[0]]}});
  assert.equal(result.score,1);
  for(const text of [prompt,...options,"Your answer · "+options[1],"Correct answer · "+options[0]])
    assert.ok(result.feedback.includes(text));
  assert.ok(!result.feedback.includes("Question 2"));
});
test("previously prepared incomplete questions need replacement before fullscreen", () => {
  const test = {kind:"Summative",status:"ready",items:Array(10).fill({...item,options:[]})};
  assert.equal(needsReplacement(test),true);
  assert.equal(needsReplacement({...test,status:"active"}),false);
  assert.equal(needsReplacement({...test,kind:"MCQ",items:Array(10).fill(item)}),false);
  const labels = {prompt,options:["A","B","C","D"],key:"A"};
  assert.equal(needsReplacement({...test,kind:"MCQ",items:Array(10).fill(labels)}),true);
});
test("written questions cannot drop options or ask for missing statements", async t => {
  let first = item;
  t.mock.method(gemini,"requestJson",async ({responseSchema})=>{
    assert.equal(responseSchema.properties.items.items.properties.options,undefined);
    const items = Array.from({length:10},(_,i)=>i===0?first:{prompt:"Prove identity "+i,key:"Proof"});
    return {result:{items,notes:"Study set identities"}};
  });
  await assert.rejects(questions(road,[],{}),/invalid choices/);
  first = {prompt,key:"Option A"};
  await assert.rejects(questions(road,[],{}),/invalid choices/);
  first = {prompt:"Prove that A ∪ ∅ = A for every set A.",key:"By definition of union."};
  const set = await questions(road,[],{});
  assert.deepEqual(set.items[0],{...first,options:[]});
});
