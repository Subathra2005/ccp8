import type { Worksheet } from "../types/evaluation";

const PdfPrinter = require("pdfmake");
const fonts = require("pdfmake/build/vfs_fonts");
const printer = new PdfPrinter({ Roboto: {
  normal: Buffer.from(fonts["Roboto-Regular.ttf"], "base64"),
  bold: Buffer.from(fonts["Roboto-Medium.ttf"], "base64"),
}});

export type PdfPart = string | { image: string; width: number };
export async function studentPdf(worksheet: Worksheet, questions: PdfPart[][]) {
  const content: object[] = [
    { text: worksheet.title, bold: true, fontSize: 19 },
    { text: "Answer all questions. Show your working where appropriate.", margin: [0, 8, 0, 12] },
  ];
  worksheet.questions.forEach((q, i) => {
    content.push({ text: `${i+1}. ${q.lesson} / ${q.subtopic} (${q.marks} marks)`, bold: true, margin: [0, 10, 0, 4] });
    for (const part of questions[i]) {
      if (typeof part === "string") {
        if (part.trim()) content.push({text: part.trim()});
      } else content.push(part);
    }
    if (q.source) content.push({text: `${q.source.title} · ${q.source.url} · ${q.source.license}`, fontSize: 8, margin: [0,4,0,0]});
  });
  const document = printer.createPdfKitDocument({ pageSize: "A4", pageMargins: 44, content });
  const chunks: Buffer[] = [];
  return new Promise<Buffer>((resolve,reject) => {
    document.on("data",(chunk: Buffer)=>chunks.push(chunk));
    document.on("end",()=>resolve(Buffer.concat(chunks)));
    document.on("error",reject);
    document.end();
  });
}
