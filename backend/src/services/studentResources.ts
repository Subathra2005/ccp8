import { load } from "cheerio";
import type { Road } from "./studentStore";

type Kind = "Video" | "Notes" | "PDF";
type Candidate = { title: string; url: string; snippet: string };
const generic = new Set("the a an to of for and in on with is how from your you learn learning lesson chapter step module part unit introduction intro understanding foundations fundamentals basics basic advanced mastering practice examples concepts overview getting started building using exploring first".split(" "));
function terms(text: string) {
  const words = text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}\p{M}]+(?:\+\+|#)?/gu) || [];
  return [...new Set(words.filter(w => !generic.has(w) && !/^\d+$/.test(w)))];
}
function coverage(keys: string[], words: string[]) {
  return keys.filter(k => words.includes(k)).length / (keys.length || 1);
}
const youtube = /^(?:(?:www|m)\.)?youtube\.com$|^youtu\.be$/;
function formatUrl(raw: string, kind: Kind) {
  const u = new URL(raw);
  if (u.protocol !== "https:" || u.username || u.password || u.port ||
      /(^|\.)(duckduckgo\.com|localhost)$/.test(u.hostname)) return;
  u.hash = "";
  for (const key of [...u.searchParams.keys()])
    if (/^(utm_|fbclid|gclid)/i.test(key)) u.searchParams.delete(key);
  if (kind === "Video") {
    if (!youtube.test(u.hostname)) return;
    const id = u.hostname === "youtu.be" ? u.pathname.slice(1)
      : u.pathname === "/watch" ? u.searchParams.get("v") : "";
    if (id && /^[\w-]{11}$/.test(id)) return "https://www.youtube.com/watch?v=" + id;
    return;
  }
  if (youtube.test(u.hostname) || /\.(mp4|zip|pptx?|docx?|jpe?g|png)$/i.test(u.pathname)) return;
  if (/\.pdf$/i.test(u.pathname) !== (kind === "PDF")) return;
  return u.href;
}

export function rankResources(r: Road, kind: Kind, candidates: Candidate[]) {
  const step = r.steps[r.index];
  const topic = terms(r.topic), lesson = terms(step.focus || step.title);
  const specific = lesson.filter(k => !topic.includes(k));
  const goal = terms(step.goal);
  const keys = specific.length ? specific : lesson.length ? lesson : topic;
  const ranked = [];
  for (const item of candidates) {
    let url;
    try { url = formatUrl(item.url, kind); } catch { continue; }
    if (!url || !item.title.trim()) continue;
    const title = terms(item.title), all = [...title, ...terms(item.snippet)];
    const match = coverage(keys, all), heading = coverage(keys, title);
    const subject = coverage(topic, all);
    // A subject-only hit cannot substitute for the lesson. Short ambiguous
    // titles like "Loops" also need the domain (e.g. Python).
    if (match < 0.6 || !heading || (keys.length === 1 && topic.length && !subject)) continue;
    const host = new URL(url).hostname;
    const academic = /\.(edu|edu\.in|ac\.in|gov\.in|ac\.uk)$|(^|\.)(khanacademy\.org|openstax\.org|ncert\.nic\.in|nptel\.ac\.in)$/.test(host);
    let score = 5 * heading + 4 * match + 3 * subject + coverage(goal, all)
      + coverage(terms(r.language), all) + coverage(terms(r.level), all) + Number(academic);
    if (kind === "Video") {
      const duration = (item.title + " " + item.snippet).match(/\b(?:(\d{1,2}):)?(\d{1,2}):([0-5]\d)\b/);
      const long = r.video === "One long video";
      if (duration) {
        const minutes = Number(duration[1] || 0) * 60 + Number(duration[2]);
        score += (minutes >= 20) === long ? 2 : -2;
      } else if (long ? /full course|full lecture|one shot/i.test(item.title)
        : /quick|short|in \d+ min/i.test(item.title)) score++;
    }
    ranked.push({ title: item.title.trim(), url, score });
  }
  const seen = new Set<string>(), links = [];
  for (const {title, url} of ranked.sort((a,b) => b.score - a.score)) {
    const key = terms(title).join(" ");
    if (seen.has(url) || seen.has(key)) continue;
    seen.add(url);
    seen.add(key);
    links.push({title, url});
    if (links.length === (kind === "Video" && r.video === "One long video" ? 1 : 3)) break;
  }
  return links;
}

async function find(query: string) {
  const base = "https://html.duckduckgo.com/html/?q=" + encodeURIComponent(query);
  const response = await fetch(base, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) return [];
  const $ = load(await response.text()), candidates: Candidate[] = [];
  $(".result__a").each((_, el) => {
    try {
      const a = $(el), target = new URL(a.attr("href") || "", base);
      candidates.push({
        url: target.searchParams.get("uddg") || target.href,
        title: a.text().trim(),
        snippet: a.closest(".result").find(".result__snippet").text().slice(0, 500),
      });
    } catch { /* Skip malformed entries independently. */ }
  });
  return candidates;
}

export async function resources(r: Road) {
  const step = r.steps[r.index];
  const focus = [r.topic, step.focus || step.title, r.language].join(" ");
  const kinds: Kind[] = [];
  if (r.video !== "None") kinds.push("Video");
  if (r.formats.includes("Notes")) kinds.push("Notes");
  if (r.formats.includes("PDF")) kinds.push("PDF");
  return Promise.all(kinds.map(async kind => {
    const video = focus + (r.video === "One long video" ? " full lecture" : " short tutorial");
    const query = kind === "Video" ? video + " site:youtube.com/watch"
      : focus + (kind === "PDF" ? " lecture notes filetype:pdf" : " study notes worked examples -filetype:pdf");
    const search = kind === "Video"
      ? "https://www.youtube.com/results?search_query=" + encodeURIComponent(video)
      : "https://duckduckgo.com/?q=" + encodeURIComponent(query);
    const candidates = await find(query).catch(() => []);
    return { kind, search, links: rankResources(r, kind, candidates) };
  }));
}
