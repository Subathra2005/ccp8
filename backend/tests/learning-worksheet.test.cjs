const {test}=require('node:test');const assert=require('node:assert/strict');
const {parseTextKey}=require('../dist/services/textKeyService');
const {validateRubric}=require('../dist/utils/rubric');
const {buildLearningReport}=require('../dist/services/learningService');
const {extractPaperQuestions,retrieveQuestions}=require('../dist/services/questionRetrievalService');
const {createWorksheet,reviewWorksheet}=require('../dist/services/worksheetService');
const key=`Exam
SUBJECT: Science
CLASS: 8
BOARD: CBSE
LESSONS: ["Nutrition"]
TOTAL_MARKS: 2
INTERNAL_CHOICES: none
BEGIN_RECORD: Q1
QUESTION_NUMBER: 1
LESSON: Nutrition
SUBTOPIC: Vitamins
MARKS: 2
QUESTION: Explain vitamins
ANSWER: Expected points
END_RECORD: Q1`;
const {rubric}=parseTextKey(key);
const result=()=>({questions:[{questionNumber:'1',status:'partial',counted:true,manualReviewRequired:false,obtainedMarks:1,criteria:[{id:'Q1',maximumMarks:2,obtainedMarks:1,reason:'Missing points',mistakeType:'knowledge',learningNote:'Revise vitamin functions'}]}],warnings:[]});
const topic=buildLearningReport(rubric,result()).topics[0];
const candidate=(i,answer='Source answer')=>({candidateId:`s${i}`,topicId:topic.id,lesson:topic.lesson,subtopic:topic.subtopic,question:`Explain vitamin function number ${i}?`,answer,markingGuidance:answer?'Expected points':'',marks:1,difficulty:'practice',origin:'retrieved',answerOrigin:answer?'source':'generated',source:{title:'Nutrition exercise',url:'https://cbseacademic.nic.in/example.pdf',license:'Source publisher terms apply'}});
test('key metadata preserves criterion mappings and rejects undeclared lessons',()=>{
 assert.equal(rubric.classLevel,'8');assert.equal(rubric.questions[0].criteria[0].subtopic,'Vitamins');
 const invalid=structuredClone(rubric);invalid.questions[0].criteria[0].lesson='Other';assert.throws(()=>validateRubric(invalid,0),/not in/);
 const old=parseTextKey(key.replace(/^(SUBJECT|CLASS|BOARD|LESSONS|LESSON|SUBTOPIC):.*\n/gm,''));assert.equal(old.rubric.totalMarks,2);
});
test('topic report uses locked metadata and valid counted evidence only',()=>{
 let r=buildLearningReport(rubric,result());assert.equal(r.topics[0].earned,1);assert.equal(r.topics[0].available,2);assert.equal(r.topics[0].needsPractice,true);
 for(const patch of [{counted:false},{counted:null},{obtainedMarks:null},{manualReviewRequired:true},{status:'unanswered'},{status:'unreadable'}]){const d=result();Object.assign(d.questions[0],patch);assert.equal(buildLearningReport(rubric,d).topics.length,0);}
 const d=result();d.questions[0].criteria[0].obtainedMarks=2;assert.equal(buildLearningReport(rubric,d).topics[0].needsPractice,false);
});
test('official PDF questions retain page and number and exclude unrelated or dependent items',()=>{
 const paper={title:'CBSE paper',url:'https://cbseacademic.nic.in/test.pdf'};
 const text='Cover\f1. Explain why vitamins are needed for growth?\n\n2. Describe vitamins in the figure above.\n\n3. Explain how heat transfers through metals.';
 const found=extractPaperQuestions(text,paper,topic);
 assert.equal(found.length,1);assert.match(found[0].source.title,/PDF p. 2 · Q1/);
 assert.equal(found[0].source.url,paper.url+'#page=2');
});
test('board lookup scopes paper links to class, subject, source host and state',async()=>{
 const {boardIndexes,papersIn}=require('../dist/services/boardCatalog');
 const index=boardIndexes(rubric).find(i=>i.kind==='assessment');
 const html='<a href="correct.pdf">Science Class 8</a><a href="wrong.pdf">Science Class 9</a><a href="wrong2.pdf">Maths Class 8</a><a href="https://example.org/wrong3.pdf">Science Class 8</a>';
 assert.deepEqual(papersIn(index,html,rubric,[topic]).map(p=>p.url),['https://cbseacademic.nic.in/cbe/correct.pdf']);
 const tn={...rubric,board:'Tamil Nadu',language:'English'};
 const catalogue=boardIndexes(tn).find(i=>i.kind==='scert');
 const book={class_id:8,subject:'Science',medium_name:'English',book_path:'https://d21mc000xink7q.cloudfront.net/scert/textbook/book.pdf'};
 const books={result:[book,{...book,medium_name:'Tamil'},{...book,class_id:9}]};
 assert.equal(papersIn(catalogue,JSON.stringify(books),tn,[topic]).length,1);
 const unknown=await retrieveQuestions({...rubric,board:'Other state'},[topic],()=>{throw Error('unexpected network call')});
 assert.equal(unknown.questions.length,0);assert.match(unknown.warnings[0],/No official/);
});
test('15 complete retrieved items require no Gemini call',async()=>{
 let calls=0;const w=await createWorksheet(rubric,[topic],()=>{},{retrieve:async()=>({questions:Array.from({length:15},(_,i)=>candidate(i)),warnings:[]}),generate:async()=>{calls++;throw new Error('Must not call');}});
 assert.equal(calls,0);assert.equal(w.questions.length,15);assert.equal(w.generatedCount,0);assert.equal(w.reviewed,false);
});
test('fallback fills only missing questions/answers in one call; provenance stays server-owned',async()=>{
 let calls=0;const w=await createWorksheet(rubric,[topic],()=>{},{retrieve:async()=>({questions:[candidate(1),candidate(2,'')],warnings:['Limited coverage']}),generate:async({input,responseSchema})=>{
 calls++;assert.equal(input.length,1);const ids=responseSchema.properties.questions.items.properties.id.enum;assert.equal(ids.length,14);
 assert.match(input[0].text,/set your question field to an empty string/);
 return {usage:{total_tokens:20},result:{questions:ids.map(id=>({id,question:id==='2'?'A paraphrase of the retrieved question?':`Describe a new vitamin example ${id}?`,answer:'Generated answer',markingGuidance:'One mark for correct explanation.',marks:1,difficulty:'practice'}))}};
 }});
 assert.equal(calls,1);assert.equal(w.generatedCount,13);assert.equal(w.generatedAnswerCount,14);assert.equal(w.questions[1].origin,'retrieved');assert.equal(w.questions[1].answerOrigin,'generated');assert.equal(w.questions[0].answerOrigin,'source');
 assert.equal(w.questions[1].question,candidate(2).question);
 assert.equal(w.questions[1].source.url,candidate(2).source.url);
 assert.match(w.warnings.join(' '),/reworded retrieved questions 2.*solutions answer the originals/);
 const edits=structuredClone(w.questions);edits[0].question='Teacher revised question?';edits[0].source={url:'https://evil.test'};
 const reviewed=reviewWorksheet(w,edits,true);assert.equal(reviewed.reviewed,true);assert.equal(reviewed.questions[0].source.url,w.questions[0].source.url);assert.throws(()=>reviewWorksheet(w,edits,false));
});
test('answer-only generation accepts an empty question field for retrieved items', async () => {
 const candidates=Array.from({length:15},(_,i)=>candidate(i,i===0?'':'Source answer'));
 const worksheet=await createWorksheet(rubric,[topic],()=>{},{
  retrieve:async()=>({questions:candidates,warnings:[]}),
  generate:async()=>({usage:null,result:{questions:[
   {id:'1',question:'',answer:'Generated answer',markingGuidance:'One mark',marks:1,difficulty:'practice'}
  ]}})
 });
 assert.equal(worksheet.questions[0].question,candidates[0].question);
 assert.equal(worksheet.questions[0].answer,'Generated answer');
 assert.equal(worksheet.generatedCount,0);
 assert.equal(worksheet.generatedAnswerCount,1);
 assert.equal(worksheet.reviewed,false);
 assert.doesNotMatch(worksheet.warnings.join(' '),/reworded retrieved questions/);
});
test('fallback failure rejects incomplete results, duplicate IDs and absent new questions',async()=>{
 for(const mode of ['missing','duplicate','no new question']){
  await assert.rejects(createWorksheet(rubric,[topic],()=>{},{
   retrieve:async()=>({questions:[candidate(1,'')],warnings:[]}),
   generate:async()=>({usage:null,result:{questions:mode==='missing'?[]:Array.from({length:15},(_,i)=>({
    id:mode==='duplicate'?'1':String(i+1),question:mode==='no new question'&&i===1?'':`Practice question ${i}?`,
    answer:'Answer',markingGuidance:'One mark',marks:1,difficulty:'practice'
   }))}})
  }),/No (partial )?worksheet accepted\./);
 }
});
test('case bank includes shared text and rejects incomplete choice sets',()=>{
 const paper={title:'CBSE case bank',url:'https://cbseacademic.nic.in/example.pdf'};
 const passage='The patient described her diet during the visit.';
 const page=['Read the following text and answer the following questions on the basis of the same:',passage,'Q.1 Which vitamins are involved?','(A) Alpha','(B) Beta','(C) Gamma','(D) Delta','Q.2 Which vitamins are missing?','(A) One','(B) Two'].join('\n');
 const results=extractPaperQuestions(page,paper,topic);
 assert.equal(results.length,1);assert.ok(results[0].question.startsWith(passage));assert.ok(results[0].question.endsWith('(D) Delta'));
});
test('senior secondary catalogues distinguish XI exemplars from XII banks and papers',()=>{
 const {boardIndexes,papersIn}=require('../dist/services/boardCatalog');
 const xi={...rubric,classLevel:'XI',subject:'Mathematics'};
 const indexes=boardIndexes(xi);
 assert.ok(!indexes.some(i=>i.kind==='bank'||i.kind==='previous'));
 const html='<a href="/pdf/publication/exemplarproblem/classXI/mathematics/unit.pdf">Sets</a><a href="/pdf/publication/exemplarproblem/classXII/mathematics/unit.pdf">Sets</a>';
 const found=papersIn(indexes.find(i=>i.kind==='exemplar'),html,xi,[{lesson:'Sets',subtopic:'Union'}]);
 assert.equal(found.length,1);assert.match(found[0].url,/classXI\//);
 const xii=boardIndexes({...xi,classLevel:'12'});
 assert.ok(['bank','sample','previous'].every(kind=>xii.some(index=>index.kind===kind)));
});
