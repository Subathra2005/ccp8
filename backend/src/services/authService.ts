import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { Request, Response, NextFunction } from "express";

type Role = "teacher" | "student";
type Account = { email: string; role: Role };
const deriveKey = promisify(scrypt);
const cookieName = "ccp8_session";
const sessionLifetime = 8 * 60 * 60 * 1000;
const attemptWindow = 15 * 60 * 1000;
const sessions = new Map<string, { account: Account; expires: number }>();
const attempts = new Map<string, { count: number; expires: number }>();

export function normalizeEmail(value: unknown): string | undefined {
  if (typeof value !== "string" || /[\r\n]/.test(value)) return;
  const email = value.trim();
  if (email.length <= 254 && /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email)) {
    return email;
  }
}

function loadAccounts() {
  const accounts = new Map<string, { account: Account; salt: Buffer; hash: Buffer }>();
  const configured: unknown = JSON.parse(process.env.AUTH_ACCOUNTS || "[]");
  if (!Array.isArray(configured)) throw new Error("AUTH_ACCOUNTS must be a JSON array.");
  for (const entry of configured) {
    const email = normalizeEmail(entry?.email)?.toLowerCase();
    const role = entry?.role;
    const credential = typeof entry?.passwordHash === "string" &&
      /^([\da-f]{32}):([\da-f]{128})$/i.exec(entry.passwordHash);
    if (!email || (role !== "teacher" && role !== "student") || !credential || accounts.has(email)) {
      throw new Error("AUTH_ACCOUNTS contains an invalid or duplicate account.");
    }
    accounts.set(email, {
      account: { email, role },
      salt: Buffer.from(credential[1], "hex"),
      hash: Buffer.from(credential[2], "hex"),
    });
  }
  return accounts;
}

const accounts = loadAccounts();
const dummySalt = randomBytes(16);
const dummyHash = randomBytes(64);

function sessionToken(req: Request) {
  return req.headers.cookie?.match(/(?:^|;\s*)ccp8_session=([\da-f]{64})(?:;|$)/)?.[1] ?? "";
}

function accountFor(req: Request) {
  const session = sessions.get(sessionToken(req));
  if (session && session.expires > Date.now()) return session.account;
}

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.AUTH_COOKIE_SECURE === "true",
    path: "/api",
  };
}

export async function login(req: Request, res: Response) {
  const { email, password, role } = req.body ?? {};
  const address = normalizeEmail(email);
  if (typeof password !== "string" || !password || password.length > 256 ||
      (role !== "teacher" && role !== "student") || !address) {
    return res.status(400).json({ message: "Enter your email and password." });
  }
  const ip = req.ip ?? "unknown";
  const now = Date.now();
  const previous = attempts.get(ip);
  const limit = previous && previous.expires > now ? previous : { count: 0, expires: now + attemptWindow };
  if (limit.count >= 10) {
    return res.status(429).json({ message: "Too many sign-in attempts. Try again in 15 minutes." });
  }
  attempts.set(ip, limit);
  limit.count++;
  const record = accounts.get(address.toLowerCase());
  const hash = (await deriveKey(password, record?.salt ?? dummySalt, 64)) as Buffer;
  if (!timingSafeEqual(hash, record?.hash ?? dummyHash) || !record || record.account.role !== role) {
    return res.status(401).json({ message: "Email or password is incorrect for this sign-in." });
  }

  limit.count--;
  sessions.delete(sessionToken(req));
  const token = randomBytes(32).toString("hex");
  sessions.set(token, { account: record.account, expires: Date.now() + sessionLifetime });
  res.cookie(cookieName, token, { ...cookieOptions(), maxAge: sessionLifetime });
  return res.json({ account: record.account });
}

export function currentAccount(req: Request, res: Response) {
  return res.json({ account: accountFor(req) ?? null });
}

export function logout(req: Request, res: Response) {
  sessions.delete(sessionToken(req));
  res.clearCookie(cookieName, cookieOptions());
  return res.json({ account: null });
}

export function requireTeacher(req: Request, res: Response, next: NextFunction) {
  const account = accountFor(req);
  if (!account) return res.status(401).json({ message: "Sign in to continue." });
  if (account.role !== "teacher") return res.status(403).json({ message: "Teacher sign-in required." });
  res.locals.teacherEmail = account.email;
  return next();
}

setInterval(() => {
  const now = Date.now();
  for (const [key, session] of sessions) if (session.expires <= now) sessions.delete(key);
  for (const [key, limit] of attempts) if (limit.expires <= now) attempts.delete(key);
}, 60_000).unref();

export function requireStudent(req: Request, res: Response, next: NextFunction) {
  const account = accountFor(req);
  if (!account) return res.status(401).json({message:"Sign in to continue."});
  if (account.role !== "student") return res.status(403).json({message:"Student sign-in required."});
  res.locals.studentEmail = account.email;
  next();
}
