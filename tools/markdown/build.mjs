// Run npm ci && npm run build here only when updating the embedded bundle.
import { build, transform } from "esbuild";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
const read = (path) => readFileSync(path, "utf8");
const { metafile } = await build({
  entryPoints: ["vendor.js"],
  bundle: true,
  minify: true,
  globalName: "GFM",
  metafile: true,
  outfile: "../../ui/gfm.min.js",
  legalComments: "none",
});
const styles = [
  "github-markdown-css/github-markdown-light.css",
  "highlight.js/styles/github.css",
].map((file) => read("node_modules/" + file));
const css = await transform(styles.join("\n"), { loader: "css", minify: true });
writeFileSync("../../ui/gfm.min.css", css.code);

const packages = new Set(["github-markdown-css"]);
for (const file of Object.keys(metafile.inputs)) {
  if (file.startsWith("node_modules/")) packages.add(file.split("/")[1]);
}
const notices = [];
for (const name of [...packages].sort()) {
  const dir = "node_modules/" + name + "/";
  const { version } = JSON.parse(read(dir + "package.json"));
  const license = readdirSync(dir).find((file) =>
    /^licen[cs]e(\.\w+)?$/i.test(file),
  );
  if (!license) throw Error("Missing license for " + name);
  notices.push(name + " " + version + "\n" + read(dir + license).trim());
}
writeFileSync("../../licenses/markdown.txt", notices.join("\n\n") + "\n");
