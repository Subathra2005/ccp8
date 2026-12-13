import { chapterResources } from "./chapterResources";
import { load } from "cheerio";
import type { Road } from "./studentStore";

type Kind = "Video" | "Notes" | "PDF";
type Candidate = { title: string; url: string; snippet: string };
const generic = new Set("the a an to of for and in on with is how from your you learn learning lesson chapter step module part unit introduction intro understanding foundations fundamentals basics basic advanced mastering practice examples concepts overview getting started building using exploring first cbse ncert grade class xii maths mathematics methods techniques review".split(" "));
function terms(text: string) {
  const words = text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}\p{M}]+(?:\+\+|#)?/gu) || [];
  const normalized = words.map(w =>
    /^(derivatives?|differentiation|differentiate|differentiating|differentiability|differentiable)$/.test(w)
      ? "derivative" : w);
  return [...new Set(normalized.filter(w => !generic.has(w) && !/^\d+$/.test(w)))];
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
    const text = item.title + " " + item.snippet;
    const grade = r.topic.match(/\b(?:class|grade)\s*(\d{1,2}|xii)\b/i)?.[1];
    const listed = item.title.match(/\b(?:class|grade)\s*(\d{1,2}|xii)\b/i)?.[1];
    const number = (v: string) => v.toLowerCase() === "xii" ? "12" : v;
    if (grade && listed && number(grade) !== number(listed)) continue;
    if (topic.includes("derivative") && /\b(?:cell|product|brand) differentiation|financial derivatives/i.test(text)) continue;
    // Accept concise lesson titles within a matching subject, even when
    // generated learning objectives contain many more words.
    const focused = subject > 0 && heading > 0 && keys.length >= 3 &&
      keys.filter(k => all.includes(k)).length >= 2;
    if ((!focused && match < 0.6) || !heading ||
        (keys.length === 1 && topic.length && !subject)) continue;
    const host = new URL(url).hostname;
    const academic = /\.(edu|edu\.in|ac\.in|gov\.in|ac\.uk)$|(^|\.)(khanacademy\.org|openstax\.org|ncert\.nic\.in|nptel\.ac\.in)$/.test(host);
    let score = 5 * heading + 4 * match + 3 * subject + coverage(goal, all)
      + coverage(terms(r.language), all) + coverage(terms(r.level), all) + Number(academic)
      + Number(Boolean(grade && listed)) + Number(/cbse/i.test(r.topic) && /cbse/i.test(text));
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
  const response = await fetch(base, { signal: AbortSignal.timeout(3500) });
  if (response.status !== 200) throw Error("Search unavailable");
  const $ = load(await response.text()), candidates: Candidate[] = [];
  if (!$(".result__a, .no-results").length) throw Error("No search document");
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

async function findFeed(query: string) {
  const url = "https://www.bing.com/search?format=rss&q=" + encodeURIComponent(query);
  const response = await fetch(url, { signal: AbortSignal.timeout(3500) });
  if (!response.ok) throw Error("Feed unavailable");
  const $ = load(await response.text(), { xmlMode: true });
  if (!$("channel").length) throw Error("No search feed");
  return $("item").toArray().map(el => ({
    title: $(el).find("title").text().trim(),
    url: $(el).find("link").text().trim(),
    snippet: $(el).find("description").text().slice(0, 500),
  }));
}

// Public videos only. Keep the key out of the URL, browser and errors.
async function youtubeResults(query: string, r: Road, key: string) {
  const params = new URLSearchParams({
    part: "snippet", type: "video", q: query, maxResults: "12",
    safeSearch: "strict", order: "relevance",
    fields: "items(id/videoId,snippet(title,description))",
  });
  if (r.video === "One long video") params.set("videoDuration", "long");
  const response = await fetch("https://www.googleapis.com/youtube/v3/search?" + params, {
    headers: { "X-Goog-Api-Key": key }, signal: AbortSignal.timeout(4000),
    redirect: "error",
  });
  if (!response.ok) throw Error("YouTube search unavailable");
  const data = await response.json() as {
    items: {id: {videoId: string}; snippet: {title: string; description: string}}[];
  };
  return data.items.flatMap(({id, snippet}) => {
    if (!id?.videoId || !snippet?.title || !/^[\w-]{11}$/.test(id.videoId)) return [];
    return [{
      url: "https://www.youtube.com/watch?v=" + id.videoId,
      title: load(snippet.title, {}, false).text(),
      snippet: snippet.description || "",
    }];
  });
}

export async function resources(r: Road) {
  const step = r.steps[r.index];
  const subject = terms(r.topic);
  const concepts = terms(step.focus || step.title).filter(w => !subject.includes(w));
  const topic = r.topic.replace(/\b(?:site|filetype):\S+/gi, "").trim();
  const focus = [topic, ...concepts.slice(0, 5), r.language].join(" ");
  const kinds: Kind[] = [];
  if (r.video !== "None") kinds.push("Video");
  if (r.formats.includes("Notes")) kinds.push("Notes");
  if (r.formats.includes("PDF")) kinds.push("PDF");
  return Promise.all(kinds.map(async kind => {
    const isVideo = kind === "Video";
    const video = focus + (r.video === "One long video" ? " full lecture" : " short tutorial");
    const filter = isVideo ? "site:youtube.com" : kind === "PDF" ? "filetype:pdf" : "notes -filetype:pdf";
    const query = (isVideo ? video : focus) + " " + filter;
    const search = isVideo
      ? "https://www.youtube.com/results?search_query=" + encodeURIComponent(video)
      : "https://www.google.com/search?q=" + encodeURIComponent(query);
    const key = isVideo && process.env.YOUTUBE_API_KEY?.trim();
    const direct = key ? await youtubeResults(focus, r, key).catch(() => null) : null;
    const matches = rankResources(r, kind, direct || []);
    if (matches.length) return {
      kind, search, links: matches, chapter: false, unavailable: false, youtube: "matched",
    };
    const primary = await find(query).catch(() => null);
    let links = rankResources(r, kind, primary || []);
    let unavailable = false;
    if (!links.length) {
      const shorter = [topic, ...concepts.slice(0, 2), r.language, filter].join(" ");
      const secondary = await findFeed(shorter).catch(() => null);
      unavailable = primary === null && secondary === null;
      links = rankResources(r, kind, secondary || []);
    }
    const chapter = links.length ? [] : chapterResources(r, kind);
    return { kind, search, links: chapter.length ? chapter : links,
      chapter: chapter.length > 0, unavailable,
      youtube: !key ? undefined : direct === null ? "unavailable" : "empty" };
  }));
}
