import { Resvg } from "@resvg/resvg-js";

type MathJax = {
  tex2svgPromise(expression: string, options: { display: boolean }): Promise<unknown>;
  startup: { adaptor: { innerHTML(node: unknown): string } };
};

let engine: Promise<MathJax> | undefined;

export async function renderMailEquation(expression: string, display: boolean) {
  engine ??= Promise.resolve().then(() => require("@mathjax/src").init({
    loader: { load: ["input/tex-base", "[tex]/ams", "output/svg"] },
    tex: { packages: ["base", "ams"], maxBuffer: 4096, maxMacros: 500 },
    output: { displayOverflow: "overflow", linebreaks: { inline: false } },
    svg: { fontCache: "none" },
  })).catch((error: unknown) => {
    engine = undefined;
    throw error;
  });
  const mathjax = await engine;
  const svg = mathjax.startup.adaptor.innerHTML(await mathjax.tex2svgPromise(expression, { display }));
  const widthInEx = Number(svg.match(/\bwidth="([\d.]+)ex"/)?.[1]);
  const heightInEx = Number(svg.match(/\bheight="([\d.]+)ex"/)?.[1]);
  if (!(widthInEx > 0 && heightInEx > 0) || widthInEx > 250 || heightInEx > 100 ||
      /data-mml-node="merror"/.test(svg)) return;
  const width = Math.min(600, Math.ceil(widthInEx * 9));
  try {
    const content = new Resvg(svg.replace(/ data-latex="[^"]*"/g, ""), {
      background: "white",
      fitTo: { mode: "width", value: width * 2 },
      font: { loadSystemFonts: false },
    }).render().asPng();
    return { width, content };
  } catch {
    return;
  }
}
