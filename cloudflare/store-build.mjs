import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, cp, copyFile } from "node:fs/promises";
const root = new URL("../", import.meta.url);
const out = new URL("dist/store/",root);
await mkdir(out,{recursive:true});
const html = (await readFile(new URL("index.html",root),"utf8"))
  .replace("<head>",'<head>\n  <base href="/">')
  .replace("<body>",'<body data-cloud-store>')
  .replace(/<option value="upi">.*?<\/option><option value="card">.*?<\/option>/,"")
  .replace("COD is live. UPI and card are simulated until a payment gateway key is connected.","Pay when your order arrives.");
const hashes = Array.from(html.matchAll(/<script(?: type="importmap")?>([\s\S]*?)<\/script>/g),
  match => "'sha256-" + createHash("sha256").update(match[1]).digest("base64") + "'");
const policy = [
  "default-src 'self'", "base-uri 'self'", "object-src 'none'", "form-action 'self'",
  "script-src 'self' 'wasm-unsafe-eval' https://cdn.jsdelivr.net/npm/three@0.170.0/ " + hashes.join(" "),
  "worker-src 'self' blob:", "img-src 'self' https: data: blob:",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", "font-src 'self' https://fonts.gstatic.com",
  "connect-src 'self' https://www.gstatic.com/draco/versioned/decoders/1.5.7/ https://cdn.jsdelivr.net/npm/three@0.170.0/"
].join("; ");
const secureHtml = html.replace("<head>", '<head><meta http-equiv="Content-Security-Policy" content="' + policy + '">');
await Promise.all([
  writeFile(new URL("index.html",out),secureHtml),
  cp(new URL("assets/",root),new URL("assets/",out),{recursive:true}),
  ...["manifest.json","scene.js","script.js","styles.css"].map(file => copyFile(new URL(file,root),new URL(file,out))),
  ...["seller.html","seller.js","seller.css"].map(file => copyFile(new URL("cloudflare/"+file,root),new URL(file,out)))
]);
