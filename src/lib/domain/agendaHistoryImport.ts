// Importar o histórico de consultas por planilha (Quadro #3428 · C22): lê .xlsx/.csv e entrega as linhas ao servidor, que
// decide o que é novo, repetido ou problema (a prévia e a gravação usam a mesma conta). Aqui só se reconhece coluna e formato.
import { parseDelimited } from "./patientImport";
import { ImportFileError, readXlsx } from "./patientImportFile";

export const HISTORY_MAX_ROWS = 3000;
const MAX_BYTES = 5 * 1024 * 1024;

export interface HistoryRow {
  line: number; date: string; time: string; name: string; phone: string; cpf: string; service: string; unit: string; professional: string;
  value_cents: number | null; payment: string; situation: string;
}
type Field = Exclude<keyof HistoryRow, "line" | "value_cents"> | "value";

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const ALIASES: Record<Field, string[]> = {
  date: ["data", "data da consulta", "data consulta", "dia", "data e hora"], time: ["hora", "horario", "inicio"], name: ["paciente", "nome", "nome do paciente", "nome paciente"],
  phone: ["telefone", "celular", "whatsapp", "fone", "contato"], cpf: ["cpf"], service: ["servico", "procedimento", "tipo", "tipo de consulta", "consulta"],
  unit: ["local", "unidade", "cidade", "consultorio"], professional: ["profissional", "medico", "medica", "doutor"], value: ["valor", "valor r", "preco"],
  payment: ["pagamento", "forma de pagamento", "forma pagamento"], situation: ["situacao", "status", "desfecho", "comparecimento"],
};
export const FIELD_LABEL: Record<Field, string> = { date: "Data", time: "Hora", name: "Paciente", phone: "Telefone", cpf: "CPF", service: "Serviço", unit: "Local", professional: "Profissional", value: "Valor", payment: "Pagamento", situation: "Status" };

/** "05/03/2026", "5/3/26", "2026-03-05", com ou sem hora junto. Formato desconhecido volta como veio: o servidor recusa a linha. */
export function parseDateTime(raw: string): { date: string; time: string } {
  const text = raw.trim();
  const br = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})(?:[ T,]+(.*))?$/.exec(text);
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[ T]+(.*))?$/.exec(text);
  if (br) {
    const year = br[3].length === 2 ? `20${br[3]}` : br[3];
    return { date: `${year}-${br[2].padStart(2, "0")}-${br[1].padStart(2, "0")}`, time: parseTime(br[4] ?? "") };
  }
  if (iso) return { date: `${iso[1]}-${iso[2]}-${iso[3]}`, time: parseTime(iso[4] ?? "") };
  return { date: text, time: "" };
}
export function parseTime(raw: string): string {
  const m = /^(\d{1,2})\s*(?:[:h]\s*(\d{2})?)/i.exec(raw.trim());
  if (!m || Number(m[1]) > 23 || Number(m[2] ?? 0) > 59) return "";
  return `${m[1].padStart(2, "0")}:${m[2] ?? "00"}`;
}
/** "R$ 1.200,50", "1200.5" ou "1200" → centavos; vazio ou texto → null. */
export function parseCents(raw: string): number | null {
  let t = raw.replace(/r\$|\s/gi, "");
  if (!t) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}
export function parseSituation(raw: string): string {
  const t = norm(raw);
  if (!raw.trim() || /^(agendad|confirmad|marcad|sem desfecho|pendente)/.test(t)) return "agendada";
  if (/^(nao compareceu|falt|no show)/.test(t)) return "faltou";
  if (/^(cancelad|desmarcad)/.test(t)) return /pela|profissional|clinica|medic/.test(t) ? "cancelada_profissional" : "cancelada_paciente";
  if (/^(realizad|atendid|concluid|compareceu|finalizad|efetuad|ok$)/.test(t)) return "realizada";
  return "desconhecida";
}
export function parsePayment(raw: string): string {
  const t = norm(raw);
  if (!t) return "";
  if (t.includes("pix")) return "pix";
  if (/cartao|credito|debito/.test(t)) return "cartao";
  if (t.includes("dinheiro") || t.includes("especie")) return "dinheiro";
  if (/transfer|ted|doc\b/.test(t)) return "transferencia";
  if (t.includes("convenio") || t.includes("plano")) return "convenio";
  return "outro";
}

export interface HistoryFile { rows: HistoryRow[]; recognized: string[]; ignored: string[] }

export function mapHistory(matrix: string[][]): HistoryFile {
  const [header, ...body] = matrix;
  if (!header || body.length === 0) throw new ImportFileError("A planilha precisa do cabeçalho e de pelo menos uma consulta.");
  const col = new Map<Field, number>(); const ignored: string[] = [];
  header.forEach((h, i) => {
    const field = (Object.keys(ALIASES) as Field[]).find((f) => !col.has(f) && ALIASES[f].includes(norm(h ?? "")));
    if (field) col.set(field, i); else if ((h ?? "").trim()) ignored.push(h.trim());
  });
  if (!col.has("date") || !col.has("name")) throw new ImportFileError("Não achei as colunas Data e Paciente na primeira linha. Use a planilha modelo.");
  if (body.length > HISTORY_MAX_ROWS) throw new ImportFileError(`A planilha tem ${body.length} linhas; o limite é ${HISTORY_MAX_ROWS} por vez. Divida em partes.`);
  const rows = body.map((cells, i) => {
    const get = (f: Field) => (col.has(f) ? (cells[col.get(f)!] ?? "").trim() : "");
    const when = parseDateTime(get("date"));
    return {
      line: i + 2, date: when.date, time: parseTime(get("time")) || when.time, name: get("name"), phone: get("phone"), cpf: get("cpf"), service: get("service"),
      unit: get("unit"), professional: get("professional"), value_cents: parseCents(get("value")), payment: parsePayment(get("payment")), situation: parseSituation(get("situation")),
    };
  });
  return { rows, recognized: [...col.keys()].map((f) => FIELD_LABEL[f]), ignored };
}

export async function readHistoryFile(file: { name: string; size: number; arrayBuffer: () => Promise<ArrayBuffer> }): Promise<HistoryFile> {
  if (file.size > MAX_BYTES) throw new ImportFileError("O arquivo passa de 5 MB. Divida a planilha em partes menores.");
  const lower = file.name.toLowerCase();
  if (!/\.(xlsx|csv)$/.test(lower)) throw new ImportFileError("Use um arquivo .xlsx ou .csv.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  // .csv que na verdade é um .xlsx renomeado também abre
  if (lower.endsWith(".xlsx") || (bytes[0] === 0x50 && bytes[1] === 0x4b)) return mapHistory(readXlsx(bytes, { keepTime: true }));
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { text = new TextDecoder("windows-1252").decode(bytes); }
  return mapHistory(parseDelimited(text));
}

export const HISTORY_TEMPLATE = "\uFEFFData;Hora;Paciente;Telefone;CPF;Serviço;Local;Profissional;Valor;Pagamento;Status\r\n05/03/2026;14:00;Nome do paciente;(11) 90000-0000;;Consulta;Manaus;;600,00;Pix;Realizada\r\n";
