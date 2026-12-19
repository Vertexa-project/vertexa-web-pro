// Quadro #2570 · Entrega 1 — Importar a exportação oficial da Doctoralia (pacientes, consultas antigas, notas clínicas, anexos).
// Tudo puro (sem rede, sem disco): lê as linhas já separadas do CSV e monta o plano. O script scripts/c2570-doctoralia-import.ts faz a E/S.
// Regra: dado de saúde nunca é gravado em teste, log ou memória; os testes usam linhas inventadas.

export type Situation = "realizada" | "cancelada_paciente" | "cancelada_profissional";
export type UnitKey = "online" | "riopreto" | "manaus";

export const DOCTORALIA_TZ: Record<UnitKey, { name: string; offset: string }> = {
  online: { name: "America/Sao_Paulo", offset: "-03:00" },
  riopreto: { name: "America/Sao_Paulo", offset: "-03:00" },
  manaus: { name: "America/Manaus", offset: "-04:00" },
};

// ---------------------------------------------------------------------------------------------
// Texto e identificadores
// ---------------------------------------------------------------------------------------------
export const norm = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export function cpfIsValid(cpf: string): boolean {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  for (const n of [9, 10]) {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(cpf[i]) * (n + 1 - i);
    const r = ((s * 10) % 11) % 10;
    if (r !== Number(cpf[n])) return false;
  }
  return true;
}

/** Telefone BR só com dígitos, sem o 55; 10 ou 11 dígitos, senão nulo (mesma regra do servidor: private.import_phone_key). */
export function phoneKey(raw: string): string | null {
  const d = raw.replace(/\D/g, "");
  if (!d) return null;
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) return d.slice(2);
  return d.length === 10 || d.length === 11 ? d : null;
}

// ---------------------------------------------------------------------------------------------
// Linhas do CSV (cabeçalho -> valor)
// ---------------------------------------------------------------------------------------------
export type Row = Record<string, string>;

/** CSV (aspas, \r\n, BOM) em linhas com cabeçalho. */
export function parseCsv(text: string): Row[] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++; } else q = false;
      } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c !== "")) rows.push(row);
  const [head, ...body] = rows;
  if (!head) return [];
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}

// ---------------------------------------------------------------------------------------------
// Pacientes
// ---------------------------------------------------------------------------------------------
export interface PatientRow {
  line: number;
  source_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  birth_date: string | null;
  cpf: string | null;
  sex: "feminino" | "masculino" | null;
}
export interface Skip {
  source_id: string;
  reason: string;
}
export interface PatientsParsed {
  rows: PatientRow[];
  /** Linhas que não entram (sem nome ou sem id). */
  skipped: Skip[];
  /** Campos que vieram preenchidos mas inválidos e foram deixados de fora (o cadastro entra mesmo assim). */
  dropped: { email: number; phone: number; cpf: number; birth_date: number };
  /** Texto da "ficha do cadastro" (observações, medicações, endereço...) por paciente: vira uma nota no Histórico. */
  extras: Map<string, string>;
}

const EXTRA_FIELDS: Array<[string, string]> = [
  ["observations", "Observações"], ["precedents", "Antecedentes"], ["medications", "Medicações"], ["allergies", "Alergias"],
  ["other information", "Outras informações"], ["profession", "Profissão"], ["address street", "Rua"], ["address number", "Número"],
  ["address neighbordhood", "Bairro"], ["address city", "Cidade"], ["address state", "Estado"], ["address postal code", "CEP"],
];

const validDate = (s: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

export function parsePatients(rows: Row[], today: string): PatientsParsed {
  const out: PatientsParsed = { rows: [], skipped: [], dropped: { email: 0, phone: 0, cpf: 0, birth_date: 0 }, extras: new Map() };
  rows.forEach((r, i) => {
    const id = (r["id"] ?? "").trim();
    const name = `${r["first name"] ?? ""} ${r["last name"] ?? ""}`.replace(/\s+/g, " ").trim();
    if (!id) return void out.skipped.push({ source_id: `linha ${i + 2}`, reason: "sem_id" });
    if (!name) return void out.skipped.push({ source_id: id, reason: "sem_nome" });
    let email = (r["email"] ?? "").trim().toLowerCase() || null;
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { email = null; out.dropped.email++; }
    const rawPhone = (r["phone"] ?? "").replace(/^'/, "").trim();
    let phone: string | null = rawPhone || null;
    if (phone && !phoneKey(phone)) { phone = null; out.dropped.phone++; }
    let birth = (r["date of birth"] ?? "").trim() || null;
    if (birth && (!validDate(birth) || birth > today || birth < "1900-01-01")) { birth = null; out.dropped.birth_date++; }
    const doc = (r["document"] ?? "").replace(/\D/g, "");
    let cpf: string | null = null;
    if (doc.length === 11) { if (cpfIsValid(doc)) cpf = doc; else out.dropped.cpf++; }
    const g = (r["gender"] ?? "").trim().toLowerCase();
    const sex = g === "male" ? "masculino" : g === "female" ? "feminino" : null;
    out.rows.push({ line: i + 2, source_id: id, name, email, phone, birth_date: birth, cpf, sex });
    const lines = EXTRA_FIELDS.map(([k, label]) => ((r[k] ?? "").trim() ? `${label}: ${r[k].trim()}` : "")).filter(Boolean);
    if (lines.length) out.extras.set(id, lines.join("\n"));
  });
  return out;
}

/** Quem já existe na clínica (só chaves; vem de public.patient_import_dedupe_keys). */
export interface ExistingKey {
  patient_id: string;
  email: string | null;
  name: string;
  birth_date: string | null;
  phone_key: string | null;
  cpf_key: string | null;
}
export type DupReason = "email" | "cpf" | "telefone" | "nome_nascimento";

/** Nomes de pessoas diferentes que dividem e-mail, CPF ou telefone (casal, mãe e filho) não podem virar o mesmo prontuário. */
export function sameName(a: string, b: string): boolean {
  const ta = norm(a).split(" ").filter(Boolean);
  const tb = norm(b).split(" ").filter(Boolean);
  if (!ta.length || !tb.length) return false;
  if (ta[0] === tb[0]) return true;
  const [small, big] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  return small.every((t) => big.includes(t));
}

export interface Classified {
  source_id: string;
  /** novo = cadastro novo; existente = liga ao cadastro que já existe (mesma pessoa); separado = chave repetida com OUTRA pessoa: entra como cadastro próprio, sem a chave repetida. */
  status: "novo" | "existente" | "separado";
  reason?: DupReason;
  /** Onde está o cadastro com que bateu: já na clínica ou outra linha do mesmo arquivo. */
  where?: "clinica" | "arquivo";
  /** Chaves tiradas do cadastro separado (ficam só na ficha de cadastro, como texto). */
  strip?: ("email" | "cpf")[];
  force?: boolean;
}

/** Mesma ordem do servidor (import_dup_matches): e-mail, CPF, telefone, nome + nascimento; o primeiro do arquivo vale. */
export function classifyPatients(rows: PatientRow[], existing: ExistingKey[]): Classified[] {
  type K = { email: string | null; cpf: string | null; phone: string | null; nb: string | null; name: string; where: "clinica" | "arquivo" };
  const keys: K[] = existing.map((e) => ({
    email: e.email?.toLowerCase() ?? null, cpf: e.cpf_key, phone: e.phone_key, nb: e.birth_date ? `${norm(e.name)}|${e.birth_date}` : null, name: e.name, where: "clinica",
  }));
  const order: Array<[DupReason, "email" | "cpf" | "phone" | "nb"]> = [["email", "email"], ["cpf", "cpf"], ["telefone", "phone"], ["nome_nascimento", "nb"]];
  const out: Classified[] = [];
  for (const r of rows) {
    const k = { email: r.email, cpf: r.cpf, phone: r.phone ? phoneKey(r.phone) : null, nb: r.birth_date ? `${norm(r.name)}|${r.birth_date}` : null };
    const hits = order
      .filter(([, f]) => k[f] != null)
      .map(([reason, f]) => ({ reason, f, entry: keys.find((x) => x[f] === k[f]) }))
      .filter((h): h is { reason: DupReason; f: "email" | "cpf" | "phone" | "nb"; entry: K } => !!h.entry);
    const best = hits[0];
    if (!best) {
      out.push({ source_id: r.source_id, status: "novo" });
      keys.push({ ...k, name: r.name, where: "arquivo" });
    } else if (sameName(r.name, best.entry.name)) {
      out.push({ source_id: r.source_id, status: "existente", reason: best.reason, where: best.entry.where });
    } else {
      const strip = hits.filter((h) => h.f === "email" || h.f === "cpf").map((h) => h.f as "email" | "cpf");
      out.push({ source_id: r.source_id, status: "separado", reason: best.reason, where: best.entry.where, strip, force: hits.some((h) => h.f === "phone") });
      keys.push({ email: strip.includes("email") ? null : k.email, cpf: strip.includes("cpf") ? null : k.cpf, phone: k.phone, nb: k.nb, name: r.name, where: "arquivo" });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Consultas
// ---------------------------------------------------------------------------------------------
export interface UnitInfo { id: string; name: string; is_telemedicine: boolean }
export interface ServiceInfo { id: string; name: string }

/** Agenda da Doctoralia -> unidade lógica (Telemedicina=online; Britannia/Consultório Júliana = Rio Preto; Vieiralves/Clínica Manaus = Manaus). */
export function agendaUnitKey(agenda: string): UnitKey | null {
  const a = norm(agenda);
  if (a.includes("telemedicina")) return "online";
  if (a.includes("vieiralves") || a.includes("manaus")) return "manaus";
  if (a.includes("britannia") || (a.includes("consultorio") && a.includes("santiago"))) return "riopreto";
  return null;
}

/** Unidades da clínica por unidade lógica. Sem correspondência única, a chave fica de fora (e a consulta entra sem unidade, avisando). */
export function resolveUnits(units: UnitInfo[]): Partial<Record<UnitKey, string>> {
  const pick = (f: (u: UnitInfo) => boolean) => { const m = units.filter(f); return m.length === 1 ? m[0].id : undefined; };
  const res: Partial<Record<UnitKey, string>> = {
    online: pick((u) => u.is_telemedicine),
    manaus: pick((u) => norm(u.name).includes("vieiralves") || norm(u.name).includes("manaus")),
    riopreto: pick((u) => !u.is_telemedicine && /consultorio/.test(norm(u.name)) && /santiago/.test(norm(u.name)) && !/vieiralves/.test(norm(u.name))),
  };
  return Object.fromEntries(Object.entries(res).filter(([, v]) => v)) as Partial<Record<UnitKey, string>>;
}

const STOP = new Set(["de", "do", "da", "dos", "das", "e"]);
const tokens = (s: string): string[] =>
  norm(s).split(" ").filter((t) => t && !STOP.has(t)).map((t) => (t === "esporte" ? "esportiva" : t));

/** Serviço da clínica pelo nome normalizado (sem criar serviço novo): igual, ou todas as palavras de um dentro do outro; ambíguo = sem serviço. */
export function matchService(name: string, services: ServiceInfo[]): ServiceInfo | null {
  const t = tokens(name);
  if (!t.length) return null;
  const key = t.join(" ");
  const exact = services.filter((s) => tokens(s.name).join(" ") === key);
  if (exact.length === 1) return exact[0];
  const sub = services.filter((s) => {
    const st = tokens(s.name);
    const [small, big] = t.length <= st.length ? [t, st] : [st, t];
    return small.filter((x) => x !== "consulta").length >= 1 && small.every((x) => big.includes(x));
  });
  return sub.length === 1 ? sub[0] : null;
}

export function mapSituation(status: string): Situation {
  if (status === "CanceledByPatient") return "cancelada_paciente";
  if (status.startsWith("Canceled")) return "cancelada_profissional";
  return "realizada";
}

/** "2023-01-16 14:30" no fuso da unidade -> instante ISO (UTC). */
export function localToIso(local: string, offset: string): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/.exec(local.trim());
  if (!m || !validDate(m[1])) return null;
  const d = new Date(`${m[1]}T${m[2]}:00${offset}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export interface AppointmentRow {
  source_id: string;
  patient_source_id: string;
  starts_at: string;
  ends_at: string | null;
  timezone: string;
  unit_key: UnitKey | null;
  unit_id: string | null;
  service_id: string | null;
  service_name: string;
  situation: Situation;
  type: "consulta" | "retorno";
  title: string;
  notes: string | null;
}
export interface AppointmentsPlan {
  rows: AppointmentRow[];
  skipped: Skip[];
  noService: number;
  noUnit: number;
}

export function planAppointments(
  rows: Row[],
  ctx: { patientIds: Set<string>; unitIds: Partial<Record<UnitKey, string>>; services: ServiceInfo[]; now: Date },
): AppointmentsPlan {
  const out: AppointmentsPlan = { rows: [], skipped: [], noService: 0, noUnit: 0 };
  const seen = new Set<string>();
  for (const r of rows) {
    const src = (r["eventId"] ?? "").trim();
    if (!src) { out.skipped.push({ source_id: "(sem eventId)", reason: "sem_id" }); continue; }
    if (seen.has(src)) { out.skipped.push({ source_id: src, reason: "repetida_no_arquivo" }); continue; }
    seen.add(src);
    const pid = (r["patientId"] ?? "").trim();
    if (!ctx.patientIds.has(pid)) { out.skipped.push({ source_id: src, reason: "paciente_fora_da_lista" }); continue; }
    const key = agendaUnitKey(r["agenda"] ?? "");
    const tz = DOCTORALIA_TZ[key ?? "riopreto"];
    const starts = localToIso(r["start time"] ?? "", tz.offset);
    if (!starts) { out.skipped.push({ source_id: src, reason: "data_invalida" }); continue; }
    if (new Date(starts).getTime() >= ctx.now.getTime()) { out.skipped.push({ source_id: src, reason: "consulta_futura" }); continue; }
    const end = localToIso(r["end time"] ?? "", tz.offset);
    const svcName = (r["service"] ?? "").trim();
    const svc = matchService(svcName, ctx.services);
    const unitId = key ? ctx.unitIds[key] ?? null : null;
    if (!svc) out.noService++;
    if (!unitId) out.noUnit++;
    out.rows.push({
      source_id: src, patient_source_id: pid, starts_at: starts, ends_at: end && end > starts ? end : null, timezone: tz.name,
      unit_key: key, unit_id: unitId, service_id: svc?.id ?? null, service_name: svcName,
      situation: mapSituation((r["appointment status"] ?? "").trim()),
      type: /retorno/.test(norm(svcName)) ? "retorno" : "consulta",
      title: svcName || "Consulta", notes: (r["comments"] ?? "").trim() || null,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Notas clínicas e anexos
// ---------------------------------------------------------------------------------------------
export interface NoteRow {
  source_id: string;
  patient_source_id: string;
  appointment_source_id: string | null;
  date: string;
  /** Instante da nota quando não há consulta ligada (meio-dia no fuso de Brasília, para não cair no dia anterior). */
  at: string;
  text: string;
  parts: number;
}

/** Um episódio = uma nota: as linhas na ordem da sequência, texto íntegro (medicação leva o rótulo). */
export function planNotes(rows: Row[]): { rows: NoteRow[]; skipped: Skip[] } {
  const byEp = new Map<string, Row[]>();
  for (const r of rows) {
    const ep = (r["episodeId"] ?? "").trim();
    if (!ep) continue;
    byEp.set(ep, [...(byEp.get(ep) ?? []), r]);
  }
  const out: NoteRow[] = [];
  const skipped: Skip[] = [];
  for (const [ep, list] of byEp) {
    const sorted = [...list].sort((a, b) => Number(a["sequence"]) - Number(b["sequence"]));
    const parts = sorted
      .map((r) => {
        const v = r["value"] ?? "";
        if (!v.trim()) return "";
        return (r["title"] ?? "") === "Medication" ? `Medicação: ${v}` : v;
      })
      .filter(Boolean);
    const date = sorted.map((r) => r["date"]).filter(validDate).sort()[0];
    if (!parts.length) { skipped.push({ source_id: ep, reason: "nota_vazia" }); continue; }
    if (!date) { skipped.push({ source_id: ep, reason: "data_invalida" }); continue; }
    out.push({
      source_id: ep, patient_source_id: sorted[0]["patientId"], appointment_source_id: sorted.map((r) => r["appointmentId"]).find(Boolean) || null,
      date, at: `${date}T12:00:00-03:00`, text: parts.join("\n\n"), parts: parts.length,
    });
  }
  return { rows: out, skipped };
}

export interface FileRow {
  source_id: string;
  patient_source_id: string;
  episode_id: string;
  name: string;
  /** Caminho no pacote, relativo à pasta HealthRecords. */
  rel_path: string;
  mime: string;
}
const MIME: Record<string, string> = {
  pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};
export function planFiles(rows: Row[], patientIds: Set<string>): { rows: FileRow[]; skipped: Skip[] } {
  const out: FileRow[] = [];
  const skipped: Skip[] = [];
  for (const r of rows) {
    const rel = (r["attachment path"] ?? "").trim();
    const pid = (r["patientId"] ?? "").trim();
    if (!rel) { skipped.push({ source_id: "(sem caminho)", reason: "sem_caminho" }); continue; }
    if (!patientIds.has(pid)) { skipped.push({ source_id: rel, reason: "paciente_fora_da_lista" }); continue; }
    const ext = (rel.split(".").pop() ?? "").toLowerCase();
    if (!MIME[ext]) { skipped.push({ source_id: rel, reason: "formato_nao_suportado" }); continue; }
    out.push({ source_id: `${pid}|${rel}`, patient_source_id: pid, episode_id: (r["episodeId"] ?? "").trim(), name: (r["attachment name"] ?? "").trim() || rel.split("/").pop() || "anexo", rel_path: rel, mime: MIME[ext] });
  }
  return { rows: out, skipped };
}

/** Nome seguro para o storage (o original fica no título). */
export function storageName(name: string): string {
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) : "";
  const base = norm(dot > 0 ? name.slice(0, dot) : name).replace(/ /g, "-").slice(0, 80) || "anexo";
  return ext ? `${base}.${ext}` : base;
}
