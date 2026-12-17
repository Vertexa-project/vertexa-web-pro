// Quadro #2569 — Memed: traduz o payload do evento prescricaoImpressa para o documento clínico do Vertexa (receita | exames | atestado | relatorio).
export type DocType = "receita" | "exames" | "atestado" | "relatorio";
export interface MappedPrescription {
  externalId: string; docType: DocType; title: string; content: string;
  items: { name: string; dose: string; posology: string; quantity: string }[]; signedAt: string;
}
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const plain = (s: string): string => s.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const clip = (s: string, n: number): string => (s.length > n ? s.slice(0, n) : s);
const DASH = "—";

/** O evento entrega { prescricao: { id, ... } } (ou o objeto da prescrição direto). Id só com letras/dígitos/hífen, até 60. */
export function extractPrescriptionId(raw: unknown): string | null {
  const root = isObj(raw) ? raw : null;
  const p = root && isObj(root.prescricao) ? root.prescricao : root;
  const id = p ? str(p.id).trim() : "";
  return /^[A-Za-z0-9_-]{1,60}$/.test(id) ? id : null;
}

/** "2026-12-17 15:00:00" ou "17/12/2026 15:00:00", horário de Brasília. */
export function parseSignedAt(p: Obj, now: Date): string {
  const iso = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(str(p.prescriptionDateOriginal));
  const br = /^(\d{2})\/(\d{2})\/(\d{4})[ T](\d{2}):(\d{2}):(\d{2})/.exec(str(p.created_at));
  const parts = iso ? [iso[1], iso[2], iso[3], iso[4], iso[5], iso[6]] : br ? [br[3], br[2], br[1], br[4], br[5], br[6]] : null;
  if (!parts) return now.toISOString();
  const d = new Date(`${parts[0]}-${parts[1]}-${parts[2]}T${parts[3]}:${parts[4]}:${parts[5]}-03:00`);
  return Number.isNaN(d.getTime()) ? now.toISOString() : d.toISOString();
}

export function mapPrescription(raw: unknown, now: Date): MappedPrescription | null {
  const id = extractPrescriptionId(raw);
  if (!id) return null;
  const root = raw as Obj;
  const p = isObj(root.prescricao) ? root.prescricao : root;
  const meds = (Array.isArray(p.medicamentos) ? p.medicamentos : []).filter(isObj).slice(0, 50);
  const kind = (m: Obj): "exame" | "atestado" | "custom" | "medicamento" =>
    str(m.tipo) === "exame" ? "exame" : str(m.tipo) === "custom" ? (str(m.custom_categoria) === "atestado" ? "atestado" : "custom") : "medicamento";
  const by = { exame: [] as Obj[], atestado: [] as Obj[], custom: [] as Obj[], medicamento: [] as Obj[] };
  for (const m of meds) by[kind(m)].push(m);
  const docType: DocType = by.medicamento.length ? "receita" : by.exame.length ? "exames" : by.atestado.length ? "atestado" : "relatorio";
  const name = (m: Obj) => clip(plain(str(m.nome) || str(m.titulo) || str(m.descricao)), 160);
  const asItem = (m: Obj) => ({
    name: name(m) || DASH,
    dose: clip(plain(str(m.descricao)), 80) || DASH,
    posology: clip(plain(str(m.sanitized_posology) || str(m.posologia)), 200) || DASH,
    quantity: clip([str(m.quantidade), str(m.unit)].filter(Boolean).join(" ").trim(), 40) || DASH,
  });
  const items = docType === "receita" ? by.medicamento.map(asItem) : docType === "exames" ? by.exame.map((m) => ({ name: name(m) || DASH, dose: "", posology: "", quantity: "" })) : [];
  const text = [...by.atestado, ...by.custom].map((m) => `${name(m)}${plain(str(m.posologia)) ? ": " + plain(str(m.posologia)) : ""}`).filter(Boolean).join("\n");
  const head = `Documento emitido pela Memed (prescrição nº ${id}). O PDF assinado fica anexado a este documento.`;
  const titleOf: Record<DocType, string> = { receita: "Receita", exames: "Pedido de exames", atestado: "Atestado", relatorio: "Documento" };
  return {
    externalId: id, docType, title: `${titleOf[docType]} Memed nº ${id}`,
    content: clip(docType === "receita" || docType === "exames" ? head : `${head}\n${text}`.trim(), 20000),
    items, signedAt: parseSignedAt(p, now),
  };
}
