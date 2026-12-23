// Suplementos e manipulados lidos de PDF, foto ou texto colado (Quadro #2660, entrega 2) — regras PURAS da Conferência:
// o que bloqueia o "Confirmar", como cada item lido vira o mesmo registro do cadastro manual (aba Suplementos, que o app do
// paciente já mostra e lembra) e como o aviso de item repetido é decidido. Sem I/O.
import { hasClinicalAccess } from "../../../supabase/functions/_shared/docread/access";
import { stripAccents } from "../../../supabase/functions/_shared/docread/numbers";
import type { SuppItem, SuppReadResult } from "../../../supabase/functions/_shared/docread/supplements";
import { matchSupplement, type CatalogSupplement } from "@/lib/domain/supplementCatalog";
import { canWriteSurface, DISCIPLINE_REASON, type DisciplinePermissions } from "@/lib/domain/disciplines";
import { emptySupplementForm, normalizeReminderTime, validateSupplement, type SupplementForm, type SupplementPayload } from "@/lib/domain/supplementForm";
import type { Supplement } from "@/types/db";

export type { SuppItem, SuppReadResult };

export const SUPPLEMENT_IMPORT_LABEL = "Ler suplementos de um PDF ou foto";
export const SUPPLEMENT_PASTE_LABEL = "Colar texto";
export const SUPPLEMENT_DONE_PDF = "Itens criados a partir do documento. O PDF original ficou guardado em Documentos.";
export const SUPPLEMENT_DONE_TEXT = "Itens criados a partir do texto colado.";

export interface SupplementImportAccess {
  /** Papel clínico (Recepção/Financeiro/Estoquista = false: nem vê o botão). */
  clinical: boolean;
  canWrite: boolean;
  visible: boolean;
  reason: string | null;
}

/** Mesma regra da aba Suplementos: quem edita suplemento (disciplina Nutricionista) importa; sem papel clínico some; sem disciplina fica travado com o motivo. */
export function supplementImportAccess(perms: DisciplinePermissions, isAdmin: boolean, staffRoles: string[], loading = false): SupplementImportAccess {
  const clinical = !loading && hasClinicalAccess(isAdmin, staffRoles);
  const canWrite = clinical && canWriteSurface(perms, "supplements");
  return { clinical, canWrite, visible: clinical, reason: canWrite ? null : DISCIPLINE_REASON.supplements };
}

// ───────────────────────── datas
/** "2026-12-09" + n dias → ISO (calendário UTC, sem fuso). */
export function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Vigência inclusiva: começa hoje e dura 60 dias → termina no 60º dia (início + 59). */
export function endsOnFor(startsOn: string, days: number | null): string | null {
  return startsOn && days != null && days >= 1 ? addDaysIso(startsOn, days - 1) : null;
}

// ───────────────────────── estado da Conferência
export type DuplicateChoice = "keep" | "replace";

export interface ConfItem {
  /** Entra na lista? (o profissional tira o que não quer.) */
  include: boolean;
  /** Item "a conferir" que o profissional leu e aceitou. */
  checked: boolean;
  name: string;
  brand: string;
  dose: string;
  /** Quando tomar (vira o "Momento" do cadastro, junto com a frequência). */
  moment: string;
  frequency: string;
  /** Duração em dias ("60"); vazio = sem fim. */
  days: string;
  notes: string;
  /** "HH:MM" ou vazio. */
  reminder: string;
  onDuplicate: DuplicateChoice;
  /** Resposta à sugestão do catálogo: "" (sem resposta), "catalog" (usar o nome do catálogo) ou "document" (manter como escrito). */
  libraryChoice?: "" | "catalog" | "document";
}

export interface ImportState {
  items: Record<string, ConfItem>;
  startsOn: string;
}

export const buildTimeLabel = (moment: string | null, frequency: string | null): string =>
  [moment?.trim(), frequency?.trim()].filter(Boolean).join(" · ");

/** Observação do cadastro: o que o documento diz e não tem campo próprio (fórmula, quantidade a aviar, opcional, uso contínuo). */
export function buildNotes(it: SuppItem): string {
  const parts: string[] = [];
  if (it.optional) parts.push("Opcional.");
  if (it.actives?.length) parts.push(`Fórmula: ${it.actives.map((a) => `${a.name} ${a.amount}`).join(" + ")}.`);
  if (it.dispense) parts.push(`Aviar ${it.dispense}.`);
  if (it.durationDays == null && it.durationText) parts.push(`${it.durationText.charAt(0).toUpperCase()}${it.durationText.slice(1)}.`);
  if (it.note) { const n = `${it.note.charAt(0).toUpperCase()}${it.note.slice(1)}`; parts.push(/[.!?]$/.test(n) ? n : `${n}.`); }
  return parts.join(" ");
}

/** "às 8h", "às 08:30" no momento → "08:00" / "08:30" (lembrete do app). Sem horário escrito, não inventa. */
export function reminderFromMoment(moment: string | null): string {
  const m = /às\s*(\d{1,2})(?:[:h](\d{2}))?/i.exec(moment ?? "");
  if (!m) return "";
  const t = normalizeReminderTime(`${m[1]}:${m[2] ?? "00"}`);
  return t ? t.slice(0, 5) : "";
}

export function initConfItem(it: SuppItem): ConfItem {
  return {
    include: true, checked: false, name: it.name ?? "", brand: it.brand ?? "", dose: it.dose ?? "", moment: it.moment ?? "", frequency: it.frequency ?? "",
    days: it.durationDays != null ? String(it.durationDays) : "", notes: buildNotes(it), reminder: reminderFromMoment(it.moment), onDuplicate: "keep",
  };
}

export function initSupplementImport(result: SuppReadResult, today: string): ImportState {
  return { items: Object.fromEntries(result.items.map((i) => [i.id, initConfItem(i)])), startsOn: today };
}

export const setConfItem = (st: ImportState, id: string, patch: Partial<ConfItem>): ImportState =>
  st.items[id] ? { ...st, items: { ...st.items, [id]: { ...st.items[id], ...patch } } } : st;

/** Parecido (não idêntico) no catálogo. Manipulado é fórmula própria: não se compara. */
export function librarySuggestion(source: SuppItem): CatalogSupplement | null {
  if (source.isCompounded) return null;
  const m = matchSupplement(source.name ?? "");
  return m?.status === "similar" ? m.item : null;
}

/** Só a escolha do profissional muda o nome; dose e momento continuam os do documento. */
export function chooseLibrary(st: ImportState, source: SuppItem, choice: "catalog" | "document"): ImportState {
  const item = librarySuggestion(source);
  if (!item) return st;
  return setConfItem(st, source.id, { libraryChoice: choice, name: choice === "catalog" ? item.name : (source.name ?? "") });
}

export const setStartsOn = (st: ImportState, startsOn: string): ImportState => ({ ...st, startsOn });

// ───────────────────────── item repetido
const norm = (s: string) => stripAccents(s).replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const isActive = (s: Pick<Supplement, "ends_on">, today: string) => !s.ends_on || s.ends_on >= today;

/** Item ATIVO (sem fim ou com fim a partir de hoje) com o mesmo nome — igual, ou um nome que começa pelo outro ("Creatina" × "Creatina monohidratada"). */
export function findDuplicate(name: string, existing: readonly Supplement[], today: string): Supplement | null {
  const n = norm(name);
  if (!n) return null;
  return existing.find((s) => {
    if (!isActive(s, today)) return false;
    const e = norm(s.name);
    return e === n || e.startsWith(`${n} `) || n.startsWith(`${e} `);
  }) ?? null;
}

// ───────────────────────── plano da gravação
export interface PlannedItem {
  id: string;
  source: SuppItem;
  conf: ConfItem;
  form: SupplementForm;
  payload: SupplementPayload | null;
  error: string | null;
  duplicate: Supplement | null;
  action: "create" | "replace" | "skip";
  /** Fora do catálogo, com um parecido à espera da resposta do profissional. */
  suggestion: CatalogSupplement | null;
}

export function toForm(conf: ConfItem, startsOn: string): SupplementForm {
  const days = conf.days.trim() === "" ? null : Number(conf.days);
  return {
    ...emptySupplementForm(),
    name: conf.name, dose: conf.dose, timeLabel: buildTimeLabel(conf.moment, conf.frequency), brand: conf.brand, notes: conf.notes, reminderTime: conf.reminder,
    startsOn: days != null && Number.isInteger(days) && days >= 1 ? startsOn : "", endsOn: days != null && Number.isInteger(days) ? (endsOnFor(startsOn, days) ?? "") : "",
  };
}

const daysError = (days: string): string | null => {
  const t = days.trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isInteger(n) && n >= 1 && n <= 1830 ? null : "Duração em dias inválida. Use um número inteiro (ex.: 60) ou deixe vazio.";
};

export function planImport(result: SuppReadResult, st: ImportState, existing: readonly Supplement[], today: string): PlannedItem[] {
  return result.items.map((source) => {
    const conf = st.items[source.id];
    const form = toForm(conf, st.startsOn);
    const v = validateSupplement(form, "supplement");
    const error = conf.include ? daysError(conf.days) ?? (v.ok ? null : v.error) : null;
    const duplicate = conf.include && conf.name.trim() ? findDuplicate(conf.name, existing, today) : null;
    const action: PlannedItem["action"] = !conf.include ? "skip" : duplicate ? (conf.onDuplicate === "replace" ? "replace" : "skip") : "create";
    return { id: source.id, source, conf, form, payload: v.ok ? v.value : null, error, duplicate, action, suggestion: librarySuggestion(source) };
  });
}

export interface ImportStatus {
  /** Itens "a conferir" que ainda não foram conferidos (nem tirados). */
  pending: string[];
  invalid: string[];
  /** Com sugestão do catálogo sem resposta. */
  pendingLibrary: string[];
  /** Quantos serão criados / substituídos / ficam como estão. */
  create: number;
  replace: number;
  keep: number;
  canConfirm: boolean;
  hint: string;
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export function importStatus(planned: readonly PlannedItem[]): ImportStatus {
  const included = planned.filter((p) => p.conf.include);
  const pending = included.filter((p) => p.source.uncertain && !p.conf.checked).map((p) => p.id);
  const invalid = included.filter((p) => p.error != null && !pending.includes(p.id)).map((p) => p.id);
  const create = planned.filter((p) => p.action === "create").length;
  const replace = planned.filter((p) => p.action === "replace").length;
  const keep = included.length - create - replace;
  const pendingLibrary = included.filter((p) => p.action !== "skip" && p.suggestion && !p.conf.libraryChoice).map((p) => p.id);
  let hint: string;
  if (planned.length === 0) hint = "Nada foi lido. Cancele e cadastre à mão.";
  else if (included.length === 0) hint = "Nenhum item marcado para entrar na lista.";
  else if (pending.length > 0) hint = `Confira ${pending.length} ${plural(pending.length, "item", "itens")} em laranja (ou tire da lista) para liberar.`;
  else if (invalid.length > 0) hint = `Corrija ${invalid.length} ${plural(invalid.length, "item", "itens")} com valor inválido.`;
  else if (pendingLibrary.length > 0) hint = `Responda a sugestão do catálogo em ${pendingLibrary.length} ${plural(pendingLibrary.length, "item", "itens")} para liberar.`;
  else if (create + replace === 0) hint = "Todos os itens marcados já existem e ficam como estão. Troque para substituir, se quiser.";
  else hint = `Tudo conferido. Nada foi salvo ainda: ${create} ${plural(create, "item novo", "itens novos")}${replace ? ` e ${replace} ${plural(replace, "substituição", "substituições")}` : ""}.`;
  const canConfirm = planned.length > 0 && pending.length === 0 && invalid.length === 0 && pendingLibrary.length === 0 && create + replace > 0;
  return { pending, invalid, pendingLibrary, create, replace, keep, canConfirm, hint };
}

/** Quantos itens o profissional mudou em relação ao que foi lido (vai para o rastro, sem os valores). */
export function correctedCount(result: SuppReadResult, st: ImportState): number {
  return result.items.filter((i) => {
    const a = initConfItem(i), b = st.items[i.id];
    return b?.include && (a.name !== b.name || a.brand !== b.brand || a.dose !== b.dose || a.moment !== b.moment || a.frequency !== b.frequency || a.days !== b.days || a.notes !== b.notes || a.reminder !== b.reminder);
  }).length;
}

export function documentTitleSupplements(mode: "demo" | "openai", dateIso: string): string {
  const [y, m, d] = dateIso.split("-");
  return `Suplementos · lido pela Vertexa IA${mode === "demo" ? " (demonstração)" : ""}, conferido em ${d}/${m}/${y}`;
}
