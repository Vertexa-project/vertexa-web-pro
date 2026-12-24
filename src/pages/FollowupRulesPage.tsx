// Régua automática (Quadro #3428, C20): ligar ou desligar e editar os passos. Só administrador e gestor; nasce desligada.
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";

import { ErrorState } from "@/components/feedback/ErrorState";
import { LoadingState } from "@/components/feedback/LoadingState";
import { CheckField, Field } from "@/components/fin/FinUi";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentProfessional } from "@/hooks/useCurrentProfessional";
import { rulesConfig, saveRulesConfig, type RuleStep } from "@/lib/api/followup";
import { dayBr, followupErrorText } from "@/lib/domain/followup";

const DAYS_LABEL: Record<string, string> = {
  d1: "Dias depois da consulta", d15: "Dias depois da consulta", r180: "Dias sem consulta", d7: "Dias depois do pedido", d30: "Dias depois do pedido",
  d45: "Dias depois do pedido", r_7: "Dias antes do retorno", r0: "Dias depois do retorno", r15: "Dias depois do retorno", r30: "Dias depois do retorno",
  t_treino: "Dias sem registro", t_dose: "Dias depois da marcação",
};

export function FollowupRulesPage() {
  const { data: me } = useCurrentProfessional();
  const clinicId = me?.clinicId ?? null;
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["followup", "config", clinicId], queryFn: () => rulesConfig(clinicId as string), enabled: Boolean(clinicId) });
  const [steps, setSteps] = useState<RuleStep[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { if (q.data) setSteps(q.data.steps); }, [q.data]);
  const save = useMutation({
    mutationFn: (v: { enabled: boolean; steps: RuleStep[] | null }) => saveRulesConfig(clinicId as string, v.enabled, v.steps),
    onMutate: () => setNotice(null),
    onSuccess: (_r, v) => { setConfirming(false); setNotice(v.steps ? "Passos salvos." : v.enabled ? "Régua ligada. Ela vale a partir de hoje." : "Régua desligada."); void qc.invalidateQueries({ queryKey: ["followup"] }); },
  });
  // campo vazio não pode virar 0 dia nem voltar ao texto padrão sem aviso
  function stepsProblem(): string | null {
    for (const s of steps) {
      const min = s.key === "r0" ? 0 : 1;
      if (s.days === null || !Number.isInteger(s.days) || s.days < min || s.days > 365) return `${s.label}: preencha os dias, de ${min} a 365.`;
      if (s.audience === "patient" && (!s.subject.trim() || !s.body.trim())) return `${s.label}: escreva o assunto e a mensagem.`;
    }
    return null;
  }
  const patch = (key: string, p: Partial<RuleStep>) => { setNotice(null); setProblem(null); setSteps((cur) => cur.map((s) => (s.key === key ? { ...s, ...p } : s))); };
  const d = q.data;
  const denied = q.isError && /FORBIDDEN/.test(String((q.error as { message?: string } | null)?.message ?? ""));

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader title="Régua automática" description="Mensagens que saem sozinhas depois da consulta, no retorno e nos exames."
        actions={<Button asChild variant="outline" className="h-11"><Link to="/acompanhamento">Voltar ao acompanhamento</Link></Button>} />
      {q.isError ? (denied ? <ErrorState title="Só para administrador e gestor" description="A régua automática é ajustada pelo administrador ou pelo gestor da clínica." />
        : <ErrorState description={followupErrorText(q.error)} onRetry={() => void q.refetch()} />) : !d ? <LoadingState /> : (
        <>
          <section aria-label="Ligar a régua" className="min-w-0 space-y-3 rounded-lg border bg-card p-4">
            <h2 className="text-base font-semibold text-foreground">{d.enabled ? `Ligada desde ${dayBr(d.activated_at)}` : "Desligada"}</h2>
            <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              <li>Só envia a quem tem o consentimento registrado: {d.consented} de {d.patients} pacientes.</li>
              <li>Vale a partir do dia em que é ligada. Nada antigo é disparado.</li>
              <li>No máximo 2 mensagens por paciente em 7 dias, das 8h às 20h. Lembrete de consulta marcada não conta.</li>
              <li>Para quando o paciente agenda, entrega o exame ou responde. Não responde dúvida de saúde.</li>
            </ul>
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div><dt className="font-medium">App</dt><dd className="text-muted-foreground">Para quem tem conta.</dd></div>
              <div><dt className="font-medium">E-mail</dt><dd className="text-muted-foreground">{d.email_enabled ? "Ligado na clínica, para quem aceita." : "Desligado na clínica."}</dd></div>
              <div><dt className="font-medium">WhatsApp</dt><dd className="text-muted-foreground">Desligado: {d.whatsapp_connected ? "falta modelo de mensagem aprovado pela Meta." : "falta número conectado e modelo aprovado pela Meta."}</dd></div>
              <div><dt className="font-medium">SMS</dt><dd className="text-muted-foreground">Não disponível: falta contratar um serviço de envio de SMS.</dd></div>
            </dl>
            {d.can_switch ? (
              d.enabled ? <Button variant="outline" className="h-11" disabled={save.isPending} onClick={() => save.mutate({ enabled: false, steps: null })}>Desligar a régua</Button>
                : <Button className="h-11 whitespace-normal" disabled={save.isPending} onClick={() => (confirming ? save.mutate({ enabled: true, steps: null }) : setConfirming(true))}>{confirming ? "Confirmar: ligar o envio automático" : "Ligar a régua"}</Button>
            ) : <p className="text-sm text-muted-foreground">Só o administrador liga ou desliga.</p>}
          </section>
          <p className="text-sm text-muted-foreground">O texto aceita {"{nome}"}, {"{data}"}, {"{clinica}"} e {"{link}"}, sem dado de saúde.</p>
          <div className="grid min-w-0 gap-4 lg:grid-cols-2">
            {steps.map((s) => (
              <section key={s.key} aria-label={s.label} className="min-w-0 space-y-3 rounded-lg border bg-card p-4">
                <h3 className="text-sm font-semibold text-foreground">{s.label}</h3>
                <CheckField id={`${s.key}-on`} label={s.audience === "staff" ? "Avisar a equipe" : "Enviar este passo"} checked={s.enabled} onChange={(v) => patch(s.key, { enabled: v })} />
                <Field label={DAYS_LABEL[s.key] ?? "Dias"} htmlFor={`${s.key}-days`}>
                  <Input id={`${s.key}-days`} type="number" inputMode="numeric" min={0} max={365} className="h-11 w-28" value={s.days ?? ""} aria-invalid={Boolean(problem?.startsWith(s.label))} onChange={(e) => patch(s.key, { days: e.target.value === "" ? null : Number(e.target.value) })} />
                </Field>
                {s.audience === "patient" ? (
                  <>
                    <Field label="Assunto" htmlFor={`${s.key}-subject`}><Input id={`${s.key}-subject`} className="h-11" maxLength={120} value={s.subject} onChange={(e) => patch(s.key, { subject: e.target.value })} /></Field>
                    <Field label="Mensagem" htmlFor={`${s.key}-body`}><Textarea id={`${s.key}-body`} rows={3} maxLength={500} value={s.body} onChange={(e) => patch(s.key, { body: e.target.value })} /></Field>
                  </>
                ) : <p className="text-sm text-muted-foreground">Sem mensagem ao paciente: vira aviso no Acompanhamento.</p>}
              </section>
            ))}
          </div>
          {notice ? <p role="status" className="text-sm text-success">{notice}</p> : null}
          {problem ? <p role="alert" className="text-sm text-destructive">{problem}</p> : null}
          {save.isError && !problem ? <p role="alert" className="text-sm text-destructive">{followupErrorText(save.error)}</p> : null}
          <Button className="h-11" disabled={save.isPending} onClick={() => { const e = stepsProblem(); setNotice(null); setProblem(e); if (!e) save.mutate({ enabled: d.enabled, steps }); }}>Salvar passos</Button>
        </>
      )}
    </div>
  );
}
