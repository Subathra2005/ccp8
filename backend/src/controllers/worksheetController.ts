import {assign} from "../services/studentStore";
import {Request, Response} from 'express';
import { normalizeEmail } from "../services/authService";
import { MailUnavailable, sendWorksheetEmail } from "../services/worksheetMailService";
import {enqueue, getSession, saveSession} from '../services/jobStore';
import {createWorksheet,reviewWorksheet,worksheetContext} from '../services/worksheetService';
export function createWorksheetController(req:Request,res:Response) {
  let release:(()=>void)|undefined;
  try {
    const session=getSession(String(req.params.id), res.locals.teacherEmail);
    if(session.busy)throw new Error('Session is busy; wait for the current batch or worksheet.');
    if(!session.rubric)throw new Error('Approve the key first.');
    const evaluation=session.evaluations[String(req.body?.evaluationId)];
    if(!evaluation?.learningReport)throw new Error('Evaluation expired or not found for this session. Evaluate the sheet again.');
    const ids=req.body?.topicIds;
    if(!Array.isArray(ids)||!ids.length||ids.length>15||ids.some(id=>typeof id!=='string')||new Set(ids).size!==ids.length)throw new Error('Select 1–15 distinct mapped topics.');
    const topics=ids.map(id=>{
      const t=evaluation.learningReport!.topics.find(t=>t.id===id);
      if(!t)throw new Error('Unknown topic for this evaluation.');return t;
    });
    worksheetContext(session.rubric,topics);
    session.busy=true;release=()=>{session.busy=false;};
    const rubric=session.rubric;
    const jobId=enqueue(res.locals.teacherEmail, 'Preparing a 15-question worksheet',async update=>{
      try {
        const worksheet=await createWorksheet(rubric,topics,update);
        worksheet.evaluationId=evaluation.evaluationId;
        session.worksheets[worksheet.id]=worksheet;saveSession(session);
        return {worksheet};
      } finally {session.busy=false;session.expires=Date.now()+2*60*60*1000;}
    });
    return res.status(202).json({success:true,jobId});
  } catch(error) {
    release?.();return res.status(400).json({success:false,message:error instanceof Error?error.message:'Could not create worksheet.'});
  }
}
export function approveWorksheetController(req:Request,res:Response) {
  try {
    const session=getSession(String(req.params.id), res.locals.teacherEmail);
    if(session.busy)throw new Error('Session is busy.');
    const original=session.worksheets[String(req.params.worksheetId)];
    if(!original)throw new Error('Worksheet expired or not found.');
    const worksheet=reviewWorksheet(original,req.body?.questions,req.body?.confirmed);
    session.worksheets[worksheet.id]=worksheet;saveSession(session);
    return res.json({success:true,worksheet});
  } catch(error) {return res.status(400).json({success:false,message:error instanceof Error?error.message:'Invalid worksheet.'});}
}

export async function emailWorksheetController(req: Request, res: Response) {
  const recipient = normalizeEmail(req.body?.recipient);
  if (!recipient) return res.status(400).json({ message: "Enter one valid student email address." });

  let session;
  try {
    session = getSession(String(req.params.id), res.locals.teacherEmail);
  } catch {
    return res.status(404).json({ message: "Marking session expired or not found." });
  }
  const worksheet = session.worksheets[String(req.params.worksheetId)];
  if (!worksheet) return res.status(404).json({ message: "Worksheet expired or not found." });
  if (session.busy) return res.status(409).json({ message: "Wait for the current operation to finish." });
  if (!worksheet.reviewed || !worksheet.reviewId || worksheet.reviewId !== req.body?.reviewId) {
    return res.status(409).json({ message: "Approve the current version of the worksheet before emailing it." });
  }

  session.busy = true;
  try {
    await sendWorksheetEmail(worksheet, recipient);
    assign(recipient,worksheet);
    (session.deliveries??=[]).push({worksheetId:worksheet.id,recipient,date:Date.now()});saveSession(session);
    return res.json({ success: true });
  } catch (error) {
    if (error instanceof MailUnavailable) {
      return res.status(503).json({ message: error.message });
    }
    return res.status(502).json({ message: "The mail server did not confirm sending the worksheet." });
  } finally {
    session.busy = false;
  }
}
