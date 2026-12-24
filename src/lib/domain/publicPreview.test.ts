import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

// @ts-expect-error função da Vercel em JavaScript, fora do src
import handler, { withPreview } from "../../../api/agendar.js";

const html = readFileSync("index.html", "utf8");
const call = async (slug: string) => {
  const out = { headers: {} as Record<string, string>, body: "", code: 0 };
  const res = { setHeader: (k: string, v: string) => { out.headers[k] = v; }, status: (c: number) => { out.code = c; return res; }, send: (b: string) => { out.body = b; } };
  await handler({ headers: { host: "app.teste" }, query: { slug } }, res);
  return out;
};
// o jsdom não tem AbortSignal.timeout (o Node da Vercel tem)
if (!("timeout" in AbortSignal)) Object.assign(AbortSignal, { timeout: () => undefined });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("prévia do link da página pública", () => {
  it("leva o nome e a logo da clínica, sem deixar o nome virar HTML", () => {
    const out = withPreview(html, { name: 'Clínica "A" <b>$& & Cia', image: "https://x/logo.png", url: "https://app/agendar/a" });
    expect(out).toContain("<title>Agendar consulta · Clínica &quot;A&quot; &lt;b&gt;$&amp; &amp; Cia</title>");
    expect(out).toContain('property="og:image" content="https://x/logo.png"');
    expect(out).not.toContain("Plataforma de retenção"); expect(out).toContain('<div id="root">');
  });
  it("clínica ligada recebe a prévia; desligada ou com o servidor fora, a página comum abre", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://sb"); vi.stubEnv("VITE_SUPABASE_ANON_KEY", "k");
    let reply: () => Response = () => Response.json({ available: true, clinic: { name: "Clínica Teste", logo_path: "c1/l.png" } });
    vi.stubGlobal("fetch", vi.fn(async (u: string) => (u.endsWith("/index.html") ? new Response(html) : reply())));
    expect((await call("clinica-teste")).body).toContain("https://sb/storage/v1/object/public/clinic-logos/c1/l.png");
    reply = () => Response.json({ available: false });
    expect((await call("clinica-teste")).body).toBe(html);
    reply = () => { throw new Error("fora"); };
    expect(await call("clinica-teste")).toMatchObject({ code: 200, body: html });
  });
});
