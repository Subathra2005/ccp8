import type { Road } from "./studentStore";

// Chapter-level references, kept separate from live lesson matches. A new
// chapter must have a board, grade and subject guard before adding links.
export function chapterResources(r: Road, kind: string) {
  const step = r.steps[r.index];
  const course = (r.topic + " " + step.title + " " + (step.focus || ""))
    .normalize("NFKC").replace(/(class|grade|cbse|ncert)(?=12|xii)/gi, "$1 ")
    .replace(/(12(?:th)?|xii)(?=cbse|math|differ)/gi, "$1 ")
    .replace(/[_-]/g, " ");
  if (!/\b(?:cbse|ncert)\b/i.test(course) ||
      !/\b(?:12(?:th)?|xii)\b/i.test(course) ||
      !/\b(?:differentiation|differentiate|differentiating|differentiability|derivatives?|chain rule)\b/i.test(course) ||
      /\b(?:biology|cell|chemistry|economics|finance|marketing|business|financial)\b/i.test(course))
    return [];
  if (kind === "PDF") return [{
    title: "NCERT Mathematics XII · Chapter 5 · Continuity and Differentiability (English)",
    url: "https://cdn1.byjus.com/wp-content/uploads/2023/04/CBSE-Class-12-NCERT-book-for-Maths-14-Apr-Part-1-Continuity-and-Differentiability-chapter-5.pdf",
  }];
  if (kind === "Notes") return [{
    title: "Class 12 Chapter 5 · Continuity and Differentiability revision notes (English)",
    url: "https://www.learncbse.in/continuity-and-differentiability-class-12-notes/",
  }];
  const videos = [{
    title: "CBSE Class 12 · Continuity and Differentiability · Full chapter",
    url: "https://www.youtube.com/watch?v=kTh7N1io_9U",
  }, {
    title: "Class 12 · Differentiation basics and chain rule · Master class",
    url: "https://www.youtube.com/watch?v=n0zZAbe-YHQ",
  }];
  if (/chain rule|composite functions/i.test(step.title + " " + step.focus))
    videos.unshift({
      title: "Khan Academy · Chain rule proof",
      url: "https://www.youtube.com/watch?v=FKraGDm2fUY",
    });
  return r.video === "One long video" ? videos.filter(v => v.title.includes("Full chapter")) : videos;
}
