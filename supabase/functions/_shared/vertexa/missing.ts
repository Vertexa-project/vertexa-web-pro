// "Quem está sem registrar?" (Quadro #2660, D281): a lista é dado do sistema, então quem monta é o sistema. Pelo modelo, a mesma
// pergunta ora esquecia um paciente do Foco do dia, ora respondia que não havia dados. Total = "Com pendências" da tela Hoje.
import { classify } from "./attention.ts";
import { FOCO_MAX, toAtt, type RawPatient } from "./context.ts";
import type { AiReply, Fact } from "./types.ts";

const SOURCE = "Pendências de registro";
const dias = (n: number) => `${n} ${n === 1 ? "dia" : "dias"}`;

/** Primeiro quem usava o app e parou há mais tempo, depois quem tem algo recente faltando e, no fim, quem nunca registrou. */
const rank = (since: number | null) => (since == null ? 2 : since >= 8 ? 0 : 1);

export function missingRecords(patients: RawPatient[], now: number): { facts: Fact[]; reply: AiReply } {
  const rows = patients
    .map((p) => ({ p, a: classify(toAtt(p), now) }))
    .filter((r) => r.a.hasPendency)
    .sort((x, y) => rank(x.a.since) - rank(y.a.since) || (y.a.since ?? 0) - (x.a.since ?? 0) || (x.p.name ?? "").localeCompare(y.p.name ?? "", "pt-BR"));
  const shown = rows.slice(0, FOCO_MAX);
  const facts: Fact[] = [
    { key: "pendreg_total", label: "Pacientes com registro faltando", value: rows.length, source: SOURCE },
    { key: "pendreg_listados", label: "Pacientes listados", value: shown.length, source: SOURCE },
    ...shown.map((r): Fact => {
      const why = r.a.reasons.find((x) => x.kind !== "adherence_drop");
      return {
        key: `pendreg:${r.p.id}`,
        label: r.p.name ?? "Sem nome",
        value: r.a.since != null && r.a.since > 0 ? `Sem registro há ${dias(r.a.since)}` : (why?.label ?? "Falta registrar"),
        source: SOURCE,
        patientId: r.p.id,
        reason: why?.kind ?? null,
      };
    }),
  ];
  const n = rows.length;
  const base = { draft: null, blocked: null, actions: [{ label: "Ver todos os pacientes", to: "/pacientes" }] };
  if (!n) return { facts, reply: { ...base, text: patients.length ? "Ninguém está com registro faltando: peso, foto e treino estão em dia." : "Nenhum paciente ativo na sua lista.", items: [] } };
  const head = `${n} ${n === 1 ? "paciente está" : "pacientes estão"} com registro de peso, foto ou treino faltando.`;
  return {
    facts,
    reply: {
      ...base,
      text: shown.length < n ? `${head} Mostro ${shown.length}, começando por quem parou há mais tempo; a lista completa está em Pacientes.` : head,
      items: facts.slice(2).map((f) => ({ text: `${f.label}: ${f.value}`, source: f.source })),
    },
  };
}
