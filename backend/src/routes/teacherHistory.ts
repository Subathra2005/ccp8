import type {SheetResult} from "../types/evaluation";
import { Router } from "express";
import {database} from "../services/database";
import {reviewMarks} from "../services/markReview";
import {getJob,getSession,saveReview} from "../services/jobStore";
const router=Router();
router.get("/history",(_req,res)=>{
  const rows=database().prepare("SELECT id,updated,json_extract(state,'$.draft.rubric.title') AS title FROM schemes WHERE owner=? ORDER BY updated DESC").all(res.locals.teacherEmail);
  res.json(rows);
});
router.get("/history/:id",(req,res)=>{
  const row=database().prepare("SELECT id FROM schemes WHERE id=? AND owner=?").get(req.params.id,res.locals.teacherEmail);
  if(!row)return res.sendStatus(404);
  const s=getSession(req.params.id,res.locals.teacherEmail);
  const documents=database().prepare("SELECT id,name FROM documents WHERE scheme=?").all(s.id);
  const results=(s.batches||[]).flatMap(id=>(getJob(id,s.owner)?.data as {results?:SheetResult[]})?.results||[]);
  const included=new Set(results.map(r=>r.data?.evaluationId));
  for(const [id,data] of Object.entries(s.evaluations))if(!included.has(id))results.push({filename:s.filenames?.[id]||"Recovered evaluation",success:true,data});
  res.json({sessionId:s.id,draft:s.draft,locked:s.rubric,results,worksheets:Object.values(s.worksheets),deliveries:s.deliveries||[],documents});
});
router.get("/documents/:id",(req,res)=>{
  const row=database().prepare("SELECT name,body FROM documents JOIN schemes ON documents.scheme=schemes.id WHERE documents.id=? AND schemes.owner=?").get(req.params.id,res.locals.teacherEmail);
  if(!row)return res.sendStatus(404);
  res.attachment(String(row.name)).send(Buffer.from(row.body as Uint8Array));
});

router.post("/history/:id/evaluations/:evaluationId/marks", (req, res) => {
  const { id, evaluationId } = req.params;
  let session;
  try {
    session = getSession(id, res.locals.teacherEmail);
  } catch {
    return res.status(404).json({ message: "Marking session unavailable." });
  }
  const current = session.evaluations[evaluationId];
  if (!session.rubric || current?.evaluationId !== evaluationId)
    return res.status(404).json({ message: "Evaluation unavailable." });
  if (session.busy || req.body?.revision !== (current.revision ?? 0))
    return res.status(409).json({ message: "Work in progress or marks changed. Reopen the sheet from Saved teacher work." });
  let result;
  try {
    result = reviewMarks(current, session.rubric, req.body);
  } catch (error) {
    return res.status(400).json({ message: error instanceof Error ? error.message : "Invalid marks." });
  }
  saveReview(session, evaluationId, result);
  return res.json(result);
});
export default router;
