import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ClipboardCopy, FilePlus2, Loader2 } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { ErrorState } from "@/components/feedback/ErrorState";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { usePatient } from "@/hooks/usePatients";
import { copyPrepToRecord, getConsultPrep } from "@/lib/api/consultPrep";
import { clinicalErrorMessage } from "@/lib/api/clinical";
import { buildPrep, prepText } from "@/lib/domain/consultPrep";

/** Preparo da consulta: só da equipe clínica (o banco confere). Fica na tela; não vira PDF nem vai ao paciente. */
export function ConsultPrepPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const patient = usePatient(id);
  const q = useQuery({ queryKey: ["consultPrep", id], queryFn: () => getConsultPrep(id), retry: false });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const running = useRef(false);

  if (q.isError) {
    const denied = (q.error as { code?: string }).code === "42501";
    return (
      <ErrorState
        title={denied ? "Seu perfil não acessa o preparo da consulta" : "Não foi possível montar o preparo"}
        description={denied ? "O preparo fica com quem acompanha o paciente e com o administrador da clínica." : "Tente de novo em instantes."}
        onRetry={() => (denied ? navigate("/") : void q.refetch())}
        actionLabel={denied ? "Voltar para Hoje" : "Tentar de novo"}
      />
    );
  }
  const prep = q.data ? buildPrep(q.data) : null;

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  async function toRecord() {
    if (!prep || running.current) return;
    running.current = true;
    setBusy(true);
    setMessage(null);
    const text = prepText(prep);
    const clipboard = copyText(text);
    try {
      const r = await copyPrepToRecord(id, prep.header, text);
      await qc.invalidateQueries({ queryKey: ["clinical"] });
      navigate(`/pacientes/${id}/atendimento/${r.encounter_id}`);
    } catch (e) {
      const raw = (e as { message?: string }).message ?? "";
      const why = raw.includes("VALUE_TOO_LONG") ? "O campo do prontuário não tem espaço para o preparo." : clinicalErrorMessage(e);
      setMessage({ text: `${why}${(await clipboard) ? " O texto está copiado: é só colar." : ""}`, error: true });
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" asChild>
          <Link to={`/pacientes/${id}`}>
            <ArrowLeft className="h-4 w-4" aria-hidden /> Voltar à ficha
          </Link>
        </Button>
        <h1 className="min-w-0 break-words text-xl font-semibold">Preparo da consulta · {patient.data?.profile?.full_name ?? "Paciente"}</h1>
      </div>
      <p className="text-sm text-muted-foreground">Uso interno da equipe clínica, só com o que está gravado. O paciente não vê.</p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void toRecord()} disabled={!prep || busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <FilePlus2 className="h-4 w-4" aria-hidden />} Copiar para o prontuário novo
        </Button>
        <Button
          variant="outline"
          disabled={!prep}
          onClick={() => void (async () => prep && setMessage((await copyText(prepText(prep))) ? { text: "Texto copiado.", error: false } : { text: "O navegador não deixou copiar.", error: true }))()}
        >
          <ClipboardCopy className="h-4 w-4" aria-hidden /> Copiar texto
        </Button>
      </div>
      {message ? <p role={message.error ? "alert" : "status"} className={`text-sm ${message.error ? "text-destructive" : "text-muted-foreground"}`}>{message.text}</p> : null}
      {!prep ? (
        <Skeleton className="h-96 w-full" />
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          {prep.sections.map((s) => (
            <Card key={s.id} data-testid={`prep-${s.id}`} className="min-w-0">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">{s.title}</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-1.5 text-sm text-foreground">
                  {s.lines.map((l, i) => (
                    <li key={i} className="whitespace-pre-line break-words">{l}</li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
