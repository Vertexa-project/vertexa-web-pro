// Agenda de aplicações: criar (por data ou intervalo) e mudar o intervalo. Mudar mostra a PRÉVIA e só vale depois de confirmar; o passado nunca muda.
import { useState } from "react";

import { DialogShell, Field, selectClass } from "./medUi";
import { Input } from "@/components/ui/input";
import { useMedMutations, useSchedulePreview } from "@/hooks/useMedication";
import { dateBR, INTERVAL_LABEL, intervalText, PLACE_LABEL, treatmentError, validateSchedule, type MedInterval, type MedItem, type MedPlace, type ScheduleForm } from "@/lib/domain/treatment";
import { todayIsoBR } from "@/lib/domain/stockMoves";

const unitWord = (k: MedInterval) => (k === "weekly" ? "semanas" : k === "monthly" ? "meses" : "dias");

export function ScheduleDialog({ item, patientId, onClose }: { item: MedItem; patientId: string; onClose: () => void }) {
  const today = todayIsoBR();
  const cur = item.schedule;
  const { saveSchedule, changeSchedule } = useMedMutations(patientId);
  const [f, setF] = useState<ScheduleForm>({ kind: cur?.interval_kind ?? "weekly", n: String(cur?.interval_n ?? 1), firstOn: cur && cur.anchor_on >= today ? cur.anchor_on : "", place: cur?.place ?? "clinic",
    patientNotice: String(cur?.patient_notice_days ?? 0), proNotice: String(cur?.pro_notice_days ?? 7) });
  const [error, setError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const set = (p: Partial<ScheduleForm>) => { setF((x) => ({ ...x, ...p })); setPreviewing(false); };
  const n = f.kind === "once" ? 1 : Number(f.n) || 1;
  const valid = validateSchedule(f, today) === null;
  const preview = useSchedulePreview(cur && previewing && valid ? { itemId: item.id, kind: f.kind, n, nextOn: f.firstOn } : null, patientId);
  const busy = saveSchedule.isPending || changeSchedule.isPending;

  const submit = () => {
    const bad = validateSchedule(f, today);
    if (bad) { setError(bad); return; }
    setError(null);
    const input = { itemId: item.id, kind: f.kind, n, firstOn: f.firstOn, place: f.place as MedPlace, patientNotice: Number(f.patientNotice), proNotice: Number(f.proNotice) };
    if (!cur) { saveSchedule.mutateAsync(input).then(onClose).catch((e) => setError(treatmentError(e))); return; }
    if (!previewing) { setPreviewing(true); return; }   // 1º clique mostra a prévia; 2º confirma
    changeSchedule.mutateAsync(input).then(onClose).catch((e) => setError(treatmentError(e)));
  };

  return (
    <DialogShell open onClose={onClose} busy={busy} title={cur ? `Mudar o intervalo · ${item.name}` : `Agenda de aplicações · ${item.name}`}
      description={cur ? `Hoje: ${intervalText(cur)}. As aplicações já feitas ou vencidas ficam como estão; só as futuras são recalculadas, depois que você confirmar.` : "Escolha uma data ou um intervalo. Aplicação prevista não baixa estoque."}
      error={error} onSave={submit} saveLabel={!cur ? "Criar agenda" : previewing ? "Confirmar mudança" : "Ver o que muda"} saveDisabled={previewing && (preview.isLoading || preview.isError)}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field id="sc-kind" label="Repetição">
          <select id="sc-kind" className={selectClass} value={f.kind} onChange={(e) => set({ kind: e.target.value as MedInterval })}>
            {(Object.keys(INTERVAL_LABEL) as MedInterval[]).map((k) => <option key={k} value={k}>{INTERVAL_LABEL[k]}</option>)}
          </select>
        </Field>
        {f.kind !== "once" ? (
          <Field id="sc-n" label={`De quantos em quantos ${unitWord(f.kind)}`}>
            <Input id="sc-n" inputMode="numeric" value={f.n} onChange={(e) => set({ n: e.target.value })} />
          </Field>
        ) : null}
        <Field id="sc-first" label={cur ? "Próxima aplicação" : "Primeira aplicação"}>
          <Input id="sc-first" type="date" className="w-full" min={today} value={f.firstOn} onChange={(e) => set({ firstOn: e.target.value })} />
        </Field>
        <Field id="sc-place" label="Onde será aplicada">
          <select id="sc-place" className={selectClass} value={f.place} onChange={(e) => set({ place: e.target.value as MedPlace })}>
            <option value="clinic">{PLACE_LABEL.clinic}</option>
            <option value="home">{PLACE_LABEL.home}</option>
          </select>
        </Field>
        <Field id="sc-pn" label="Avisar o paciente (dias antes)" hint="0 = no dia da aplicação.">
          <Input id="sc-pn" inputMode="numeric" value={f.patientNotice} onChange={(e) => set({ patientNotice: e.target.value })} />
        </Field>
        <Field id="sc-pro" label="Tarefa para a equipe revisar exames (dias antes)" hint="Padrão: 7 dias.">
          <Input id="sc-pro" inputMode="numeric" value={f.proNotice} onChange={(e) => set({ proNotice: e.target.value })} />
        </Field>
      </div>
      {previewing ? (
        <div className="min-w-0 space-y-2 rounded-md border p-3 text-sm" data-testid="schedule-preview" aria-live="polite">
          {preview.isLoading ? <p>Calculando…</p> : preview.isError ? <p className="text-destructive">Não foi possível calcular a prévia.</p> : preview.data ? (
            <>
              <p><strong>{preview.data.kept}</strong> {preview.data.kept === 1 ? "aplicação do passado fica" : "aplicações do passado ficam"} como estão.</p>
              <p><strong>{preview.data.cancelled_dates.length}</strong> {preview.data.cancelled_dates.length === 1 ? "aplicação futura será cancelada" : "aplicações futuras serão canceladas"}{preview.data.cancelled_dates.length ? ` (de ${dateBR(preview.data.cancelled_dates[0])} a ${dateBR(preview.data.cancelled_dates[preview.data.cancelled_dates.length - 1])})` : ""}.</p>
              <p className="break-words">Novas datas: {preview.data.new_dates.slice(0, 6).map(dateBR).join(", ")}{preview.data.new_dates.length > 6 ? "…" : ""}</p>
            </>
          ) : null}
        </div>
      ) : null}
    </DialogShell>
  );
}
