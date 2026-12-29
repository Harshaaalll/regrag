// Local copy of the live site: static files with the same headers, plus the answer function.
// Run: node web/serve.mjs [port]. Set GEMINI_API_KEY to try written answers.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { POST } from "./api/answer.mjs";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const PUBLIC = new Set([".html", ".js", ".mjs", ".css", ".json", ".bin", ".svg", ".png", ".txt", ".xml"]);
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".txt": "text/plain", ".xml": "application/xml" };
const headers = Object.fromEntries(JSON.parse(await readFile(new URL("vercel.json", import.meta.url))).headers[0].headers.map((h) => [h.key, h.value]));

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, "http://local");
  if (pathname === "/api/answer" && req.method === "POST") {
    const body = [];
    for await (const part of req) body.push(part);
    const answer = await POST(new Request("http://local/api/answer", { method: "POST", headers: req.headers, body: Buffer.concat(body) }));
    res.writeHead(answer.status, { ...headers, "content-type": "application/json" });
    return res.end(await answer.text());
  }
  try {
    const file = fileURLToPath(new URL(`.${pathname.endsWith("/") ? `${pathname}index.html` : pathname}`, import.meta.url));
    if (!file.startsWith(ROOT) || !PUBLIC.has(extname(file)) || file.includes(`${sep}.`)) throw new Error("not public");
    const data = await readFile(file);
    res.writeHead(200, { ...headers, "content-type": TYPES[extname(file)] || "application/octet-stream" }).end(data);
  } catch {
    res.writeHead(404).end("Not found");
  }
}).listen(Number(process.argv[2]) || 4173, "127.0.0.1", function () {
  console.log(`http://127.0.0.1:${this.address().port}`);
});
