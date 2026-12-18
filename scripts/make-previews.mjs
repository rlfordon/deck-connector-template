// Screenshot every slide of a rendered reveal.js deck and write a manifest.
// Usage: node scripts/make-previews.mjs index.html out
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [htmlPath = "index.html", outDir = "out"] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto(pathToFileURL(resolve(htmlPath)).href);
await page.waitForLoadState("networkidle");

// Reveal.js decks (Quarto, and many hand-built HTML decks) are driven through
// Reveal's own API. Any other HTML deck falls back to showing one slide
// element at a time; SLIDE_SELECTOR says which elements are slides.
const isReveal = await page
  .waitForFunction(() => window.Reveal && window.Reveal.isReady(), null, { timeout: 5000 })
  .then(() => true)
  .catch(() => false);
const selector = process.env.SLIDE_SELECTOR || "section.slide, .slide, main > section, body > section";

let slides;
if (isReveal) {
  await page.evaluate(() =>
    window.Reveal.configure({
      controls: false,
      progress: false,
      transition: "none",
      backgroundTransition: "none",
      fragments: false,
    })
  );
  slides = await page.evaluate(() =>
    window.Reveal.getSlides().map((slide) => {
      const { h, v } = window.Reveal.getIndices(slide);
      const heading = slide.querySelector("h1, h2");
      return {
        h,
        v: v || 0,
        section: slide.id === "title-slide" ? "title" : slide.getAttribute("data-section"),
        title: heading ? heading.textContent.trim() : "",
      };
    })
  );
} else {
  slides = await page.evaluate((sel) => {
    const all = [...document.querySelectorAll(sel)];
    const top = all.filter((el) => !all.some((other) => other !== el && other.contains(el)));
    return top.map((slide) => {
      const heading = slide.querySelector("h1, h2, h3");
      return {
        section: slide.getAttribute("data-section"),
        title: heading ? heading.textContent.trim() : "",
      };
    });
  }, selector);
  if (!slides.length) throw new Error(`no slides matched "${selector}"; set SLIDE_SELECTOR`);
}

async function show(slide, index) {
  if (isReveal) {
    await page.evaluate(({ h, v }) => window.Reveal.slide(h, v), slide);
    return;
  }
  await page.evaluate(
    ({ sel, index }) => {
      const all = [...document.querySelectorAll(sel)];
      const top = all.filter((el) => !all.some((other) => other !== el && other.contains(el)));
      top.forEach((el, i) => {
        el.style.display = i === index ? "" : "none";
        el.classList.toggle("active", i === index);
      });
      top[index].scrollIntoView({ block: "start" });
    },
    { sel: selector, index }
  );
}

const manifest = [];
let lastSection = "title";
for (const [i, slide] of slides.entries()) {
  lastSection = slide.section || lastSection;
  const n = i + 1;
  const file = `slide-${String(n).padStart(3, "0")}.jpg`;
  await show(slide, i);
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${outDir}/${file}`, type: "jpeg", quality: 70 });
  // h/v let the connector link straight to a slide (#/h/v) in the rendered deck.
  manifest.push({ n, section: lastSection, title: slide.title, file, ...(isReveal ? { h: slide.h, v: slide.v } : {}) });
}
await browser.close();

writeFileSync(
  `${outDir}/manifest.json`,
  JSON.stringify(
    {
      commit: process.env.GITHUB_SHA || null,
      built_at: new Date().toISOString(),
      slides: manifest,
    },
    null,
    2
  )
);
console.log(`wrote ${manifest.length} slide previews to ${outDir}`);
