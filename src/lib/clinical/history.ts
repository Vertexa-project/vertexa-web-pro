// Histórico do atendimento: versões do prontuário + envios de combinados, do mais antigo ao mais novo, na língua de quem lê.
import type { AgreementSend, VersionRow } from "@/lib/api/clinical";
import { fieldKey, type TemplateSection } from "../../../supabase/functions/_shared/clinical/template";

const ACTION_LABEL: Record<VersionRow["action"], string> = {
  ai: "IA preencheu",
  manual: "edição manual",
  unlock: "devolvido para a IA",
  finalize: "finalizado",
  addendum: "adendo",
  consent: "aceite registrado",
  status: "situação alterada",
  carry: "trazido da consulta anterior",
};

export function historyEntries(
  versions: VersionRow[],
  sends: Pick<AgreementSend, "id" | "sent_at" | "text">[],
  professional: string | null,
  addenda: { id: string; text: string }[],
  sections: TemplateSection[],
) {
  const addendumText = new Map(addenda.map((a) => [a.id, a.text]));
  const fieldName = new Map(sections.flatMap((s) => s.fields.map((f) => [fieldKey(s.id, f.id), s.title === f.label ? s.title : `${s.title}, ${f.label}`] as const)));
  const rows = [
    ...versions.map((v) => ({
      id: String(v.id),
      at: v.created_at,
      actor: v.actor_name,
      label: `${ACTION_LABEL[v.action] ?? "alteração"}${v.field_key ? ` · ${fieldName.get(v.field_key) ?? "campo que saiu do modelo"}` : ""}`,
      detail: v.field_key
        ? `Antes: ${v.before_value?.value || "—"} → Depois: ${v.after_value?.value || "—"}`
        : v.action === "addendum"
          ? addendumText.get(String((v.after_value as { addendum_id?: string } | null)?.addendum_id ?? "")) ?? null
          : null,
    })),
    ...sends.map((s) => ({ id: `send-${s.id}`, at: s.sent_at, actor: professional, label: "combinados enviados ao paciente", detail: s.text })),
  ];
  return rows.sort((a, b) => a.at.localeCompare(b.at));
}
