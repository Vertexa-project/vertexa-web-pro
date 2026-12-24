/* global process */
// Prévia do link da página pública de agendamento (Quadro #3428, E11). WhatsApp, Instagram e buscadores não rodam o app:
// leem só o HTML. Esta função entrega o mesmo index.html com o nome e a logo da clínica nas etiquetas de prévia.
// Só usa o que a página pública já mostra a qualquer visitante (pb_get). Qualquer falha devolve o HTML comum: a página sempre abre.
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function withPreview(html, { name, image, url }) {
  const title = esc(`Agendar consulta · ${name}`);
  const text = esc(`Escolha o dia e o horário da sua consulta em ${name}.`);
  const tags = [
    `<meta property="og:type" content="website" />`, `<meta property="og:locale" content="pt_BR" />`,
    `<meta property="og:title" content="${title}" />`, `<meta property="og:description" content="${text}" />`, `<meta property="og:url" content="${esc(url)}" />`,
    ...(image ? [`<meta property="og:image" content="${esc(image)}" />`] : []), `<meta name="twitter:card" content="summary" />`,
  ].join("\n    ");
  return html
    .replace(/<title>[^<]*<\/title>/, () => `<title>${title}</title>\n    ${tags}`)
    .replace(/<meta name="description"[^>]*>/, () => `<meta name="description" content="${text}" />`);
}

async function clinicOf(slug) {
  const base = process.env.VITE_SUPABASE_URL, key = process.env.VITE_SUPABASE_ANON_KEY;
  if (!base || !key || !/^[a-z0-9-]{3,60}$/.test(slug)) return null;
  const r = await fetch(`${base}/rest/v1/rpc/pb_get`, {
    method: "POST", headers: { apikey: key, "content-type": "application/json" }, body: JSON.stringify({ p_slug: slug }), signal: AbortSignal.timeout(2500),
  });
  const page = r.ok ? await r.json() : null;
  if (!page?.available || !page.clinic?.name) return null;
  const logo = page.clinic.logo_path;
  return { name: page.clinic.name, image: logo ? `${base}/storage/v1/object/public/clinic-logos/${logo.split("/").map(encodeURIComponent).join("/")}` : null };
}

export default async function handler(req, res) {
  const origin = `https://${req.headers.host}`;
  const slug = String(req.query?.slug ?? "");
  const [page, clinic] = await Promise.all([fetch(`${origin}/index.html`).then((r) => { if (!r.ok) throw new Error("INDEX"); return r.text(); }), clinicOf(slug).catch(() => null)]);
  res.setHeader("content-type", "text/html; charset=utf-8");
  res.setHeader("cache-control", clinic ? "public, max-age=0, s-maxage=300" : "public, max-age=0, must-revalidate");
  res.status(200).send(clinic ? withPreview(page, { ...clinic, url: `${origin}/agendar/${slug}` }) : page);
}
