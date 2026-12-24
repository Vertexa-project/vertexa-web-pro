// Régua no detalhe do paciente (Quadro #3428, C20): consentimento, próxima mensagem editável, "Enviar agora", respostas e exames a analisar.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { LoadingState } from "@/components/feedback/LoadingState";
import { CheckField, Field } from "@/components/fin/FinUi";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { examAnalyzed, registerConsent, rulesDetail, saveDraft, sendNow } from "@/lib/api/followup";
import { ANSWER_LABEL, dayBr, followupErrorText } from "@/lib/domain/followup";

export function RulesSection({ patientId, clinical }: { patientId: string; clinical: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["followup", "rules", patientId], queryFn: () => rulesDetail(patientId) });
  const [edit, setEdit] = useState<{ subject: string; body: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const done = (text: string) => { setNotice(text); setEdit(null); void qc.invalidateQueries({ queryKey: ["followup"] }); };
  const clear = () => setNotice(null);
  const send = useMutation({ mutationFn: () => sendNow(patientId, edit?.subject ?? null, edit?.body ?? null), onMutate: clear, onSuccess: (r) => done(`Mensagem enviada por ${r.channel === "app" ? "aviso no app" : "e-mail"}.`) });
  const save = useMutation({ mutationFn: (step: string) => saveDraft(patientId, step, edit?.subject ?? "", edit?.body ?? ""), onMutate: clear, onSuccess: () => done("Texto salvo para a próxima mensagem.") });
  const consent = useMutation({ mutationFn: (v: boolean) => registerConsent(patientId, v), onMutate: clear, onSuccess: () => done("Consentimento atualizado.") });
  const analyzed = useMutation({ mutationFn: examAnalyzed, onSuccess: () => done("Exame marcado como analisado.") });
  // texto mudou: o aviso da tentativa anterior não vale mais
  const change = (v: { subject: string; body: string }) => { setNotice(null); send.reset(); save.reset(); setEdit(v); };

  if (q.isLoading) return <LoadingState />;
  const d = q.data;
  if (!d) return <p role="alert" className="text-sm text-destructive">{followupErrorText(q.error)}</p>;
  const text = edit ?? { subject: d.next.subject, body: d.next.body };
  const error = [send, save, consent, analyzed].find((m) => m.isError)?.error;
  const channelNote = d.channel === "sem_canal" ? "Sem canal: o paciente não usa o app e o e-mail não está disponível."
    : `Vai por ${d.channel === "app" ? "aviso no app" : "e-mail"}.`;

  // envios feitos à mão em outras telas (combinados, lembretes) também contam, por isso pode passar de 2
  const weekText = `${d.week_count === 1 ? "1 mensagem" : `${d.week_count} mensagens`} nos últimos 7 dias${d.week_count >= 2 ? ". O limite é 2: a próxima só depois." : ", de no máximo 2."}`;
  const empty = !text.subject.trim() || !text.body.trim();

  return (
    <>
      <section aria-label="Próxima mensagem" className="min-w-0 space-y-3 rounded-lg border p-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-foreground">Próxima mensagem</h3>
          <p className="text-xs text-muted-foreground">
            {d.next.step ? `${d.next.label}, prevista para ${dayBr(d.next.due_on)}${d.next.edited ? " (texto editado)" : ""}.` : d.rules_on ? "Nenhum passo previsto. Este é o texto padrão." : "Régua desligada: nada sai sozinho. Você ainda pode enviar agora."}
            {" "}{channelNote} {weekText}
          </p>
        </div>
        <Field label="Assunto" htmlFor="fu-subject"><Input id="fu-subject" className="h-11" maxLength={120} readOnly={!clinical} value={text.subject} onChange={(e) => change({ ...text, subject: e.target.value })} /></Field>
        <Field label="Mensagem" htmlFor="fu-body" hint={clinical ? "Sem dado de saúde no texto. O sistema barra os termos mais comuns; confira antes de enviar." : "A recepção envia o modelo da clínica, sem alterar o texto."}>
          <Textarea id="fu-body" rows={4} maxLength={500} readOnly={!clinical} value={text.body} onChange={(e) => change({ ...text, body: e.target.value })} />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button className="h-11" disabled={empty || send.isPending || d.channel === "sem_canal" || d.consent === false} onClick={() => send.mutate()}>Enviar agora</Button>
          {clinical && d.next.step ? <Button variant="outline" className="h-11" disabled={!edit || empty || save.isPending} onClick={() => save.mutate(d.next.step as string)}>Salvar texto</Button> : null}
        </div>
        {empty ? <p role="alert" className="text-sm text-destructive">Escreva o assunto e a mensagem.</p> : null}
        {notice ? <p role="status" className="text-sm text-success">{notice}</p> : null}
        {error ? <p role="alert" className="text-sm text-destructive">{followupErrorText(error)}</p> : null}
        <CheckField id="fu-consent" label="Paciente aceitou receber mensagens automáticas" checked={d.consent === true} disabled={d.opted_out_by_patient || consent.isPending}
          onChange={(v) => consent.mutate(v)}
          hint={d.opted_out_by_patient ? "O paciente pediu para parar. Só ele pode voltar a aceitar." : d.consent === true ? "Registrado." : "Sem o registro, a régua não envia."} />
      </section>
      {d.replies.length ? (
        <section aria-label="Respostas do paciente" className="space-y-1">
          <h3 className="text-sm font-semibold text-foreground">Respostas</h3>
          <ul className="text-sm">{d.replies.map((r) => <li key={r.at}>{dayBr(r.at)}: {ANSWER_LABEL[r.answer] ?? r.answer}</li>)}</ul>
        </section>
      ) : null}
      {d.exams_to_analyze.length ? (
        <section aria-label="Exames para analisar" className="space-y-2">
          <h3 className="text-sm font-semibold text-foreground">Exames para analisar</h3>
          <ul className="space-y-2">
            {d.exams_to_analyze.map((x) => (
              <li key={x.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-sm">
                <span className="min-w-0 break-words">{x.name}, recebido em {dayBr(x.received_at)}</span>
                <Button variant="outline" className="h-11" disabled={analyzed.isPending} onClick={() => analyzed.mutate(x.id)}>Marcar como analisado</Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
