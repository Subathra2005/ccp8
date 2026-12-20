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

test("student feedback changes the next practice level across subjects",()=>{
  const {nextPractice,levels}=require("../dist/services/studentLearning");
  const r={index:0,steps:[{title:"History",applications:["Compare sources","Analyse bias"]}],reviewId:"1",scores:{MCQ:7}};
  assert.throws(()=>nextPractice(r));
  assert.equal(nextPractice(r,"right").stage,0);
  assert.equal(nextPractice(r,"easy").stage,1);
  r.scores.MCQ=10;
  assert.equal(nextPractice(r,"hard").stage,0);
  assert.equal(nextPractice(r,"right").phase,"MCQ");
  assert.equal(levels(r.steps[0])[1],"Compare sources");
  r.steps[0].stage=2;
  assert.equal(nextPractice(r,"right").phase,"Summative");
  assert.ok(levels({title:"Limits"}).includes("Piecewise functions"));
});

test("differentiation spans six lessons, and repair adds only derivatives",async t=>{
  const {plan,canExtend}=require("../dist/services/studentLearning");
  const lesson = title=>({title,goal:title,notes:"Worked examples",applications:["First skill","Second skill"]});
  t.mock.method(gemini,"requestJson",async ({responseSchema,input})=>{
    const keys=Object.keys(responseSchema.properties);
    if(keys.includes("steps")){
      assert.doesNotMatch(input[0].text,/piecewise/);
      return {result:{steps:["Basics","Tracing","Implementation"].map(lesson)}};
    }
    return {result:Object.fromEntries(keys.map(k=>[k,lesson(k)]))};
  });
  const prefs={topic:"CBSE Class 12 Differentiation",language:"English"};
  const steps=await plan(prefs);
  assert.equal(steps.length,6);
  assert.equal(steps.filter(s=>/limits/i.test(s.title)).length,1);
  assert.match(steps[4].title,/chain/);
  assert.match(steps[5].title,/Applications/);
  assert.equal(canExtend({...prefs,steps}),false);
  assert.ok(canExtend({...prefs,steps:[lesson("Limits"),lesson("One-sided limits")]}));
  assert.deepEqual(await plan(prefs,true),steps.slice(1));
  assert.equal((await plan({...prefs,topic:"Programming"})).length,3);
});
