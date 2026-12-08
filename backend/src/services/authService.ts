import nodemailer from "nodemailer";
import {database} from "./database";
import { createHash,randomInt,randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { Request, Response, NextFunction } from "express";

type Role = "teacher" | "student";
type Account = { email: string; role: Role };
const deriveKey = promisify(scrypt);
const cookieName = "ccp8_session";
const sessionLifetime = 8 * 60 * 60 * 1000;
const attemptWindow = 15 * 60 * 1000;
const digest=(token:string)=>createHash("sha256").update(token).digest("hex");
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

const configured = loadAccounts();
for(const {account,salt,hash} of configured.values()){
  database().prepare("INSERT INTO accounts VALUES (?,?,?,?) ON CONFLICT(email) DO UPDATE SET role=excluded.role,salt=excluded.salt,hash=excluded.hash").run(account.email,account.role,salt,hash);
}
const registrationAttempts=new Map<string,{count:number;expires:number}>();
const challenges=new Map<string,{hash:string;expires:number;tries:number}>();
export async function signup(req:Request,res:Response){
  const email=normalizeEmail(req.body?.email)?.toLowerCase();
  const {password,role,code}=req.body||{};
  if(!email||typeof password!=="string"||password.length<8||password.length>256||!["student","teacher"].includes(role))
    return res.status(400).json({message:"Enter a valid email and a password of 8–256 characters."});
  if(database().prepare("SELECT email FROM accounts WHERE email=?").get(email))return res.status(409).json({message:"This email already has an account. Sign in."});
  const challenge=challenges.get(email);
  if(!code){
    const ip=req.ip||"unknown", previous=registrationAttempts.get(ip);
    const quota=previous&&previous.expires>Date.now()?previous:{count:0,expires:Date.now()+attemptWindow};
    if(quota.count>=10)return res.status(429).json({message:"Too many code requests. Try again in 15 minutes."});
    registrationAttempts.set(ip,quota);
    if(challenge && challenge.expires>Date.now()+9*60000)return res.status(429).json({message:"Wait a minute before requesting another code."});
    const {SMTP_HOST,SMTP_USER,SMTP_PASSWORD,SMTP_FROM}=process.env;
    if(!SMTP_HOST||!SMTP_USER||!SMTP_PASSWORD||!SMTP_FROM)return res.status(503).json({message:"Configure backend SMTP to send registration codes."});
    const pin=String(randomInt(100000,1000000)),port=Number(process.env.SMTP_PORT||587);
    quota.count++;
    challenges.set(email,{hash:digest(pin),expires:Date.now()+600000,tries:0});
    try{await nodemailer.createTransport({host:SMTP_HOST,port,secure:port===465,requireTLS:port!==465,auth:{user:SMTP_USER,pass:SMTP_PASSWORD}}).sendMail({from:SMTP_FROM,to:email,subject:"CCP8 sign-up code",text:"Your code is "+pin+". It expires in ten minutes."});}
    catch{challenges.delete(email);return res.status(503).json({message:"Could not send the code. Check the backend SMTP configuration."});}
    return res.json({verification:true});
  }
  if(!challenge||challenge.expires<=Date.now()||++challenge.tries>5||typeof code!=="string"||digest(code)!==challenge.hash)return res.status(400).json({message:"Invalid or expired verification code."});
  challenges.delete(email);
  const salt=randomBytes(16), hash=await deriveKey(password,salt,64) as Buffer;
  const inserted=database().prepare("INSERT OR IGNORE INTO accounts VALUES (?,?,?,?)").run(email,role,salt,hash);
  if(!inserted.changes)return res.status(409).json({message:"Account already exists."});
  return signedIn(req,res,{email,role});
}
const dummySalt = randomBytes(16);
const dummyHash = randomBytes(64);

function sessionToken(req: Request) {
  return req.headers.cookie?.match(/(?:^|;\s*)ccp8_session=([\da-f]{64})(?:;|$)/)?.[1] ?? "";
}

function accountFor(req: Request) {
  const row=database().prepare("SELECT email,role FROM logins WHERE token=? AND expires>?").get(digest(sessionToken(req)),Date.now());
  if(row)return {email:String(row.email),role:row.role as Role};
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
  const record = database().prepare("SELECT * FROM accounts WHERE email=?").get(address.toLowerCase()) as {email:string;role:Role;salt:Buffer;hash:Buffer}|undefined;
  const hash = (await deriveKey(password, record?.salt ?? dummySalt, 64)) as Buffer;
  if (!timingSafeEqual(hash, record?.hash ?? dummyHash) || !record || record.role !== role) {
    return res.status(401).json({ message: "Email or password is incorrect for this sign-in." });
  }

  limit.count--;
  return signedIn(req,res,{email:record.email,role:record.role});
}
function signedIn(req:Request,res:Response,account:Account){
  database().prepare("DELETE FROM logins WHERE token=?").run(digest(sessionToken(req)));
  const token=randomBytes(32).toString("hex");
  database().prepare("INSERT INTO logins VALUES (?,?,?,?)").run(digest(token),account.email,account.role,Date.now()+sessionLifetime);
  res.cookie(cookieName,token,{...cookieOptions(),maxAge:sessionLifetime});
  return res.json({account});
}

export function currentAccount(req: Request, res: Response) {
  return res.json({ account: accountFor(req) ?? null });
}

export function logout(req: Request, res: Response) {
  database().prepare("DELETE FROM logins WHERE token=?").run(digest(sessionToken(req)));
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
  database().prepare("DELETE FROM logins WHERE expires<=?").run(now);
  for(const [key,c] of registrationAttempts)if(c.expires<=now)registrationAttempts.delete(key);
  for(const [key,c] of challenges)if(c.expires<=now)challenges.delete(key);
  for (const [key, limit] of attempts) if (limit.expires <= now) attempts.delete(key);
}, 60_000).unref();

export function requireStudent(req: Request, res: Response, next: NextFunction) {
  const account = accountFor(req);
  if (!account) return res.status(401).json({message:"Sign in to continue."});
  if (account.role !== "student") return res.status(403).json({message:"Student sign-in required."});
  res.locals.studentEmail = account.email;
  next();
}
