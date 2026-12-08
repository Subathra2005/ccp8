import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
let db: DatabaseSync;
export function database() {
  if (!db) {
    const file = resolve(
      process.env.STUDENT_DB || "student-data/workspace.sqlite",
    );
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    db = new DatabaseSync(file);
    db.exec(
      `CREATE TABLE IF NOT EXISTS students(email TEXT PRIMARY KEY, state TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS accounts(email TEXT PRIMARY KEY, role TEXT NOT NULL, salt BLOB NOT NULL, hash BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS logins(token TEXT PRIMARY KEY,email TEXT NOT NULL,role TEXT NOT NULL,expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS schemes(id TEXT PRIMARY KEY,owner TEXT NOT NULL,updated INTEGER NOT NULL,state TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS documents(id TEXT PRIMARY KEY,scheme TEXT NOT NULL,name TEXT NOT NULL,body BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS teacher_jobs(id TEXT PRIMARY KEY,owner TEXT NOT NULL,state TEXT NOT NULL);`,
    );
  }
  return db;
}
