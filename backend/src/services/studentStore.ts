import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import type { Worksheet } from "../types/evaluation";

export interface Step {
  title: string;
  goal: string;
  notes: string;
}
export interface Item {
  prompt: string;
  options: string[];
  key: string;
}
export interface Test {
  id: string;
  kind: "MCQ" | "Summative";
  items: Item[];
  status: "ready" | "active" | "submitted";
  heartbeat: number;
  started: number;
  answers?: string[];
}
export interface Road {
  id: string;
  topic: string;
  language: string;
  video: string;
  formats: string;
  level: string;
  minutes: number;
  steps: Step[];
  index: number;
  phase: "MCQ" | "Summative";
  lockedUntil: number;
  test?: Test;
  archived: boolean;
}
export interface Result {
  id: string;
  road: string;
  title: string;
  kind: string;
  date: number;
  score: number | null;
  max: number;
  feedback: string;
  duration: number;
}
export interface State {
  roads: Road[];
  results: Result[];
  worksheets: Record<string, Worksheet>;
}
let db: DatabaseSync;
function database() {
  if (!db) {
    const file = resolve(
      process.env.STUDENT_DB || "student-data/workspace.sqlite",
    );
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    db = new DatabaseSync(file);
    db.exec(
      "CREATE TABLE IF NOT EXISTS students(email TEXT PRIMARY KEY, state TEXT NOT NULL)",
    );
  }
  return db;
}
function load(email: string): State {
  const row = database()
    .prepare("SELECT state FROM students WHERE email=?")
    .get(email.toLowerCase());
  return row
    ? JSON.parse(String(row.state))
    : { roads: [], results: [], worksheets: {} };
}
export function change<T>(email: string, fn: (s: State) => T): T {
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    const s = load(email);
    const value = fn(s);
    db.prepare("INSERT OR REPLACE INTO students VALUES (?,?)").run(
      email.toLowerCase(),
      JSON.stringify(s),
    );
    db.exec("COMMIT");
    return value;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export function lock(s: State, r: Road, when: number) {
  if (r.test?.status !== "active") return;
  s.results.unshift({
    id: r.test.id,
    road: r.id,
    title: r.steps[r.index].title,
    kind: r.phase,
    date: when,
    score: null,
    max: r.test.items.length,
    feedback: "Test interrupted. Four-hour study lock.",
    duration: Math.max(0, when - r.test.started),
  });
  r.lockedUntil = when + 4 * 3600000;
  delete r.test;
}
export function state(email: string) {
  const s = load(email);
  if (
    s.roads.some(
      (r) =>
        r.test?.status === "active" && Date.now() - r.test.heartbeat > 90000,
    )
  ) {
    change(email, (current) => {
      for (const r of current.roads)
        if (
          r.test?.status === "active" &&
          Date.now() - r.test.heartbeat > 90000
        )
          lock(current, r, r.test.heartbeat + 90000);
    });
    return load(email);
  }
  return s;
}
export function assign(email: string, w: Worksheet) {
  change(email, (s) => {
    s.worksheets[w.reviewId!] = w;
  });
}
export function history(
  title: string,
  score: number | null,
  max: number,
  feedback: string,
): Result {
  return {
    id: randomUUID(),
    road: "",
    title,
    kind: "Worksheet",
    date: Date.now(),
    score,
    max,
    feedback,
    duration: 0,
  };
}
