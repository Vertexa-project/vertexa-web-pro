// Revisão do plano de consulta e retorno (#3428 C15): módulos, conteúdo com a fonte e prévia com pendências e versões.
import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, Loader2, Send } from "lucide-react";

import { BlockCard } from "@/components/carePlan/BlockCard";
import { DiagnosisChoices, ExamChecks } from "@/components/carePlan/BlockExtras";
import { MilestonesEditor } from "@/components/carePlan/MilestonesEditor";
import { ModuleList } from "@/components/carePlan/ModuleList";
import { PlanPreview } from "@/components/carePlan/PlanPreview";
import { VersionList } from "@/components/carePlan/VersionList";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePlanEditor, usePlanPdfPreload, type PlanEditor } from "@/hooks/usePlanEditor";
import { useReturnReportState } from "@/hooks/useReturnReport";
import { usePatient } from "@/hooks/usePatients";
import { PatientUnavailable } from "@/pages/PatientUnavailable";
import { editModule, keepEdited, toggleModule, type Block } from "@/lib/domain/carePlan/model";

// no celular só a aba escolhida; de 1280 para cima as três colunas lado a lado
const PANE = "mt-0 min-w-0 space-y-3 data-[state=inactive]:hidden xl:data-[state=inactive]:block";
// as colunas de apoio acompanham a rolagem do conteúdo
const SIDE = `${PANE} xl:sticky xl:top-20 xl:max-h-[calc(100vh-6rem)] xl:overflow-y-auto`;

export function CarePlanPage() {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const patientQ = usePatient(id);
  useReturnReportState(id); // lê junto com o paciente, para o plano não esperar um pelo outro
  usePlanPdfPreload();
  if (patientQ.isError) return <PatientUnavailable onBack={(to) => navigate(to)} />;
  if (!patientQ.data) return <Skeleton className="h-64 w-full" />;
  return <CarePlan key={id} patientId={id} patientName={patientQ.data.profile?.full_name ?? "Paciente"} encounterId={params.get("atendimento")} />;
}

function CarePlan({ patientId, patientName, encounterId }: { patientId: string; patientName: string; encounterId: string | null }) {
  const plan = usePlanEditor(patientId, patientName, encounterId);
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const { content, source, blocks } = plan;

  // sair para a fonte guarda o rascunho antes, para não perder o que foi escrito
  async function openSource(b: Block) {
    const tab = b.def.tab;
    if (!tab || !(await plan.saveDraft())) return;
    if (tab === "atendimento") {
      const enc = encounterId ?? source?.closingReturn?.encounterId;
      navigate(enc ? `/pacientes/${patientId}/atendimento/${enc}` : `/pacientes/${patientId}?tab=prontuario`);
    } else navigate(`/pacientes/${patientId}?tab=${tab.tab}${tab.sub ? `&sub=${tab.sub}` : ""}`);
  }

  return (
    <div className="min-w-0 space-y-4">
      <div className="space-y-1">
        <Link to={`/pacientes/${patientId}`} className="inline-flex min-h-6 items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="h-4 w-4" aria-hidden />Ficha do paciente</Link>
        <h1 className="break-words text-xl font-semibold">Plano de consulta e retorno · {patientName}</h1>
        <p className="text-sm text-muted-foreground">Montado com o que está na ficha. Nada vai ao paciente antes de você aprovar.</p>
      </div>
      {plan.loadFailed ? (
        <p role="alert" className="text-sm text-destructive">Não foi possível ler a ficha do paciente. Recarregue a página.</p>
      ) : !content || !source ? (
        <div role="status" aria-label="Montando o plano" className="space-y-2"><Skeleton className="h-24 w-full" /><Skeleton className="h-48 w-full" /></div>
      ) : (
        <Tabs defaultValue="conteudo" className="grid min-w-0 gap-4 xl:grid-cols-[14rem_minmax(0,1fr)_24rem] xl:items-start">
          <TabsList aria-label="Partes da revisão" className="grid w-full grid-cols-3 xl:hidden">
            <TabsTrigger value="modulos">Módulos</TabsTrigger>
            <TabsTrigger value="conteudo">Conteúdo</TabsTrigger>
            <TabsTrigger value="previa">Prévia e envio</TabsTrigger>
          </TabsList>
          <TabsContent value="modulos" forceMount className={SIDE}>
            <ModuleList blocks={blocks} onToggle={(key, on) => plan.setContent(toggleModule(content, key, on))} />
          </TabsContent>
          <TabsContent value="conteudo" forceMount className={PANE}>
            {blocks.filter((b) => b.on || b.hiddenHits.length > 0).map((b) => (
              <BlockCard
                key={b.def.key}
                block={b}
                onText={(text) => plan.setContent(editModule(content, b, text, plan.professionalName, new Date().toISOString()))}
                onKeep={() => plan.setContent(keepEdited(content, b))}
                onOpenSource={b.def.tab ? () => void openSource(b) : null}
              >
                {b.def.key === "diagnosticos" ? <DiagnosisChoices source={source} content={content} onChange={plan.setContent} /> : null}
                {b.def.key === "exames" ? <ExamChecks source={source} content={content} onChange={plan.setContent} by={plan.professionalName} /> : null}
              </BlockCard>
            ))}
          </TabsContent>
          <TabsContent value="previa" forceMount className={SIDE}>
            <Actions plan={plan} onApprove={() => setConfirming(true)} />
            <MilestonesEditor milestones={plan.milestones} today={plan.today} onChange={plan.setMilestones} />
            <PlanPreview patientName={patientName} professionalName={plan.professionalName} registry={plan.registry} sections={plan.sections} milestones={plan.milestones} />
            <VersionList patientId={patientId} />
          </TabsContent>
        </Tabs>
      )}
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Aprovar e enviar o plano?</AlertDialogTitle>
            <AlertDialogDescription>O paciente recebe o PDF no app, as datas viram lembretes e esta versão entra no histórico com o seu nome.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction onClick={() => void plan.approveAndSend()}>Confirmar envio</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Actions({ plan, onApprove }: { plan: PlanEditor; onApprove: () => void }) {
  const { blockers, pendencies } = plan.review;
  const busy = plan.saving || plan.approving;
  return (
    <section aria-label="Aprovação" className="space-y-2 rounded-md border p-3">
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={onApprove} disabled={busy || blockers.length > 0 || plan.unchanged || !plan.canApprove} aria-busy={plan.approving}>
          {plan.approving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
          {plan.approving ? "Enviando…" : "Aprovar e enviar"}
        </Button>
        <Button type="button" variant="outline" onClick={() => void plan.saveDraft()} disabled={busy}>{plan.saving ? "Salvando…" : "Salvar rascunho"}</Button>
      </div>
      {plan.error ? <p role="alert" className="text-sm text-destructive">{plan.error}</p> : null}
      {plan.notice ? <p role="status" className="text-sm">{plan.notice}</p> : null}
      {plan.unchanged ? <p className="text-xs text-muted-foreground">Esta versão já foi aprovada e enviada. Mude algo para criar outra.</p> : null}
      {blockers.length ? (
        <div>
          <h2 className="text-sm font-semibold">Falta resolver para aprovar</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm text-destructive">{blockers.map((b) => <li key={b} className="break-words">{b}</li>)}</ul>
        </div>
      ) : null}
      {pendencies.length ? (
        <div>
          <h2 className="text-sm font-semibold">Pendências</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">{pendencies.map((p) => <li key={p} className="break-words">{p}</li>)}</ul>
        </div>
      ) : null}
    </section>
  );
}
