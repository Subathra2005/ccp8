const test = require('node:test');
const assert = require('node:assert/strict');
const {reviewMarks} = require('../dist/services/markReview');
const questions = ['1','2'].map(id=>({id,maximumMarks:2,criteria:['a','b'].map(id=>({id,maximumMarks:1}))}));
const rubric = {questions,totalMarks:2,choiceGroups:[{questionIds:['1','2'],choose:1}]};
const sheet = {warnings:[],questions:questions.map(q=>({
  questionNumber:q.id,maximumMarks:2,obtainedMarks:null,manualReviewRequired:true,
  criteria:q.criteria.map(c=>({...c,obtainedMarks:null}))
}))};
const edit = (questionNumber,a,b) => ({revision:0,questionNumber,marks:[{id:'a',mark:a},{id:'b',mark:b}]});
test('resolve split marks, reselect choices and keep the original AI awards',()=>{
  const one=reviewMarks(sheet,rubric,edit('1',0,1));
  assert.equal(one.totalMarks,null);
  assert.equal(one.questions[0].counted,null);
  const both=reviewMarks(one,rubric,edit('2',1,0.5));
  assert.equal(both.totalMarks,1.5);
  assert.equal(both.questions[1].counted,true);
  const tie=reviewMarks(both,rubric,edit('1',0.5,1));
  assert.equal(tie.questions[0].counted,true);
  assert.equal(tie.questions[0].criteria[0].originalMarks,null);
  assert.equal(tie.percentage,75);
  assert.equal(sheet.questions[0].obtainedMarks,null);
  both.warnings=['Unmatched model question'];
  assert.equal(reviewMarks(both,rubric,edit('1',1,1)).totalMarks,null);
});
test('reject malformed or out-of-range awards without partial writes',()=>{
  for (const value of [-1,1.01,NaN,Infinity,'1',null,0.00001])
    assert.throws(()=>reviewMarks(sheet,rubric,edit('1',1,value)));
  const duplicate=edit('1',1,1);
  duplicate.marks[1].id='a';
  assert.throws(()=>reviewMarks(sheet,rubric,duplicate));
  assert.throws(()=>reviewMarks(sheet,rubric,edit('3',0,1)));
  assert.equal(sheet.questions[0].criteria[0].obtainedMarks,null);
});
