import { describe, expect, it } from "vitest";
import { clinicDayColumns, slotAt } from "./clinicDay";
import { blockPeriods, extrasToItems, matchesProfessional } from "./agendaExtras";
import type { AgendaItem } from "@/types/db";

const day = new Date(2027, 0, 11);
const at = (h: number, m = 0, d = 11) => new Date(2027, 0, d, h, m).toISOString();
const appt = (id: string, professional_id: string | null, start: string, end: string | null = null) =>
  ({ id, source: "internal", title: id, starts_at: start, ends_at: end, all_day: false, appointment: { id, professional_id } }) as unknown as AgendaItem;
const pros = [{ id: "a", name: "Ana" }, { id: "b", name: "Bia" }];
const block = (id: string, professional_id: string | null, starts_at: string, ends_at: string) => ({ id, professional_id, kind: "folga" as const, starts_at, ends_at, note: "médico", series_id: null, can_edit: true });

describe("Clínica inteira: uma coluna por profissional", () => {
  it("separa por profissional, mostra quem está sem nada e só cria 'Sem profissional' quando precisa", () => {
    const cols = clinicDayColumns([appt("1", "a", at(9), at(10)), appt("outro-dia", "a", at(9, 0, 12))], pros, day, null);
    expect(cols.map((c) => [c.name, c.events.map((e) => e.item.id)])).toEqual([["Ana", ["1"]], ["Bia", []]]);
    const semPro = clinicDayColumns([appt("2", null, at(9)), appt("3", "desconhecido", at(11))], pros, day, null);
    expect(semPro.map((c) => c.id)).toEqual(["a", "b", "sem"]);
    expect(semPro[2].events).toHaveLength(2);
    const antiga = appt("4", "rec", at(9));
    antiga.appointment!.professional_name = "Recepção";
    expect(clinicDayColumns([antiga], pros, day, null).map((c) => c.name)).toEqual(["Ana", "Bia", "Recepção"]);
  });
  it("bloqueio da clínica toda vai em todas; o de um profissional só na dele; férias de vários dias são cortadas no dia", () => {
    const items = extrasToItems({ blocks: [block("geral", null, at(12), at(13)), block("ferias", "b", at(0, 0, 1), at(0, 0, 20))], reminders: [] }, { b: "Bia" });
    const cols = clinicDayColumns(items, pros, day, null);
    expect(cols[0].events.map((e) => e.item.id)).toEqual(["block:geral"]);
    expect(cols[1].events.map((e) => [e.item.id, e.top, e.bottom])).toContainEqual(["block:ferias", 6 * 60, 23 * 60]);
    expect(items[1].title).toBe("Bloqueio · Folga · Bia · médico");
  });
  it("horários sobrepostos dividem a coluna; o seguinte volta à largura toda", () => {
    const [ana] = clinicDayColumns([appt("1", "a", at(9), at(10)), appt("2", "a", at(9, 30), at(10, 30)), appt("3", "a", at(11), at(12))], pros, day, null);
    expect(ana.events.map((e) => [e.lane, e.lanes])).toEqual([[0, 2], [1, 2], [0, 1]]);
  });
  it("lembrete sem hora fica no topo da coluna, no dia do prazo", () => {
    const items = extrasToItems({ blocks: [], reminders: [{ id: "r", title: "Ligar", starts_at: null, due_on: "2027-01-11", patient_id: null, patient_name: null, professional_id: "a" }] }, {});
    expect(clinicDayColumns(items, pros, day, null)[0].allDay.map((i) => i.title)).toEqual(["Lembrete · Ligar"]);
  });
  it("clique na grade vira horário de 30 em 30", () => {
    expect(slotAt(day, 0, 80).getHours()).toBe(6);
    const s = slotAt(day, 80 * 3 + 45, 80);
    expect([s.getHours(), s.getMinutes()]).toEqual([9, 30]);
  });
  it("filtro por profissional mantém o bloqueio da clínica toda", () => {
    const [geral, dele] = extrasToItems({ blocks: [block("g", null, at(12), at(13)), block("b", "b", at(12), at(13))], reminders: [] }, {});
    expect(matchesProfessional(geral, "a")).toBe(true);
    expect(matchesProfessional(dele, "a")).toBe(false);
  });
});

describe("Repetição do bloqueio", () => {
  const start = new Date(2027, 0, 31, 12, 0);
  const end = new Date(2027, 0, 31, 13, 30);
  const local = (iso: string) => { const d = new Date(iso); return `${d.getDate()}/${d.getMonth() + 1} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`; };
  it("sem repetição é um período só, qualquer que seja o número", () => {
    expect(blockPeriods(start, end, "nenhuma", 9)).toEqual([{ starts_at: start.toISOString(), ends_at: end.toISOString() }]);
  });
  it("semanal mantém o horário e a duração", () => {
    const p = blockPeriods(start, end, "semanal", 3);
    expect(p.map((x) => local(x.starts_at))).toEqual(["31/1 12:00", "7/2 12:00", "14/2 12:00"]);
    expect(p.map((x) => local(x.ends_at))).toEqual(["31/1 13:30", "7/2 13:30", "14/2 13:30"]);
  });
  it("mensal em dia 31 cai no último dia do mês curto, sem pular mês", () => {
    expect(blockPeriods(start, end, "mensal", 3).map((x) => local(x.starts_at))).toEqual(["31/1 12:00", "28/2 12:00", "31/3 12:00"]);
  });
  it("não passa de 60 vezes", () => {
    expect(blockPeriods(start, end, "diaria", 500)).toHaveLength(60);
  });
});
