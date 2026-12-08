import nodemailer from "nodemailer";
import type { Worksheet } from "../types/evaluation";

export class MailUnavailable extends Error {}

function worksheetText(worksheet: Worksheet) {
  const questions = worksheet.questions.map((question, index) => {
    const { lesson, subtopic, marks, source } = question;
    return [
      `${index + 1}. ${lesson} / ${subtopic} (${marks} ${marks === 1 ? "mark" : "marks"})`,
      question.question,
      ...(source ? [`Source: ${source.title} — ${source.url} · ${source.license}`] : []),
    ].join("\n");
  });
  return [
    worksheet.title,
    `${questions.length} questions · ${worksheet.questions.reduce((total, q) => total + q.marks, 0)} marks`,
    "Answer all questions. Show your working where appropriate.",
    ...questions,
  ].join("\n\n");
}

export async function sendWorksheetEmail(worksheet: Worksheet, recipient: string) {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_FROM } = process.env;
  const port = Number(SMTP_PORT || 587);
  if (!SMTP_HOST || !SMTP_FROM || !SMTP_USER || !SMTP_PASSWORD ||
      !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new MailUnavailable("Worksheet email is unavailable. Ask the app administrator to configure SMTP.");
  }
  const secure = port === 465;
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure,
    requireTLS: !secure,
    auth: { user: SMTP_USER, pass: SMTP_PASSWORD },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  const info = await transport.sendMail({
    from: SMTP_FROM,
    to: { name: "", address: recipient },
    subject: "Practice worksheet",
    text: worksheetText(worksheet),
  });
  if (!info.accepted.length) throw new Error("SMTP did not accept the recipient.");
}
