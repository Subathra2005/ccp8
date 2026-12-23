const {test}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const {spawn}=require('node:child_process');
const {randomBytes,scryptSync}=require('node:crypto');
function pdf(){
 const stream='BT /F1 12 Tf 30 150 Td (Total marks 40. Q1: example answer.) Tj ET';
 const objs=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
 let content='%PDF-1.4\n';const offsets=[0];objs.forEach((o,i)=>{offsets.push(Buffer.byteLength(content));content+=`${i+1} 0 obj\n${o}\nendobj\n`;});
 const xref=Buffer.byteLength(content);content+=`xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;return Buffer.from(content);
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function freePort(){const s=http.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const p=s.address().port;await new Promise(r=>s.close(r));return p;}
const models = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'];
for (const model of models) {
 test(`Teacher web flow with ${model} preserves grading, protects jobs and emails approved worksheets`,
  {timeout:30000}, () => testTeacherFlow(model));
}
async function testTeacherFlow(model) {
 const fs=require('node:fs/promises'); const os=require('node:os'); const path=require('node:path');
 const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'ccp8-test-'));
 let calls=0;let generatedCalls=0;let mode='valid';
 const mock=http.createServer(async(req,res)=>{
  if(req.url==='/catalogue'){res.end('<html></html>');return;}
  let body='';for await(const chunk of req)body+=chunk;
  const data=JSON.parse(body);
  assert.equal(data.model,model);
  if(data.input[0].type==='text'){generatedCalls++;const ids=data.response_format.schema.properties.questions.items.properties.id.enum;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({status:'completed',output_text:JSON.stringify({questions:ids.map(id=>({id,question:`Explain vitamin example ${id} using ${String.raw`$\frac{1}{2}$`}?`,answer:'Teacher solution',markingGuidance:'One mark for explanation',marks:1,difficulty:'practice'}))}),usage:{total_tokens:50}}));return;}
  calls++;
  assert.equal(req.url,'/interactions');
  assert.equal(data.store,false);assert.equal(req.headers['x-goog-api-key'],'test-secret');
  assert.equal(data.input[0].data,pdf().toString('base64'));
  assert.ok(data.input[1].text.includes('Teacher corrected answer'));
  assert.ok(data.input[1].text.includes('"maximumMarks":4'));
  if(mode==='quota'){res.writeHead(429,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{message:'test-secret quota exhausted'}}));return;}
  const question={question:'1',status:'assessed',source_pages:[1],student_steps_latex:['x=1'],uncertain_symbols:[],method_assessment:'Valid alternate method',final_answer_assessment:'Correct',diagram_assessment:'Not applicable',brief_marking_reason:'Valid working',review_required:mode==='uncertain',criteria:[{id:'Q1',awarded_marks:4,reason:'Correct'}]};
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify({status:'completed',output_text:JSON.stringify({questions:mode==='missing'?[]:mode==='duplicate'?[question,{...question,question:'Q1'}]:mode==='unknown'?[question,{...question,question:'99'}]:[question]}),usage:{total_tokens:100}}));
 });
 await new Promise(r=>mock.listen(0,'127.0.0.1',r));const port=await freePort();
 // Stub external providers inside this test process only.
 const preload=path.join(temporary,'mock.cjs');
 const sentMail=path.join(temporary,'sent.json');
 await fs.writeFile(preload,`
  const original=global.fetch;
  global.fetch=(url,opts)=>original(['cbseacademic.nic.in','ncert.nic.in','www.cbse.gov.in'].includes(new URL(url).hostname)?'http://127.0.0.1:${mock.address().port}/catalogue':url==='https://generativelanguage.googleapis.com/v1beta/interactions'?'http://127.0.0.1:${mock.address().port}/interactions':url,opts);
  const mail=require(require.resolve('nodemailer',{paths:[process.cwd()]}));
  mail.createTransport=options=>{
   require('node:assert/strict').equal(options.requireTLS,true);
   return {async sendMail(message){
    if(message.to.address==='reject@example.test')throw new Error('Private SMTP response');
    await require('node:fs/promises').writeFile(${JSON.stringify(sentMail)},JSON.stringify(message));
    return {accepted:[message.to.address]};
   }};
  };
 `);
 const accounts=[['teacher@example.test','teacher'],['second@example.test','teacher'],['student@example.test','student']].map(([email,role])=>{
  const salt=randomBytes(16);
  return {email,role,passwordHash:`${salt.toString('hex')}:${scryptSync('test-password',salt,64).toString('hex')}`};
 });
 const startServer=()=>spawn(process.execPath,['--require',preload,'dist/server.js'],{
  cwd:path.resolve(__dirname,'..'),
  env:{...process.env,STUDENT_DB:path.join(temporary,'test.sqlite'),PORT:String(port),GEMINI_API_KEY:'test-secret',GEMINI_MODEL:model,AUTH_ACCOUNTS:JSON.stringify(accounts),
   SMTP_HOST:'smtp.example.test',SMTP_PORT:'587',SMTP_USER:'mail-user',SMTP_PASSWORD:'mail-password',SMTP_FROM:'school@example.test'},
  stdio:'pipe'
 });
 let child=startServer();
 let logs='';child.stderr.on('data',c=>logs+=c);const base=`http://127.0.0.1:${port}/api`;
 let cookie;
 const request=(pathname,options={},session=cookie)=>fetch(base+pathname,{
  ...options,headers:{...options.headers,...(session?{Cookie:session}:{})}
 });
 function jsonPost(pathname,body,session,headers={}){
  return request(pathname,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)},session);
 }
 async function signIn(email,role,status=200){
  const reply=await jsonPost('/auth/login',{email,password:'test-password',role},'');
  assert.equal(reply.status,status);
  if(status!==200)return;
  assert.deepEqual((await reply.json()).account,{email,role});
  const issued=reply.headers.get('set-cookie');
  assert.match(issued,/HttpOnly/);
  assert.match(issued,/SameSite=Lax/);
  return issued.split(';')[0];
 }
 async function post(p,body){const response=await request(p,{method:'POST',body});assert.equal(response.status,202);return response.json();}
 async function poll(id){for(let i=0;i<200;i++){const j=await (await request('/jobs/'+id)).json();if(j.status==='completed')return j.data;if(j.status==='failed')throw new Error(j.message);await sleep(25);}throw new Error('Timed out');}
 try {
  for(let i=0;i<100;i++){try{if((await fetch(base+'/health')).ok)break;}catch{}await sleep(30);}
  const health=await (await fetch(base+'/health')).json();assert.equal(health.provider,'gemini');assert.equal(health.model,model);assert.ok(!JSON.stringify(health).includes('test-secret'),logs);
  assert.equal((await request('/jobs/unknown')).status,401);
  await signIn('student@example.test','teacher',401);
  const student=await signIn('student@example.test','student');
  const otherTeacher=await signIn('second@example.test','teacher');
  cookie=await signIn('teacher@example.test','teacher');
  assert.equal((await request('/jobs/unknown',{},student)).status,403);
  assert.equal((await request('/auth/session',{},student).then(r=>r.json())).account.role,'student');
  const form=new FormData();form.append('answerKey',new Blob(['Exam\nSUBJECT: Science\nCLASS: 8\nBOARD: CBSE\nTOTAL_MARKS: 2\nINTERNAL_CHOICES: none\nBEGIN_RECORD: Q1\nQUESTION_NUMBER: 1\nLESSON: Nutrition\nSUBTOPIC: Vitamins\nMARKS: 2\nQUESTION: Solve\nANSWER: Original\nEND_RECORD: Q1']),'key.txt');
  const {jobId}=await post('/schemes/extract',form);
  assert.equal((await request('/jobs/'+jobId,{},otherTeacher)).status,404);
  const draft=await poll(jobId);assert.equal(calls,0);
  draft.rubric.totalMarks=4;draft.rubric.questions[0].maximumMarks=4;draft.rubric.questions[0].criteria[0].maximumMarks=4;draft.rubric.questions[0].expectedAnswer='Teacher corrected answer';
  assert.equal((await request(`/schemes/${draft.sessionId}/approve`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({rubric:draft.rubric,confirmed:true})})).status,200);
  async function batch(count=1,bad=false){const f=new FormData();f.append('sessionId',draft.sessionId);for(let i=0;i<count;i++)f.append('answerSheets',new Blob([bad&&i===1?'not pdf':pdf()],{type:'application/pdf'}),`student${i}.pdf`);return poll((await post('/evaluate',f)).jobId);}
  let r=await batch(2,true);assert.equal(calls,1);assert.equal(r.results[0].data.totalMarks,4);assert.equal(r.results[0].data.provider,'gemini');assert.equal(r.results[0].data.usage.total_tokens,100);assert.equal(r.results[1].success,false);
  const evaluated=r.results[0].data;
  const endpoint = `/teacher/history/${draft.sessionId}/evaluations/${evaluated.evaluationId}/marks`;
  const question = evaluated.questions[0];
  const edit = {revision:0, questionNumber:question.questionNumber, marks:[{id:question.criteria[0].id,mark:2.5}]};
  assert.equal((await jsonPost(endpoint,edit,student)).status,403);
  assert.equal((await jsonPost(endpoint,edit,otherTeacher)).status,404);
  assert.equal((await jsonPost(endpoint,{...edit,totalMarks:4})).status,400);
  const corrected = await (await jsonPost(endpoint,edit)).json();
  assert.equal(corrected.totalMarks,2.5);
  assert.equal(corrected.percentage,62.5);
  assert.equal(corrected.learningReport.topics[0].earned,2.5);
  assert.equal(corrected.questions[0].criteria[0].originalMarks,4);
  assert.equal((await jsonPost(endpoint,edit)).status,409);
  assert.equal(calls,1);
  const worksheetBody={evaluationId:evaluated.evaluationId,topicIds:evaluated.learningReport.topics.map(t=>t.id)};
  const start=await request(`/schemes/${draft.sessionId}/worksheets`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(worksheetBody)});assert.equal(start.status,202);
  const sheet=(await poll((await start.json()).jobId)).worksheet;assert.equal(sheet.questions.length,15);assert.equal(sheet.generatedCount,15);assert.equal(generatedCalls,1);
  const wrong=await request(`/schemes/${draft.sessionId}/worksheets`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...worksheetBody,topicIds:['forged']})});assert.equal(wrong.status,400);
  const worksheetPath=`/schemes/${draft.sessionId}/worksheets/${sheet.id}`;
  const emailPath=worksheetPath+'/email';
  const sendBody={recipient:'student@example.test',reviewId:'draft'};
  assert.equal((await jsonPost(emailPath,sendBody,'')).status,401);
  assert.equal((await jsonPost(emailPath,sendBody,student)).status,403);
  assert.equal((await jsonPost(emailPath,sendBody,otherTeacher)).status,404);
  assert.equal((await jsonPost(emailPath,sendBody)).status,409);
  const approveSheet=await jsonPost(worksheetPath+'/approve',{questions:sheet.questions,confirmed:true});
  assert.equal(approveSheet.status,200);
  const {worksheet:approved}=await approveSheet.json();
  assert.equal(approved.reviewed,true);
  sendBody.reviewId=approved.reviewId;
  assert.equal((await jsonPost(emailPath,{...sendBody,reviewId:'stale'})).status,409);
  assert.equal((await jsonPost(emailPath,{...sendBody,recipient:'one@example.test,two@example.test'})).status,400);
  assert.equal((await jsonPost(emailPath,sendBody,cookie,{Origin:'https://other.example.test'})).status,403);
  await assert.rejects(fs.stat(sentMail),{code:'ENOENT'});
  const rejected=await jsonPost(emailPath,{...sendBody,recipient:'reject@example.test'});
  assert.equal(rejected.status,502);
  assert.doesNotMatch(JSON.stringify(await rejected.json()),/Private SMTP response/);
  assert.equal((await jsonPost(emailPath,sendBody)).status,200);
  const message=JSON.parse(await fs.readFile(sentMail,'utf8'));
  assert.equal(message.to.address,sendBody.recipient);
  assert.equal((message.text.match(/Explain vitamin example/g)||[]).length,15);
  assert.equal(message.attachments.length,16);
  assert.equal(Buffer.from(message.attachments.at(-1).content.data).subarray(0,5).toString(),"%PDF-");
  assert.match(message.html,/<img src="cid:equation-1.png@ccp8.worksheet"/);
  assert.deepEqual(message.attachments[0].content.data.slice(0,8),[137,80,78,71,13,10,26,10]);
  assert.doesNotMatch(message.html,/Teacher solution|One mark for explanation|student0\.pdf/);
  assert.doesNotMatch(message.text,/Teacher solution|One mark for explanation|student0\.pdf/);
  const inbox=await request('/student',{},student).then(r=>r.json());
  assert.equal(inbox.worksheets.length,1);
  assert.doesNotMatch(JSON.stringify(inbox),/Teacher solution|One mark for explanation/);
  const studentPdf=await request('/student/worksheets/'+inbox.worksheets[0].id+'/pdf',{},student);
  assert.equal(studentPdf.status,200);assert.match(studentPdf.headers.get('content-type'),/pdf/);
  const oversized=new FormData();oversized.append('sessionId',draft.sessionId);oversized.append('answerSheets',new Blob([Buffer.alloc(10*1024*1024+1)],{type:'application/pdf'}),'large.pdf');assert.equal((await request('/evaluate',{method:'POST',body:oversized})).status,413);
  mode='uncertain';r=await batch();assert.equal(r.results[0].data.totalMarks,null);assert.equal(r.results[0].data.questions[0].criteria[0].obtainedMarks,null);
  mode='missing';r=await batch();assert.equal(r.results[0].data.totalMarks,null);assert.equal(r.results[0].data.questions[0].status,'not_evaluated');
  mode='duplicate';r=await batch();assert.equal(r.results[0].success,true);assert.equal(r.results[0].data.questions[0].obtainedMarks,null);assert.match(r.results[0].data.questions[0].reason,/Duplicate/);
  mode='unknown';r=await batch();assert.equal(r.results[0].data.totalMarks,null);assert.ok(r.results[0].data.warnings.some(w=>w.includes('99')));
  mode='quota';const before=calls;r=await batch(3);assert.equal(calls,before+1);assert.ok(r.results.every(x=>!x.success));assert.match(r.results[1].message,/batch stopped/);assert.ok(!JSON.stringify(r).includes('test-secret'));
  if(model===models[0]){
    const registration={email:'new@example.test',password:'test-password',role:'student'};
    assert.equal((await jsonPost('/auth/signup',registration,'')).status,200);
    const code=JSON.parse(await fs.readFile(sentMail,'utf8')).text.match(/\b\d{6}\b/)[0];
    assert.equal((await jsonPost('/auth/signup',{...registration,code},'')).status,200);
    const exit=new Promise(resolve=>child.once('exit',resolve));child.kill();await exit;
    child=startServer();
    for(let i=0;i<150;i++){try{if((await fetch(base+'/health')).ok)break;}catch{}await sleep(30);}
    const archive=await request('/teacher/history/'+draft.sessionId).then(r=>r.json());
    assert.equal(archive.results.find(r=>r.data?.evaluationId===evaluated.evaluationId).data.totalMarks,2.5);
    assert.ok(archive.results.length && archive.worksheets.length && archive.deliveries.length && archive.documents.length);
    assert.equal(archive.worksheets[0].reviewed,true);
    assert.equal((await request('/teacher/history/'+draft.sessionId,{},otherTeacher)).status,404);
    assert.equal((await request('/teacher/documents/'+archive.documents[0].id,{},student)).status,403);
    assert.equal((await request('/teacher/documents/'+archive.documents[0].id)).status,200);
    assert.equal((await jsonPost('/auth/login',registration,'')).status,200);
  }
  assert.equal((await request('/auth/logout',{method:'POST'})).status,200);
  assert.equal((await request('/jobs/'+jobId)).status,401);
 } finally {if(child.exitCode===null&&child.signalCode===null){child.kill();await new Promise(r=>child.once('exit',r));}await new Promise(r=>mock.close(r));await fs.rm(temporary,{recursive:true,force:true});}
}
