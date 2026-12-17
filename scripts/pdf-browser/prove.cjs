#!/usr/bin/env node
/**
 * Prova no NAVEGADOR dos PDFs (Quadro #3180, D230). Compila o laboratório (scripts/pdf-browser/entry.tsx) com a configuração do site,
 * abre num Chrome headless (Playwright), gera os PDFs lá dentro e confere o ARQUIVO com o pdfjs:
 *   - só fontes Geist no arquivo (nenhuma Helvetica/Times embutida ou referenciada);
 *   - texto longo e variado, inclusive com NBSP, ZWSP, hífen opcional, CR/LF, tab, espaços finos, BOM etc., sai sem palavra partida
 *     (o texto lido do PDF contém a frase esperada inteira, com todos os pontos) ;
 *   - receita sem ponto solto antes do medicamento; Evolução/Pontos/pedido de exames sem a Helvetica;
 *   - as 18 telas do painel só com Geist; fotos (JPEG, PNG, WEBP, octet-stream) viram data:image/jpeg|png.
 * Uso: npm run pdf:browser   (CHROME_PATH=/caminho/chrome para outro Chrome; PLAYWRIGHT_CORE=/caminho/playwright-core)
 * Sai com código 1 se algo falhar. Os PDFs ficam em PDF_BROWSER_OUT (padrão: pasta temporária impressa no fim).
 */
const http = require("http"), fs = require("fs"), os = require("os"), path = require("path");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "../..");
const dist = process.env.LAB_OUT || fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), "pdf-lab-"));
const out = process.env.PDF_BROWSER_OUT || fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), "pdf-prova-"));
fs.mkdirSync(out, { recursive: true });
const failures = [];
const check = (ok, msg) => { if (!ok) failures.push(msg); console.log((ok ? "ok    " : "FALHA ") + msg); };

async function textOf(file) {
  const pdfjs = await import(path.join(root, "node_modules/pdfjs-dist/legacy/build/pdf.mjs"));
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), useSystemFonts: false, verbosity: 0 }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) pages.push((await (await doc.getPage(p)).getTextContent()).items.map((i) => i.str).join(" ").replace(/\s+/g, " ").trim());
  return pages.join(" ");
}
/** Nomes de fonte referenciados no arquivo (embutidas ou não). */
const fontNames = (file) => [...new Set([...fs.readFileSync(file).toString("latin1").matchAll(/\/BaseFont\s*\/([A-Za-z0-9+\-_,]+)/g)].map((m) => m[1].replace(/^[A-Z]{6}\+/, "")))];
const onlyGeist = (file) => fontNames(file).every((n) => /^Geist/.test(n));

// ---- casos de texto (cru -> esperado) ----
const J1 = "Paciente em acompanhamento para tratamento de redução de gordura corporal, com objetivo de emagrecimento. Exame indicado para avaliação inicial e acompanhamento da composição corporal, monitorização da preservação de massa magra durante o emagrecimento e orientação dos ajustes nutricionais e do treinamento físico.";
const J2 = "Paciente com hipertensão arterial (PA 142 x 91 mmHg), glicemia de jejum de 108 mg/dL e LDL de 162 mg/dL em uso de atorvastatina 20 mg. Solicito perfil lipídico completo, hemoglobina glicada (HbA1c) e creatinina para reavaliação do risco cardiovascular em 90 dias, conforme diretriz vigente. Orientado a manter jejum de 12 horas e hidratação habitual.";
const J3 = "Ritmo cardíaco regular; sem queixas ao esforço. Indicado ecocardiograma transtorácico para avaliação de função ventricular, dimensões de câmaras e válvulas, além de teste ergométrico \"de acordo com protocolo\" (Bruce). Interpretar à luz do peso atual de 70,3 kg em 15/09/2026 e do IMC 25,8.";
const WEIRD = {
  nbsp: (s) => s.replace(/ /g, "\u00a0"),
  nbspSome: (s) => s.replace(/ (?=\w+ \w+ )/g, "\u00a0"),
  zwsp: (s) => s.replace(/ /g, " \u200b"),
  zwspInWord: (s) => s.replace(/(\w)(\w{3})/g, "$1\u200b$2"),
  shy: (s) => s.replace(/(\w)(\w{3})/g, "$1\u00ad$2"),
  tab: (s) => s.replace(/ /g, "\t"),
  thin: (s) => s.replace(/ /g, "\u2009"),
  narrow: (s) => s.replace(/ /g, "\u202f"),
  figure: (s) => s.replace(/ /g, "\u2007"),
  ideographic: (s) => s.replace(/ /g, "\u3000"),
  wordjoiner: (s) => s.replace(/ /g, "\u2060 "),
  bom: (s) => "\ufeff" + s,
  dblspace: (s) => s.replace(/ /g, "  "),
  dot2024: (s) => s.replace(/\./g, "\u2024"),
  fullwidthDot: (s) => s.replace(/\./g, "\uff0e"),
  ltrmark: (s) => s.replace(/ /g, "\u200e "),
  vs16: (s) => s.replace(/e /g, "e\ufe0f "),
};
const normalize = (s) => s.replace(/\s+/g, " ").trim();

(async () => {
  const b = spawnSync(path.join(__dirname, "build.sh"), [], { env: { ...process.env, LAB_OUT: dist }, stdio: ["ignore", "ignore", "inherit"] });
  if (b.status !== 0) { console.error("build do laboratório falhou"); process.exit(1); }
  const types = { ".html": "text/html", ".js": "text/javascript", ".woff": "font/woff", ".ttf": "font/ttf", ".css": "text/css" };
  const srv = http.createServer((q, r) => {
    const u = decodeURIComponent(q.url.split("?")[0]).replace(/^\/__lab\//, "/");
    const p = path.join(dist, u === "/" ? "scripts/pdf-browser/lab.html" : u);
    if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { "content-type": types[path.extname(p)] || "application/octet-stream" }); r.end(fs.readFileSync(p));
  });
  await new Promise((r) => srv.listen(0, r));
  const pw = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
  const browser = await pw.chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, headless: true } : { channel: "chrome", headless: true });
  console.log("Navegador:", browser.version());
  const page = await browser.newPage();
  page.on("pageerror", (e) => failures.push("erro na página: " + e.message));
  const render = async (query, kind, args, name) => {
    await page.goto(`http://127.0.0.1:${srv.address().port}/${query}`);
    await page.waitForFunction(() => window.lab && window.lab.ready, null, { timeout: 30000 });
    const b64 = await page.evaluate(([k, a]) => window.lab.render(k, a), [kind, args]);
    const file = path.join(out, name + ".pdf");
    fs.writeFileSync(file, Buffer.from(b64, "base64"));
    return file;
  };

  // 1) pedido de exames: textos longos e variados, limpos e com caracteres estranhos (também com o estado do plano compartilhável)
  for (const [jn, J] of [["J1", J1], ["J2", J2], ["J3", J3]]) {
    for (const [wn, fn] of [["limpo", (s) => s], ...Object.entries(WEIRD)]) {
      const query = wn === "vs16" ? "?meal=1" : "";
      const file = await render(query, "exam", { justification: fn(J), requests: fn("Bioimpedanciometria elétrica para análise da composição corporal, preferencialmente multifrequencial e segmentar. Solicito relatório contendo peso, percentual e massa de gordura corporal, massa livre de gordura, estimativa de massa muscular esquelética e água corporal total.") }, `exame-${jn}-${wn}`);
      const t = await textOf(file);
      const want = wn === "dot2024" || wn === "fullwidthDot" ? J : J; // esperado sempre o texto limpo
      check(t.includes(normalize(want)), `exame ${jn}/${wn}: justificativa inteira, sem palavra partida e com todos os pontos`);
      check(onlyGeist(file), `exame ${jn}/${wn}: só fontes Geist (${fontNames(file).join(", ")})`);
    }
  }
  // quebra de linha explícita: cada linha inteira, sem Helvetica
  {
    const file = await render("", "exam", { justification: "Primeira linha do pedido.\nSegunda linha do pedido.\r\nTerceira linha." }, "exame-quebras");
    const t = await textOf(file);
    check(/Primeira linha do pedido\. Segunda linha do pedido\. Terceira linha\./.test(t) && onlyGeist(file), "exame com \\n e \\r\\n: linhas inteiras e só Geist");
  }

  // 2) Relatório de Pontos: recado
  const MSG = "Parabéns! Sua adesão está excelente e a consistência aparece nos seus números. Continue nesse ritmo até o retorno, você está no caminho certo.";
  for (const [wn, fn] of [["limpo", (s) => s], ["nbsp", WEIRD.nbsp], ["zwsp", WEIRD.zwsp], ["shy", WEIRD.shy], ["thin", WEIRD.thin]]) {
    const file = await render("", "points", { message: fn(MSG) }, `pontos-${wn}`);
    const t = await textOf(file);
    check(t.includes(MSG), `pontos/${wn}: recado inteiro (nesse ritmo...), com ponto final`);
    check(onlyGeist(file), `pontos/${wn}: só fontes Geist`);
  }

  // 3) receita: número do item numa coluna própria, sem ponto solto
  {
    const file = await render("", "receita", { demo: true, items: [{ name: "Dipirona sódica 500 mg", dose: "500 mg", posology: "1 comprimido a cada 8 horas por 3 dias", quantity: "1 caixa" }, { name: "Omeprazol 20 mg", dose: "20 mg", posology: "1 cápsula em jejum", quantity: "30 cápsulas" }] }, "receita");
    const t = await textOf(file);
    check(/(^| )01 Dipirona sódica 500 mg/.test(t) && /(^| )02 Omeprazol 20 mg/.test(t), "receita: número do item separado do nome");
    check(!/(^| )\. Dipirona/.test(t), "receita: sem ponto solto antes do medicamento");
    check(onlyGeist(file), "receita: só fontes Geist");
  }

  // 4) as 18 telas do painel só com Geist
  await page.goto(`http://127.0.0.1:${srv.address().port}/`);
  await page.waitForFunction(() => window.lab && window.lab.ready);
  for (const n of await page.evaluate(() => window.lab.names())) {
    const file = await render("", "preview", { name: n }, "painel-" + n);
    check(onlyGeist(file), `${n}: só fontes Geist`);
  }

  // 5) fotos: o caminho da foto do relatório (fetch + compressão no canvas + data URI)
  await page.goto(`http://127.0.0.1:${srv.address().port}/`);
  await page.waitForFunction(() => window.lab && window.lab.ready);
  for (const [mime, asType, size] of [["image/jpeg", "image/jpeg", 3000], ["image/png", "image/png", 1200], ["image/webp", "image/webp", 2400], ["image/jpeg", "application/octet-stream", 2400], ["image/jpeg", "", 800]]) {
    const r = await page.evaluate(([a, b, c]) => window.lab.photo(a, b, c), [mime, asType, size]);
    check(!!r && /^data:image\/(jpeg|png);base64,/.test(r.head), `foto ${mime} servida como "${asType || "(sem tipo)"}" ${size}px: data URI jpeg/png (${r ? r.head : "null"})`);
  }

  await browser.close();
  srv.close();
  console.log(`\nPDFs em ${out}\n${failures.length ? "FALHARAM " + failures.length + ":\n" + failures.join("\n") : "TUDO OK"}`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
