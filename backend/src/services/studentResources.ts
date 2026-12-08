import { load } from "cheerio";
import type { Road } from "./studentStore";
async function archiveResources(r: Road, kind: string, limit: number) {
  const clean = (s: string) =>
    s
      .replace(/[^\p{L}\p{N} ]/gu, " ")
      .trim()
      .slice(0, 120);
  const topic = clean(r.topic),
    step = clean(r.steps[r.index].title),
    language = clean(r.language);
  const params = new URLSearchParams({
    q: `(title:("${step}") OR title:("${topic}")) AND mediatype:${kind === "Video" ? "movies" : "texts"} AND language:("${language}")${kind === "PDF" ? ' AND format:("Text PDF")' : ""}`,
    output: "json",
    rows: "10",
  });
  for (const field of ["identifier", "title", "runtime"])
    params.append("fl[]", field);
  const res = await fetch("https://archive.org/advancedsearch.php?" + params, {
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) return [];
  const records = (await res.json()) as {
    response?: {
      docs?: { identifier: string; title: string; runtime?: string }[];
    };
  };
  const duration = (v?: string) =>
    typeof v === "string" && /^\d+(?::\d+){0,2}$/.test(v)
      ? v.split(":").reduce((n, t) => n * 60 + Number(t), 0)
      : 0;
  const docs = (records.response?.docs || []).filter(
    (d) => typeof d.title === "string" && typeof d.identifier === "string",
  );
  if (kind === "Video")
    docs.sort((a, b) => {
      const x = duration(a.runtime),
        y = duration(b.runtime);
      return (
        Number(!x) - Number(!y) ||
        (r.video === "One long video" ? y - x : x - y)
      );
    });
  return docs
    .slice(0, limit)
    .map((d) => ({
      title: d.title,
      url: "https://archive.org/details/" + encodeURIComponent(d.identifier),
    }));
}
export async function resources(r: Road) {
  const focus = r.topic + " " + r.steps[r.index].title + " " + r.language;
  const searches = [
    ...(r.video === "None"
      ? []
      : [
          {
            kind: "Video",
            query:
              focus +
              " site:youtube.com/watch " +
              (r.video === "One long video"
                ? "full lecture tutorial"
                : "short lesson tutorial"),
            limit: r.video === "One long video" ? 1 : 3,
          },
        ]),
    ...(r.formats.includes("Notes")
      ? [{ kind: "Notes", query: focus + " study notes explanation", limit: 3 }]
      : []),
    ...(r.formats.includes("PDF")
      ? [
          {
            kind: "PDF",
            query: focus + " filetype:pdf learning material",
            limit: 3,
          },
        ]
      : []),
  ];
  return Promise.all(
    searches.map(async (s) => {
      const search = "https://duckduckgo.com/?q=" + encodeURIComponent(s.query);
      const links: { title: string; url: string }[] = [];
      try {
        const response = await fetch(
          "https://html.duckduckgo.com/html/?q=" + encodeURIComponent(s.query),
          { signal: AbortSignal.timeout(8000) },
        );
        if (response.ok) {
          const $ = load(await response.text());
          $(".result__a").each((_, el) => {
            const target = new URL($(el).attr("href") || "", response.url);
            const url = new URL(target.searchParams.get("uddg") || target.href);
            if (
              url.protocol === "https:" &&
              !url.hostname.endsWith("duckduckgo.com") &&
              links.length < s.limit
            )
              links.push({ url: url.href, title: $(el).text() });
          });
        }
      } catch {
        /* The search URL remains available when the provider is unavailable. */
      }
      if (!links.length) {
        try {
          links.push(...(await archiveResources(r, s.kind, s.limit)));
        } catch {
          /* Offer the live search if both services fail. */
        }
      }
      return { kind: s.kind, search, links };
    }),
  );
}
