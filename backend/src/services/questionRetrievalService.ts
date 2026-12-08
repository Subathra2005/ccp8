import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {LearningTopic, Rubric, WorksheetQuestion} from '../types/evaluation';
import {boardIndexes, keywords, Paper, papersIn} from './boardCatalog';

export type Candidate = Omit<WorksheetQuestion,'id'> & {candidateId:string};
const exec=promisify(execFile);
const maxPdf=80*1024*1024;
async function download(url:string,limit:number,fetchImpl:typeof fetch,signal:AbortSignal) {
  const response=await fetchImpl(url,{redirect:'error',signal});
  if(!response.ok||!response.body)throw new Error('Source unavailable');
  const reader=response.body.getReader(), chunks:Uint8Array[]=[];
  let size=0;
  for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    size+=value.length;
    if(size>limit){await reader.cancel();throw new Error('Source too large');}
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

async function paperText(paper:Paper,fetchImpl:typeof fetch,signal:AbortSignal) {
  let bytes=await download(paper.url,maxPdf,fetchImpl,signal);
  const dir=await mkdtemp(join(tmpdir(),'ccp8-board-'));
  try {
    let member='';
    if(/\.zip$/i.test(new URL(paper.url).pathname)){
      const archive=join(dir,'paper.zip');
      await writeFile(archive,bytes);
      const list=await exec('unzip',['-Z1',archive],{timeout:5000,signal,maxBuffer:256*1024});
      member=list.stdout.split(/\r?\n/).find(name=>/\.pdf$/i.test(name)&&!name.startsWith('-')&&!name.includes('__MACOSX')&&!/[[\]*?]/.test(name))||'';
      if(!member)throw new Error('No PDF in archive');
      bytes=(await exec('unzip',['-p',archive,member],{encoding:'buffer',maxBuffer:maxPdf,timeout:8000,signal})).stdout;
    }
    if(bytes.subarray(0,5).toString()!=='%PDF-')throw new Error('Invalid source PDF');
    const file=join(dir,'source.pdf');
    await writeFile(file,bytes);
    const {stdout}=await exec('pdftotext',['-layout','-enc','UTF-8',file,'-'],{timeout:25000,maxBuffer:8*1024*1024,signal});
    return {text:stdout,member};
  } finally {await rm(dir,{recursive:true,force:true});}
}

// Read complete, numbered items from one physical page. Ambiguous layout falls through to gap generation.
export function extractPaperQuestions(text:string,paper:Paper,topic:LearningTopic,member=''):Candidate[] {
  const results:Candidate[]=[];
  const focus=keywords(topic.subtopic);
  if(!focus.length)return [];
  const keys = new Map<string,{chapter:string; concept:string; answer:string}>();
  for (const block of text.split(/^[ \t]*Question Code[ \t]+/mi).slice(1)) {
    const id = block.match(/^(SAS\w+)/)?.[1];
    const chapter = block.match(/Grade & Chapter Name[^\n]*?\|[ \t]*([^\n]+)/i)?.[1];
    const concept = block.match(/Concept \| Sub-concept[ \t]+([^\n]+)/i)?.[1] || '';
    // A single-line key bounded by the next rubric row can be used without guessing layout.
    const answer = block.match(/Full Credit \(Full Score\)[ \t]+([^\n]+)\r?\n[ \t]*(?:No Credit|Partial Credit)/i)?.[1]?.trim() || '';
    if(id && chapter)keys.set(id,{chapter,concept,answer});
  }
  const numbered=/^\s*(?:Q\s*\.?\s*(\d{1,3})[.):]?\s+|(\d{1,3})(?:[.)]\s+|\s{2,}))(.+)/i;
  for(const [pageIndex,page] of text.split('\f').entries()){
    if(/(?:^|\n)\s*(?:scoring key|marking scheme|answer key|solutions? to exercises)\s*(?:\n|$)/i.test(page))continue;
    if(/Question Code[ \t]+SAS/i.test(page))continue;
    const caseMarker = /read the (?:following|given) (?:text|passage) and answer the following questions on the basis of the\s+same\s*:/ig;
    const markers = [...page.matchAll(caseMarker)];
    const casePage = /read the (?:following|given) (?:text|passage|case)/i.test(page);
    if(casePage && markers.length !== 1)continue;
    const lines=page.split(/\r?\n/);
    const firstQuestion = lines.findIndex(line=>numbered.test(line));
    const passage = casePage ? lines.slice(0,firstQuestion).join('\n').split(caseMarker)[1]?.trim().replace(/\s+/g,' ') : '';
    if(casePage && (!passage || passage.length>2600 || !/[.!?]$/.test(passage)))continue;
    for(let i=0;i<lines.length;i++){
      const item=lines[i].match(numbered);
      if(!item)continue;
      const parts=[item[3].trim()];
      let j=i+1;
      for(;j<lines.length;j++){
        const next=lines[j].trim();
        if(!next && casePage)continue;
        if(!next||numbered.test(lines[j])||/^(?:_{3}|copyright|SAS\d|page\s+\d|section\s+[A-Z]|answers?\b|solution\b)/i.test(next))break;
        parts.push(next);
      }
      const after = lines.slice(j).find(line=>line.trim())?.trim() || '';
      if(/^(?:\(?[A-D][.)]|\([ivx]+\)|\([a-d]\))\s/i.test(after))continue;
      let question=parts.join(' ');
      if(/[\x00-\x08\x0b-\x1f\ufffd]/.test(question))continue;
      if(casePage){
        const choices = parts.filter(line=>/^\([a-d]\)\s+/i.test(line));
        if(choices.map(line=>line[1].toUpperCase()).join('')!=='ABCD' ||
          choices[3]!==parts[parts.length-1] || /figure|diagram|\ufffd/i.test(question))continue;
      } else {
      if(/^[a-z]/.test(question)||/^What is ∠\w+ in the triangle \w+\?$/i.test(question)||question.length<18||question.length>1600||!/[?.!।]$/.test(question)||
        /\b(?:above|below|following|figure|passage|shown|case study|options|according to the text)\b|_{3}|\ufffd|\.{4}|\s{5,}|(?:^|\s)\(?[a-d][.)]\s/i.test(question)||
        !/[?]|\b(?:find|explain|calculate|describe|define|write|give|prove|evaluate|determine|solve|state|compare|list|draw)\b/i.test(question))continue;
      }
      const code=lines[i-1]?.trim();
      const key=keys.get(code);
      if(key && !keywords(topic.lesson).some(w=>keywords(key.chapter).includes(w)))continue;
      const terms=new Set(keywords(question));
      if(!focus.every(w=>terms.has(w)))continue;
      if(passage)question=passage+'\n\n'+parts.join('\n');
      const pageNumber=pageIndex+1, number=item[1]||item[2];
      results.push({candidateId:paper.url+'#'+pageNumber+'-'+number,topicId:topic.id,lesson:topic.lesson,subtopic:topic.subtopic,
        question,answer:key?.answer||'',markingGuidance:key?.answer?'Full-credit criterion from the source scoring key.':'',
        marks:1,difficulty:'practice',origin:'retrieved',answerOrigin:key?.answer?'source':'generated',
        source:{title:[paper.title,member,'PDF p. '+pageNumber,'Q'+number].filter(Boolean).join(' · '),
          url:paper.url+(member?'':'#page='+pageNumber),license:'Source publisher terms apply'}});
    }
  }
  return results;
}

export async function retrieveQuestions(rubric:Rubric,topics:LearningTopic[],fetchImpl:typeof fetch=fetch) {
  const warnings:string[]=[], questions:Candidate[]=[];
  const indexes=boardIndexes(rubric);
  if(!indexes.length)return {questions,warnings:['No official question catalogue configured for this board and class. Specify CBSE or Tamil Nadu and a class number for board retrieval.']};
  const deadline=AbortSignal.timeout(60000);
  const catalogues=await Promise.all(indexes.map(async index=>{
    try {
      const signal=AbortSignal.any([deadline,AbortSignal.timeout(12000)]);
      const bytes=await download(index.url,3*1024*1024,fetchImpl,signal);
      return papersIn(index,bytes.toString('utf8'),rubric,topics);
    } catch {warnings.push(index.label+' catalogue unavailable.');return [];}
  }));
  const papers=new Map<string,Paper>();
  for(const paper of catalogues.flat().sort((a,b)=>b.rank-a.rank))if(!papers.has(paper.url))papers.set(paper.url,paper);
  const seen=new Set<string>();
  for(const paper of [...papers.values()].slice(0,10)){
    if(deadline.aborted)break;
    try {
      const {text,member}=await paperText(paper,fetchImpl,AbortSignal.any([deadline,AbortSignal.timeout(35000)]));
      for(const topic of topics){
        for(const candidate of extractPaperQuestions(text,paper,topic,member)){
          const signature=candidate.question.toLowerCase();
          if(!seen.has(signature)){seen.add(signature);questions.push(candidate);}
        }
      }
      if(topics.every((topic,i)=>questions.filter(q=>q.topicId===topic.id).length>=Math.ceil((15-i)/topics.length)))break;
    } catch {warnings.push('Could not read '+paper.title+'.');}
  }
  if(!questions.length)warnings.push('No matching self-contained question found in the selected official sources. Worksheet gaps require generated practice.');
  return {questions,warnings:[...new Set(warnings)]};
}
