import pattern from "./worksheetMathPattern.json";
import { studentPdf, PdfPart } from "./worksheetPdf";
import nodemailer from "nodemailer";
import { renderMailEquation } from "./worksheetMailMath";
import type { Worksheet } from "../types/evaluation";

export class MailUnavailable extends Error {}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, character =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);

export async function worksheetMessage(worksheet: Worksheet) {
  const attachments: { filename: string; content: Buffer; contentType: string; cid: string }[] = [];
  const textSections = [];
  const htmlSections = [];
  const pdfQuestions: PdfPart[][] = [];
  const total = worksheet.questions.reduce((sum, question) => sum + question.marks, 0);
  const summary = `${worksheet.questions.length} questions · ${total} marks`;
  const instructions = "Answer all questions. Show your working where appropriate.";
  for (const [index, question] of worksheet.questions.entries()) {
    const { lesson, subtopic, marks, source } = question;
    const heading = `${index + 1}. ${lesson} / ${subtopic} (${marks} ${marks === 1 ? "mark" : "marks"})`;
    const text = [];
    const html = [];
    const parts: PdfPart[] = [];
    pdfQuestions.push(parts);
    for (const [partIndex, part] of question.question.split(new RegExp(pattern,'g')).entries()) {
      if (partIndex % 2 === 0 || !/[a-zA-Z0-9\\$]/.test(part) || !/[\\$^_=<>|]|[a-z]\([a-z]\)/i.test(part)) {
        if (typeof parts.at(-1) === "string") parts[parts.length-1] += part;
        else parts.push(part);
        text.push(part);
        html.push(escapeHtml(part).replace(/\r?\n/g, "<br>"));
        continue;
      }
      const display = part.startsWith("$$") || part.startsWith("\\[");
      const trim = display || part.startsWith("\\(") ? 2 : part.startsWith("$") ? 1 : 0;
      const expression = trim ? part.slice(trim, -trim) : part;
      let image;
      if (attachments.length < 90 && expression.length <= 4096) {
        image = await renderMailEquation(expression, display);
      }
      text.push(expression);
      if (!image) {
        parts.push(expression);
        html.push(escapeHtml(expression));
        continue;
      }
      parts.push({image:"data:image/png;base64,"+image.content.toString("base64"),width:Math.min(480,image.width * 0.75)});
      const filename = `equation-${attachments.length + 1}.png`;
      const cid = `${filename}@ccp8.worksheet`;
      attachments.push({ filename, cid, contentType: "image/png", content: image.content });
      const tag = `<img src="cid:${cid}" width="${image.width}" style="vertical-align:middle;max-width:100%;height:auto" alt="${escapeHtml(expression)}">`;
      html.push(display ? `<br>${tag}<br>` : tag);
    }
    const credit = source ? `Source: ${source.title} — ${source.url} · ${source.license}` : "";
    textSections.push([heading, text.join(""), credit].filter(Boolean).join("\n"));
    htmlSections.push(`<p><strong>${escapeHtml(heading)}</strong><br>${html.join("")}${credit ? `<br><small>${escapeHtml(credit)}</small>` : ""}</p>`);
  }
  return {
    text: [worksheet.title, summary, instructions, ...textSections].join("\n\n"),
    html: `<h1>${escapeHtml(worksheet.title)}</h1><p>${summary}</p><p>${instructions}</p>${htmlSections.join("")}`,
    attachments: [...attachments,{filename:"practice-worksheet.pdf",contentType:"application/pdf",content:await studentPdf(worksheet,pdfQuestions)}],
  };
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
    ...await worksheetMessage(worksheet),
  });
  if (!info.accepted.length) throw new Error("SMTP did not accept the recipient.");
}
