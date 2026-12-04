// Aba "Medicamentos" da ficha (Quadro #2055 · E6): conciliação (relato x prescrição), agenda de aplicações, confirmação e histórico.
// Lista em cartões (não tabela) para caber em 360 e 390 px sem rolar de lado. Quem não tem a disciplina vê, mas os botões ficam desligados com o motivo.
import { useState } from "react";
import { AlertTriangle, ClipboardCheck, Pill, Plus } from "lucide-react";

import { ApplicationsSection, HistorySection } from "./ApplicationsSection";
import { ItemCard } from "./ItemCard";
import { ReconcileDialog } from "./ReconcileDialog";
import { StatementDialog } from "./StatementDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useMedMutations, useMedOverview } from "@/hooks/useMedication";
import { dateBR, KIND_LABEL, SOURCE_LABEL, treatmentError, versionText, type MedStatement } from "@/lib/domain/treatment";

export function MedicationsTab({ patientId, clinicId }: { patientId: string; clinicId?: string | null }) {
  const q = useMedOverview(patientId);
  const m = useMedMutations(patientId);
  const [newOpen, setNewOpen] = useState(false);
  const [rec, setRec] = useState<MedStatement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const d = q.data;

  if (q.isLoading) return <Skeleton className="h-40 w-full" />;
  if (q.isError || !d) {
    const denied = (q.error as { code?: string } | null)?.code === "42501";
    return (
      <Card>
        <CardContent className="p-4 text-sm text-muted-foreground">
          {denied ? "Seu perfil não tem acesso aos medicamentos deste paciente." : <>Não foi possível carregar os medicamentos. <button type="button" className="underline" onClick={() => q.refetch()}>Tentar de novo</button></>}
        </CardContent>
      </Card>
    );
  }
  const canWrite = d.can_prescribe_medication || d.can_prescribe_supplement || d.can_apply;
  const active = d.items.filter((i) => i.status !== "ended");
  const ended = d.items.filter((i) => i.status === "ended");

  return (
    <div className="space-y-6">
      {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}

      {d.tasks.length > 0 ? (
        <Card className="border-warning/50">
          <CardHeader className="space-y-0 pb-2">
            <CardTitle className="flex items-center gap-2 text-base"><ClipboardCheck className="h-4 w-4 text-muted-foreground" aria-hidden />Para revisar antes da aplicação</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {d.tasks.map((t) => (
              <div key={t.reminder_id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-sm">
                <p className="min-w-0 break-words">{t.item_name} · aplicação em {dateBR(t.scheduled_on)}{t.pending_exams > 0 ? ` · ${t.pending_exams === 1 ? "1 exame pendente" : `${t.pending_exams} exames pendentes`}` : ""}</p>
                <Button size="sm" variant="outline" disabled={!d.can_apply || m.completeReview.isPending} onClick={() => { setError(null); m.completeReview.mutateAsync(t.reminder_id).catch((e) => setError(treatmentError(e))); }}>Marcar como revisado</Button>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <CardTitle className="flex items-center gap-2 text-base"><Pill className="h-4 w-4 text-muted-foreground" aria-hidden />Para conferir{d.statements.length ? ` (${d.statements.length})` : ""}</CardTitle>
          <Button size="sm" variant="outline" onClick={() => setNewOpen(true)} disabled={!canWrite}><Plus className="h-4 w-4" aria-hidden />Novo relato ou receita</Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {d.statements.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nada esperando conferência. O que o paciente contar no app, ou o que vier da anamnese, de um documento ou de uma receita, aparece aqui para você conciliar.</p>
          ) : d.statements.map((s) => {
            const can = s.kind === "medication" ? d.can_prescribe_medication : d.can_prescribe_supplement;
            return (
              <div key={s.id} className="min-w-0 space-y-1 rounded-md border p-3" data-testid="relato">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <p className="min-w-0 break-words text-sm font-semibold">{s.name}</p>
                  <Badge tone="muted">{KIND_LABEL[s.kind]}</Badge>
                  {s.item_id && s.item_status !== "ended" ? <Badge tone="info">{s.item_status === "active" ? "Já está na lista" : "Suspenso na lista"}</Badge> : null}
                </div>
                <p className="break-words text-sm text-muted-foreground">{versionText(s)}</p>
                <p className="text-xs text-muted-foreground">{SOURCE_LABEL[s.source]}{s.reported_by && s.source !== "patient" ? ` (${s.reported_by})` : ""} · {dateBR(s.created_at)}{s.note ? ` · ${s.note}` : ""}</p>
                <Button size="sm" onClick={() => setRec(s)} disabled={!canWrite}>Conciliar</Button>
                {!can && canWrite ? <p className="text-xs text-muted-foreground">{s.kind === "medication" ? "Só médico prescreve medicamento." : "Só nutricionista prescreve suplemento."} Você pode manter ou descartar.</p> : null}
              </div>
            );
          })}
        </CardContent>
      </Card>

      <section aria-label="Medicamentos do paciente" className="space-y-3">
        <h3 className="text-base font-semibold">Medicamentos e suplementos</h3>
        {active.length === 0 ? <Card><CardContent className="p-4 text-sm text-muted-foreground">Nenhum medicamento na lista. Registre um relato ou receita e concilie para começar.</CardContent></Card> : null}
        {active.map((i) => <ItemCard key={i.id} item={i} patientId={patientId} d={d} />)}
        {ended.length > 0 ? <details className="text-sm"><summary className="min-h-10 cursor-pointer py-2 text-muted-foreground">Encerrados ({ended.length})</summary><div className="space-y-3">{ended.map((i) => <ItemCard key={i.id} item={i} patientId={patientId} d={d} />)}</div></details> : null}
      </section>

      <ApplicationsSection d={d} patientId={patientId} />
      <HistorySection d={d} />

      {clinicId && d.patient_reminder_enabled && d.can_apply ? (
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
          <Button size="sm" variant="outline" disabled={m.dispatch.isPending} onClick={() => { setError(null); setSent(null); m.dispatch.mutateAsync(clinicId).then((r) => setSent(`${r.sent} ${r.sent === 1 ? "aviso enviado" : "avisos enviados"}, ${r.failed} com falha.`)).catch((e) => setError(treatmentError(e))); }}>Enviar agora os avisos vencidos</Button>
          <span className="min-w-0 text-xs text-muted-foreground" role="status">{sent ?? "Os avisos também saem sozinhos todo dia de manhã."}</span>
        </div>
      ) : null}
      {!d.patient_reminder_enabled ? (
        <p className="flex items-start gap-2 text-xs text-muted-foreground"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />O aviso ao paciente e o “Informar que apliquei” do app estão desligados nesta clínica (Configurações).</p>
      ) : null}

      {newOpen ? <StatementDialog open onClose={() => setNewOpen(false)} patientId={patientId} canMedication={d.can_prescribe_medication} canSupplement={d.can_prescribe_supplement} /> : null}
      {rec ? <ReconcileDialog statement={rec} item={d.items.find((i) => i.id === rec.item_id) ?? null} patientId={patientId} canPrescribe={rec.kind === "medication" ? d.can_prescribe_medication : d.can_prescribe_supplement} onClose={() => setRec(null)} /> : null}
    </div>
  );
}
