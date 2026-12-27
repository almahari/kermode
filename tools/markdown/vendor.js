import { micromark } from "micromark";
import { gfm, gfmHtml } from "micromark-extension-gfm";
import { math, mathHtml } from "micromark-extension-math";
import katex from "katex";
export { default as DOMPurify } from "dompurify";
export { default as Slugger } from "github-slugger";
export { default as highlight } from "highlight.js/lib/common";
export { nameToEmoji } from "gemoji";

const mathOptions = { output: "mathml", throwOnError: false, maxSize: 20 };
export function renderMath(text, element) {
  katex.render(text, element, { ...mathOptions, displayMode: true });
}

export function parse(text) {
  return micromark(text, {
    allowDangerousHtml: true, // Sanitized as a whole before inserting into the page.
    extensions: [gfm(), math()],
    htmlExtensions: [gfmHtml(), mathHtml(mathOptions)],
  });
}
