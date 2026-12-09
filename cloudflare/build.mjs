import { copyFile, cp, mkdir, readFile, writeFile } from "node:fs/promises";

const project = new URL("../", import.meta.url);
const output = new URL("dist/cloudflare/", project);
const files = ["manifest.json", "scene.js", "script.js", "styles.css"];

await mkdir(output, { recursive: true });
const html = await readFile(new URL("index.html", project), "utf8");
if (!html.includes("<body>")) throw new Error("Preview expects an unadorned body tag in index.html.");

await Promise.all([
  ...files.map((file) => copyFile(new URL(file, project), new URL(file, output))),
  cp(new URL("assets/", project), new URL("assets/", output), { recursive: true }),
  writeFile(new URL("index.html", output), html.replace("<body>", "<body data-storefront-preview>")),
]);
