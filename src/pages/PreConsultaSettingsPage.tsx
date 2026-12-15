// Configurações › Pré-consulta (A1): liga/desliga o envio automático ao marcar consulta e edita as perguntas da clínica.
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Loader2, Plus, ShieldAlert, Trash2 } from "lucide-react";

import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentProfessional } from "@/hooks/useCurrentProfessional";
import { useIsClinicAdmin } from "@/hooks/useIsClinicAdmin";
import { usePreConsultaSettings, useSavePreConsultaSettings } from "@/hooks/usePreConsulta";
import {
  DEFAULT_QUESTIONS, MAX_LABEL, MAX_QUESTIONS, MAX_SECTION, newQuestionId, questionArea, QUESTION_AREA_LABEL, validateQuestions,
  type PreConsultaQuestion, type QuestionArea,
} from "@/lib/domain/preConsulta";
import { CARDIO_NUTRI_QUESTIONS } from "@/lib/domain/preConsultaCardioNutri";

const AREA_OPTIONS = Object.keys(QUESTION_AREA_LABEL) as QuestionArea[];

/** Salva só o que importa: seção vazia some; área "geral" é o padrão e não precisa constar. */
function normalize(qs: PreConsultaQuestion[]): PreConsultaQuestion[] {
  return qs.map((q) => {
    const section = (q.section ?? "").trim();
    const area = questionArea(q);
    return { id: q.id, label: q.label.trim(), type: q.type, ...(section ? { section } : {}), ...(area !== "geral" ? { area } : {}) };
  });
}

/** Trechos seguidos com o mesmo título de seção (a ordem da lista é a ordem que o paciente vê). */
function runs(qs: PreConsultaQuestion[]): Array<{ section: string; start: number; end: number }> {
  const out: Array<{ section: string; start: number; end: number }> = [];
  qs.forEach((q, i) => {
    const section = (q.section ?? "").trim();
    const last = out[out.length - 1];
    if (last && last.section === section) last.end = i; else out.push({ section, start: i, end: i });
  });
  return out;
}

export function PreConsultaSettingsPage() {
  const { data: me } = useCurrentProfessional();
  const clinicId = me?.clinicId ?? null;
  const { isClinicAdmin, isLoading: adminLoading } = useIsClinicAdmin(clinicId);
  const settings = usePreConsultaSettings(isClinicAdmin ? clinicId : null);
  const save = useSavePreConsultaSettings(clinicId);
  const [autoSend, setAutoSend] = useState(false);
  const [questions, setQuestions] = useState<PreConsultaQuestion[]>(DEFAULT_QUESTIONS);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (!settings.data) return;
    setAutoSend(settings.data.auto_send);
    setQuestions(settings.data.questions ?? DEFAULT_QUESTIONS);
  }, [settings.data]);

  if (adminLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Pré-consulta" />
        <Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" aria-hidden />Verificando suas permissões…</CardContent></Card>
      </div>
    );
  }
  if (!isClinicAdmin) {
    return (
      <div className="space-y-6">
        <PageHeader title="Pré-consulta" />
        <Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground"><ShieldAlert className="h-5 w-5 shrink-0" aria-hidden />Apenas o administrador da clínica configura a pré-consulta.</CardContent></Card>
      </div>
    );
  }

  const patch = (i: number, p: Partial<PreConsultaQuestion>) => setQuestions((qs) => qs.map((q, k) => (k === i ? { ...q, ...p } : q)));
  const edit = (i: number, label: string) => patch(i, { label });
  const move = (i: number, d: -1 | 1) => setQuestions((qs) => {
    const j = i + d;
    if (j < 0 || j >= qs.length) return qs;
    const next = [...qs];
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });
  const remove = (i: number) => setQuestions((qs) => qs.filter((_, k) => k !== i));
  // A pergunta nova entra no fim, na mesma seção e área da última (dá para trocar nos campos dela).
  const add = () => setQuestions((qs) => {
    const last = qs[qs.length - 1];
    return [...qs, { id: newQuestionId(qs.map((q) => q.id)), label: "", type: "long", ...(last?.section ? { section: last.section } : {}), ...(last && questionArea(last) !== "geral" ? { area: questionArea(last) } : {}) }];
  });
  const loadCardioNutri = () => {
    setQuestions(CARDIO_NUTRI_QUESTIONS.map((q) => ({ ...q })));
    setMessage({ kind: "ok", text: `Questionário de Cardiologia e Nutrição carregado (${CARDIO_NUTRI_QUESTIONS.length} perguntas). Clique em Salvar para valer nos próximos envios.` });
  };

  const onSave = () => {
    setMessage(null);
    const cleaned = normalize(questions);
    const problem = validateQuestions(cleaned);
    if (problem) { setMessage({ kind: "error", text: problem }); return; }
    const isDefault = JSON.stringify(cleaned) === JSON.stringify(DEFAULT_QUESTIONS);
    save.mutateAsync({ autoSend, questions: isDefault ? null : cleaned })
      .then(() => setMessage({ kind: "ok", text: "Configuração salva." }))
      .catch(() => setMessage({ kind: "error", text: "Não foi possível salvar. Tente novamente." }));
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Pré-consulta" description="Ficha curta e pedido de exames que o paciente recebe no app antes da consulta." />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Envio automático</CardTitle>
          <CardDescription>Desligado por padrão. Mesmo desligado, a equipe pode enviar pela ficha do paciente (botão “Enviar pré-consulta”).</CardDescription>
        </CardHeader>
        <CardContent>
          <label className="flex items-start gap-3 text-sm text-foreground">
            <input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={autoSend} onChange={(e) => setAutoSend(e.target.checked)} disabled={settings.isLoading} />
            <span>Enviar a pré-consulta automaticamente quando uma consulta for marcada na Agenda</span>
          </label>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Perguntas</CardTitle>
          <CardDescription>
            Padrão baseado no roteiro de anamnese da clínica. Com perguntas por especialidade (Cardiologia ou Nutrição), o paciente escolhe a dele no app e responde só as perguntas dela. Mudanças valem para os próximos envios (pedidos já enviados mantêm as perguntas que o paciente recebeu).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {settings.isLoading ? <p className="text-sm text-muted-foreground">Carregando…</p> : null}
          {settings.isError ? <p className="text-sm text-destructive">Não foi possível carregar a configuração.</p> : null}
          <div className="space-y-3">
            {runs(questions).map((run) => {
              const items = questions.slice(run.start, run.end + 1);
              return (
                <details key={`run-${run.start}`} open={questions.length <= 20 || run.start === 0} className="rounded-lg border bg-muted/20">
                  <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-3 text-sm font-semibold text-foreground">
                    <span className="min-w-0 break-words">{run.section || "Sem seção"}</span>
                    <span className="shrink-0 text-xs font-normal text-muted-foreground">{items.length} {items.length === 1 ? "pergunta" : "perguntas"}</span>
                  </summary>
                  <ol className="space-y-3 p-3 pt-0">
                    {items.map((q, k) => {
                      const i = run.start + k;
                      return (
                        <li key={q.id} className="rounded-lg border bg-background p-3">
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-medium text-muted-foreground">Pergunta {i + 1}</span>
                            <div className="flex flex-wrap gap-1">
                              <Button size="sm" variant="ghost" aria-label={`Subir pergunta ${i + 1}`} onClick={() => move(i, -1)} disabled={i === 0}><ArrowUp className="h-4 w-4" aria-hidden /></Button>
                              <Button size="sm" variant="ghost" aria-label={`Descer pergunta ${i + 1}`} onClick={() => move(i, 1)} disabled={i === questions.length - 1}><ArrowDown className="h-4 w-4" aria-hidden /></Button>
                              <Button size="sm" variant="ghost" aria-label={`Remover pergunta ${i + 1}`} onClick={() => remove(i)} disabled={questions.length <= 1}><Trash2 className="h-4 w-4" aria-hidden /></Button>
                            </div>
                          </div>
                          <Textarea value={q.label} maxLength={MAX_LABEL} rows={2} aria-label={`Texto da pergunta ${i + 1}`} onChange={(e) => edit(i, e.target.value)} />
                          <div className="mt-2 grid gap-2 sm:grid-cols-2">
                            <label className="block text-xs text-muted-foreground">
                              Seção (título)
                              <input
                                className="mt-1 flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                                value={q.section ?? ""} maxLength={MAX_SECTION} list="pre-consulta-sections" aria-label={`Seção da pergunta ${i + 1}`}
                                onChange={(e) => patch(i, { section: e.target.value })}
                              />
                            </label>
                            <label className="block text-xs text-muted-foreground">
                              Quem responde
                              <select
                                className="mt-1 flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                                value={questionArea(q)} aria-label={`Área da pergunta ${i + 1}`}
                                onChange={(e) => patch(i, { area: e.target.value as QuestionArea })}
                              >
                                {AREA_OPTIONS.map((a) => <option key={a} value={a}>{QUESTION_AREA_LABEL[a]}</option>)}
                              </select>
                            </label>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                </details>
              );
            })}
          </div>
          <datalist id="pre-consulta-sections">
            {Array.from(new Set(questions.map((q) => (q.section ?? "").trim()).filter(Boolean))).map((sec) => <option key={sec} value={sec} />)}
          </datalist>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={add} disabled={questions.length >= MAX_QUESTIONS}><Plus className="h-4 w-4" aria-hidden />Adicionar pergunta</Button>
            <Button variant="outline" size="sm" onClick={loadCardioNutri}>Usar o questionário de Cardiologia e Nutrição</Button>
            <Button variant="outline" size="sm" onClick={() => setQuestions(DEFAULT_QUESTIONS)}>Restaurar perguntas padrão</Button>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={onSave} disabled={save.isPending || settings.isLoading}>{save.isPending ? "Salvando…" : "Salvar"}</Button>
        {message ? <p role={message.kind === "error" ? "alert" : "status"} className={message.kind === "error" ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>{message.text}</p> : null}
      </div>
    </div>
  );
}
