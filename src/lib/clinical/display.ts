import type { EncounterPeople } from "@/lib/api/clinical";

const TZ = "America/Sao_Paulo";
const PARTS = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** Data e hora sempre no relógio de Brasília, qualquer que seja o fuso do aparelho. */
export function formatDateTimeBr(iso: string): string {
  const p = Object.fromEntries(PARTS.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}/${p.year} às ${p.hour}:${p.minute}`;
}

/** Data em Brasília. "AAAA-MM-DD" (sem hora) é a própria data civil e não passa por fuso. */
export function formatDateBr(iso: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
  return formatDateTimeBr(iso).split(" às ")[0];
}

const TYPE_LABEL: Record<string, string> = {
  nutritionist: "Nutricionista",
  physio: "Fisioterapeuta",
  trainer: "Educador físico",
  doctor: "Médico(a)",
  other: "",
};

/** Seção "Profissional" (preenchida pelo sistema, não pela IA). */
export function professionalSectionValues(
  people: EncounterPeople | null | undefined,
  startedAt: string,
): Array<{ label: string; value: string }> {
  const council = [people?.type ? TYPE_LABEL[people.type] ?? "" : "", people?.registry ?? ""].filter(Boolean).join(" · ");
  return [
    { label: "Nome", value: people?.professional ?? "—" },
    { label: "Conselho e número", value: council || "Não informado no cadastro" },
    { label: "Data e hora do atendimento", value: formatDateTimeBr(startedAt) },
  ];
}
