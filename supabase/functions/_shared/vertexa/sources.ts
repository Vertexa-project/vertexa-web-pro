// A fonte aparece na tela ("fonte: Agenda"). O modelo às vezes devolvia o nome interno do bloco do pedido ("FATOS", "TELA ATUAL: Hoje",
// "PEDIDO DO PROFISSIONAL"; Quadro #2660, D281): aqui só passa fonte que existe nos fatos ou um nome que a pessoa entende.
import type { AiReply, Fact } from "./types.ts";

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[[\]]/g, "").trim();

export function cleanSource(raw: string, facts: Fact[], label = ""): string {
  const s = raw.replace(/^\s*fonte:\s*/i, "").trim();
  if (!s) return s; // sem fonte continua barrado na validação
  if (facts.some((f) => norm(f.source) === norm(s))) return s;
  const hit = facts.find((f) => [f.key, f.label].some((k) => norm(k) === norm(s))) ?? facts.find((f) => label !== "" && norm(f.label) === norm(label));
  if (hit) return hit.source;
  if (/pedido/i.test(s)) return "Seu pedido";
  if (/tela/i.test(s)) return "Tela aberta";
  return "Dados do sistema";
}

export function withCleanSources(r: AiReply, facts: Fact[]): AiReply {
  return {
    ...r,
    items: r.items.map((i) => ({ ...i, source: cleanSource(i.source, facts, i.text.split(":")[0]) })),
    draft: r.draft && { ...r.draft, fields: r.draft.fields.map((f) => ({ ...f, source: cleanSource(f.source, facts, f.label) })) },
  };
}
