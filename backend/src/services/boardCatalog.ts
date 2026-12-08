import {load} from 'cheerio';
import type {Rubric, LearningTopic} from '../types/evaluation';

export const roman = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
export function words(text: string): string[] {
  return (text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || [])
    .map(w => w.replace(/^(maths|math|mathematics)$/, 'mathematics').replace(/^(accounts)$/, 'accountancy'));
}
const stop = new Set(['the','of','and','in','on','to','a','an','for','with','using','introduction','basic','basics','properties','concepts','applications','problems']);
export function keywords(text: string) {
  return words(text).filter(w => !stop.has(w)).map(w => w === 'matrices' ? 'matrix' : w.length > 4 ? w.replace(/s$/, '') : w);
}
export type Paper = {title:string; url:string; rank:number};
type Kind = 'assessment'|'exemplar'|'bank'|'sample'|'skill'|'previous'|'scert'|'dge';
export type Index = {kind:Kind; url:string; label:string};
export function gradeOf(value='') {
  const token=value.trim().toUpperCase().replace(/^(?:GRADE|CLASS|STD\.?|STANDARD)\s*[-:]?\s*/,'').replace(/(\d)(?:ST|ND|RD|TH)$/,'$1');
  return /^\d{1,2}$/.test(token) ? Number(token) : roman.indexOf(token);
}
export function boardIndexes(r:Rubric): Index[] {
  const board=words(r.board||'').join(' '), g=gradeOf(r.classLevel);
  if(g<1||g>12)return [];
  const result:Index[]=[];
  const add=(kind:Kind,url:string,label:string)=>result.push({kind,url,label});
  if (/\bcbse\b|central board of secondary education/.test(board)) {
    const base='https://cbseacademic.nic.in/';
    if(g>=6&&g<=10)add('assessment',base+'cbe/assessment.html','CBSE competency bank');
    if(g>=6)add('exemplar','https://ncert.nic.in/exemplar-problems.php?ln=en','NCERT Exemplar');
    if(g===12)add('bank',base+'qbclass12.html','CBSE Class XII question bank');
    if(g===10||g===12){
      add('sample',base+'SQP_CLASS'+roman[g]+'_2026-27.html','CBSE 2026–27 sample paper');
      add('previous','https://www.cbse.gov.in/cbsenew/question-paper.html','CBSE previous examination');
    }
    if(g>=9)add('skill',base+'skill-education-sqp.html','CBSE skill sample paper');
  } else if (/tamil\s*nadu|\btn\b|samacheer|தமிழ்நாடு/.test(board)) {
    add('scert','https://emis3.tnschools.gov.in/api/get_scert_books','Tamil Nadu SCERT textbook');
    if(g===10||g===12)add('dge','https://dge.tn.gov.in/'+(g===10?'sslc':'hsc')+'.html','Tamil Nadu DGE examination');
  }
  return result;
}
export function papersIn(index:Index,body:string,r:Rubric,topics:LearningTopic[]):Paper[] {
  const g=gradeOf(r.classLevel), subject=words(r.subject||'');
  const matches=(label:string)=>subject.length>0&&subject.every(w=>words(label).includes(w));
  const papers:Paper[]=[];
  const add=(href:string,label:string,rank:number)=>{
    try {
      const url=new URL(href,index.url);
      const host=url.hostname.replace(/^www\./,'');
      const expected=new URL(index.url).hostname.replace(/^www\./,'');
      if(url.protocol!=='https:'||url.port||url.username||url.password||
        (host!==expected && !(index.kind==='scert'&&host==='d21mc000xink7q.cloudfront.net'&&url.pathname.startsWith('/scert/'))))return;
      if(!/\.(pdf|zip)$/i.test(url.pathname))return;
      papers.push({url:url.href,title:index.label+' · Class '+g+' · '+label,rank});
    } catch { /* Skip malformed catalogue links. */ }
  };
  if(index.kind==='scert'){
    function visit(value:unknown) {
      if(!value||typeof value!=='object')return;
      const book=value as Record<string,unknown>;
      if(typeof book.book_path==='string'){
        if(Number(book.class_id)===g&&matches(String(book.subject))&&
          String(book.medium_name).toLowerCase()===(r.language||'English').toLowerCase())
          add(book.book_path,String(book.subject)+' · '+String(book.term),3);
      } else Object.values(book).forEach(visit);
    }
    visit(JSON.parse(body).result);
    return papers;
  }
  const $=load(body);
  $('a[href]').each((_,a)=>{
    const el=$(a),href=el.attr('href')!,path=href.toLowerCase(),label=el.text().trim();
    if(!/\.(pdf|zip)(?:$|[?#])/i.test(href))return;
    const row=el.closest('tr').children('td').first().text().trim();
    switch(index.kind){
      case 'exemplar': {
        if(!new RegExp('/class(?:'+roman[g]+'|'+g+')/','i').test(path)||!matches(path)||/answer|solution/i.test(label))return;
        const terms=new Set(keywords(label));
        const overlap=Math.max(...topics.map(t=>keywords(t.lesson+' '+t.subtopic).filter(w=>terms.has(w)).length));
        if(overlap)add(href,(r.subject||'')+' · '+label,10+overlap);
        break;
      }
      case 'assessment':
        if(new RegExp('class\\s*[-:]?\\s*'+g+'\\b','i').test(label)&&matches(label))add(href,label,6);
        break;
      case 'bank': if(matches(label))add(href,label,6);break;
      case 'sample': if(label==='SQP'&&matches(row))add(href,row,5);break;
      case 'skill': if(path.includes('sqp_ms_'+roman[g].toLowerCase()+'/')&&label==='SQP'&&matches(el.closest('li').text()))add(href,r.subject||'',5);break;
      case 'previous':
        if(new RegExp('/(?:class[_-]?)?'+roman[g]+'/','i').test(path)&&matches(row))
          add(href,row+' · '+href.split('/').slice(-3,-1).join('/'),1);
        break;
      case 'dge': if(matches(label+' '+path))add(href,label+' · '+href.split('/').slice(-2,-1),4);break;
    }
  });
  return papers;
}
