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
  const total = worksheet.questions.reduce((sum, question) => sum + question.marks, 0);
  const summary = `${worksheet.questions.length} questions · ${total} marks`;
  const instructions = "Answer all questions. Show your working where appropriate.";
  for (const [index, question] of worksheet.questions.entries()) {
    const { lesson, subtopic, marks, source } = question;
    const heading = `${index + 1}. ${lesson} / ${subtopic} (${marks} ${marks === 1 ? "mark" : "marks"})`;
    const text = [];
    const html = [];
    for (const [partIndex, part] of question.question.split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g).entries()) {
      if (partIndex % 2 === 0) {
        text.push(part);
        html.push(escapeHtml(part).replace(/\r?\n/g, "<br>"));
        continue;
      }
      const display = part.startsWith("$$");
      const expression = part.slice(display ? 2 : 1, display ? -2 : -1);
      let image;
      if (attachments.length < 90 && expression.length <= 4096) {
        image = await renderMailEquation(expression, display);
      }
      text.push(expression);
      if (!image) {
        html.push(escapeHtml(expression));
        continue;
      }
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
    attachments,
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
