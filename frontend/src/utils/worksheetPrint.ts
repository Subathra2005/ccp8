import pattern from '../../../backend/src/services/worksheetMathPattern.json';
import katex from 'katex';
import type { Worksheet } from '../types/evaluation';
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
function formula(source:string, displayMode:boolean) {
  // Older generated answers sometimes retain a second JSON escape layer.
  const tex=source.includes("\\begin{") && !source.includes("\\\\begin{") ? source.trim() : source.trim().replace(/\\\\(?=[a-zA-Z]+)/g,"\\");
  try {
    return katex.renderToString(tex,{displayMode,throwOnError:true,trust:false,strict:"ignore",maxExpand:500});
  } catch {
    return escape(source);
  }
}

function prose(text:string):string {
  return text.split("\n").map(line=>{
    // Keep bare standalone LaTeX intact, particularly cases and text commands.
    if (/^\s*\\(?:lim|frac|dfrac|begin|sqrt|int|sum)\b/.test(line) &&
        !/\s[a-zA-Z]{3,}\s/.test(line))
      return formula(line,true);
    return line.split(new RegExp(pattern,"g")).map((piece,i)=>
      i%2 && /[a-zA-Z0-9\\]/.test(piece) && /[\\^_=<>|]|[a-z]\([a-z]\)/i.test(piece)
        ? formula(piece,false) : escape(piece)
    ).join("");
  }).join("<br>");
}

export function mathHtml(text:string):string {
  // Resolve paired delimiters before applying the legacy bare-expression heuristic.
  const normalized=text.replace(/\\\\(?=[()[\]])/g,"\\");
  const paired=/(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$[^$]+?\$)/g;
  return normalized.split(paired).map((piece,i)=>{
    if(!(i%2)) return prose(piece);
    const block=piece.startsWith("$$")||piece.startsWith("\\[");
    const n=block||piece.startsWith("\\(")?2:1;
    return formula(piece.slice(n,-n),block);
  }).join("");
}
export function worksheetDocument(worksheet:Worksheet,teacher:boolean):string {
  return `<h1>${escape(worksheet.title)}${teacher?' — Teacher key':''}</h1>
    <p>${teacher?'Reviewed teaching copy':'Name: ____________________  Date: ____________'}</p>
    <p>15 questions · ${worksheet.questions.reduce((s,q)=>s+q.marks,0)} marks</p>
    ${teacher?'<p>Generated/adapted practice: verify alternative correct answers during marking.</p>':'<p>Answer all questions. Show working where appropriate.</p>'}
    ${worksheet.questions.map(q=>`<section class="question"><h2>${escape(q.id)}. ${escape(q.lesson)} — ${escape(q.subtopic)} (${q.marks} marks)</h2><div>${mathHtml(q.question)}</div>
      ${teacher?`<p><strong>Answer / expected points</strong></p><div>${mathHtml(q.answer)}</div><p><strong>Marking guidance</strong></p><div>${mathHtml(q.markingGuidance)}</div><p>${q.origin==='retrieved'?'Retrieved/adapted question':'AI-generated question'} · ${q.answerOrigin==='source'?'Source answer':'AI-generated answer'} · ${escape(q.difficulty)}${q.teacherEdited?" · Teacher edited":""}</p>`:'<div class="answer-space"></div>'}
      ${q.source?`<p class="source">Source: ${escape(q.source.title)} — ${escape(q.source.url)} · ${escape(q.source.license)}</p>`:''}</section>`).join('')}`;
}
export async function printWorksheet(worksheet:Worksheet,teacher:boolean) {
  if(!worksheet.reviewed)throw new Error('Approve the worksheet before printing.');
  const label=teacher?'Teacher answer key PDF':'Student worksheet PDF';
  return printDocument(label,worksheet.title+(teacher?' — Teacher key':''),worksheetDocument(worksheet,teacher));
}
export function printNotes(title:string,goal:string,notes:string) {
  return printDocument('Lesson notes PDF',title,'<h1>'+escape(title)+'</h1><p>'+mathHtml(goal)+'</p><div>'+mathHtml(notes)+'</div>');
}
async function printDocument(label:string,title:string,html:string) {
  const iframe=document.createElement('iframe');
  iframe.title=label;
  iframe.style.cssText='position:fixed;left:-10000px;top:0;width:900px;height:1000px;';
  document.body.appendChild(iframe);
  const doc=iframe.contentDocument!;
  const styles=Array.from(document.querySelectorAll('style,link[rel="stylesheet"]')).map(el=>el.outerHTML).join('');
  doc.open();doc.write(`<!doctype html><html><head><meta charset="UTF-8"><title>${escape(title)}</title>${styles}<style>
    body{background:white!important;color:#111;margin:0;font:12pt system-ui,sans-serif;line-height:1.5;padding:1cm;}
    h1{font-size:20pt}h2{font-size:13pt}.question{break-inside:avoid;margin:1em 0 2em}.answer-space{height:5cm}.source{font-size:8pt;overflow-wrap:anywhere}footer{font-size:9pt}.katex-display{overflow:visible!important}
    @page{size:A4;margin:15mm}@media print{body{padding:0}.question{break-inside:avoid}}
    </style></head><body>${html}</body></html>`);doc.close();
  // Keep print markup separate: student documents never contain answer/marking fields.
  await new Promise<void>(resolve=>{if(doc.readyState==='complete')resolve();else iframe.onload=()=>resolve();});
  await doc.fonts.ready;
  iframe.contentWindow!.focus();iframe.contentWindow!.print();
  setTimeout(()=>iframe.remove(),60000);
}
