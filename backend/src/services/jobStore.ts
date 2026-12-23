import { database } from "./database";
import { mkdtempSync } from "node:fs";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Rubric, FinalEvaluation, SheetResult, Worksheet } from "../types/evaluation";
export interface Session {
  id: string;
  owner: string;
  directory: string;
  pages: number;
  rubric?: Rubric;
  draft?: {convertedText?:string;rubric:Rubric;warnings:string[]};
  batches?: string[];
  filenames?:Record<string,string>;
  deliveries?: {worksheetId:string;recipient:string;date:number}[];
  evaluations: Record<string, FinalEvaluation>;
  worksheets: Record<string, Worksheet>;
  expires: number;
  busy: boolean;
}
interface Job {
  id: string;
  owner: string;
  status: "queued" | "running" | "completed" | "failed";
  message: string;
  data?: unknown;
  expires: number;
}
const sessions = new Map<string, Session>();
const jobs = new Map<string, Job>();
const TTL = 2 * 60 * 60 * 1000;
let tail: Promise<void> = Promise.resolve();
let pending = 0;
export function saveSession(s:Session){
  const {directory,busy,...state}=s;
  database().prepare("INSERT OR REPLACE INTO schemes VALUES (?,?,?,?)").run(s.id,s.owner,Date.now(),JSON.stringify(state));
}
export function saveDocument(s:Session,name:string,body:Buffer){
  database().prepare("INSERT INTO documents VALUES (?,?,?,?)").run(randomUUID(),s.id,name,body);
}
function saveJob(j:Job){
  database().prepare("INSERT OR REPLACE INTO teacher_jobs VALUES (?,?,?)").run(j.id,j.owner,JSON.stringify(j));
}
export async function createSession(bytes: Buffer, pages: number, owner: string, originalName:string) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "ccp8-"));
  const session: Session = {
    id: randomUUID(),
    owner,
    directory,
    pages,
    expires: Date.now() + TTL,
    busy: true,
    evaluations: {}, worksheets: {},
  };
  try {
    saveDocument(session, originalName, bytes);
  } catch {
    await fs.rm(directory, { recursive: true, force: true });
    throw new Error("Could not retain answer key.");
  }
  sessions.set(session.id, session);
  return session;
}
export function getSession(id: string, owner: string) {
  let session = sessions.get(id);
  if(!session){
    const row=database().prepare("SELECT state FROM schemes WHERE id=? AND owner=?").get(id,owner);
    if(row){
      const directory=mkdtempSync(path.join(os.tmpdir(),"ccp8-"));
      session={...JSON.parse(String(row.state)),directory,busy:false} as Session;
      sessions.set(id,session);
    }
  }
  if(!session || session.owner!==owner)throw Error("Marking session unavailable.");
  session.expires = Date.now() + TTL;
  return session;
}
export function enqueue(
  owner: string,
  message: string,
  run: (update: (s: string) => void) => Promise<unknown>,
): string {
  if (pending >= 5)
    throw new Error("Evaluation queue is full. Please try again later.");
  const id = randomUUID();
  const job: Job = {
    id,
    owner,
    status: "queued",
    message,
    data: undefined,
    expires: Date.now() + TTL,
  };
  jobs.set(id, job);
  saveJob(job);
  pending++;
  tail = tail.then(async () => {
    job.status = "running";
    try {
      job.data = await run((s) => {
        job.message = s;
      });
      job.status = "completed";
      job.message = "Completed";
    } catch (error) {
      job.status = "failed";
      job.message =
        error instanceof Error ? error.message : "Processing failed.";
    } finally {
      saveJob(job);
      pending--;
      job.expires = Date.now() + TTL;
    }
  });
  return id;
}
export function getJob(id: string, owner: string) {
  const live=jobs.get(id);
  if(live)return live.owner===owner?live:undefined;
  const row=database().prepare("SELECT state FROM teacher_jobs WHERE id=? AND owner=?").get(id,owner);
  if(!row)return;
  const job=JSON.parse(String(row.state)) as Job;
  if(["queued","running"].includes(job.status)){job.status="failed";job.message="Processing interrupted by server restart.";saveJob(job);}
  return job;
}
setInterval(() => {
  for (const [id, s] of sessions)
    if (!s.busy && s.expires < Date.now()) {
      sessions.delete(id);
      void fs
        .rm(s.directory, { recursive: true, force: true })
        .catch(console.error);
    }
  for (const [id, j] of jobs)
    if (["completed", "failed"].includes(j.status) && j.expires < Date.now())
      jobs.delete(id);
}, 60000).unref();

// Persist both views atomically. Only publish changes to live objects after commit.
export function saveReview(session: Session, id: string, result: FinalEvaluation) {
  const db = database();
  const evaluations = { ...session.evaluations, [id]: result };
  let batch: Job | undefined;
  let updated: unknown;
  for (const jobId of session.batches ?? []) {
    const job = getJob(jobId, session.owner);
    const data = job?.data as { results?: SheetResult[] } | undefined;
    if (!data?.results?.some(r => r.data?.evaluationId === id)) continue;
    batch = job;
    const results = data.results.map(r => r.data?.evaluationId === id ? { ...r, data: result } : r);
    updated = { ...data, results };
    break;
  }

  db.exec("BEGIN IMMEDIATE");
  try {
    saveSession({ ...session, evaluations });
    // Recovered evaluations can exist without a completed batch.
    if (batch) saveJob({ ...batch, data: updated });
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  if (batch) batch.data = updated;
  session.evaluations = evaluations;
}
