// Uso: LAB_OUT=DIR node scripts/pdf-browser/run.cjs OUT_DIR [nome,nome]
// Gera os PDFs no Chrome headless pelo bundle compilado em LAB_OUT. Veja README.md.
const http = require("http"), fs = require("fs"), path = require("path");
const pw = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const chromium = pw[process.env.LAB_BROWSER || "chromium"];
const dist = process.env.LAB_OUT, out = path.resolve(process.argv[2]), only = (process.argv[3] || "").split(",").filter(Boolean);
fs.mkdirSync(out, { recursive: true });
const types = { ".html": "text/html", ".js": "text/javascript", ".woff": "font/woff", ".css": "text/css" };
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split("?")[0]).replace(/^\/__lab\//, "/");
  const p = path.join(dist, u === "/" ? "scripts/pdf-browser/lab.html" : u);
  if (!fs.existsSync(p)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { "content-type": types[path.extname(p)] || "application/octet-stream" }); r.end(fs.readFileSync(p));
}).listen(0, async () => {
  const port = srv.address().port;
  const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, headless: true } : process.env.LAB_BROWSER ? { headless: true } : { channel: "chrome", headless: true });
  const pg = await b.newPage();
  pg.on("pageerror", (e) => console.log("pageerror", e.message));
  const origin = process.env.APP_ORIGIN; // opcional: roda o laboratório DENTRO da página do site (mesmo origin, mesmos scripts globais)
  if (origin) {
    await pg.route(origin + "/__lab/**", (route) => {
      const p = path.join(dist, decodeURIComponent(new URL(route.request().url()).pathname.replace("/__lab/", "")));
      if (!fs.existsSync(p)) return route.fulfill({ status: 404 });
      route.fulfill({ status: 200, contentType: types[path.extname(p)] || "application/octet-stream", body: fs.readFileSync(p) });
    });
    await pg.goto(origin + "/login", { waitUntil: "networkidle" });
    const html = fs.readFileSync(path.join(dist, "scripts/pdf-browser/lab.html"), "utf8");
    const src = html.match(/src="([^"]+)"/)[1];
    await pg.evaluate((s) => import(s), src);
  } else {
    await pg.goto(`http://127.0.0.1:${port}/${process.env.LAB_QUERY || ""}`);
  }
  await pg.waitForFunction(() => window.lab && window.lab.ready, null, { timeout: 30000 });
  const names = await pg.evaluate(() => window.lab.names());
  for (const n of names.filter((x) => !only.length || only.some((o) => x.includes(o)))) {
    const b64 = await pg.evaluate((n) => window.lab.render("preview", { name: n }), n);
    fs.writeFileSync(path.join(out, n + ".pdf"), Buffer.from(b64, "base64")); console.log("ok", n);
  }
  await b.close(); srv.close();
});
