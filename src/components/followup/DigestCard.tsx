// Resumo diário do profissional (Quadro #3428, C21): o que pede ação (calculado na hora) e a opção de cada um, desligada por padrão.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";

import { CheckField } from "@/components/fin/FinUi";
import { myDigest, saveMyDigest, type Digest } from "@/lib/api/followup";
import { followupErrorText } from "@/lib/domain/followup";

const ITEMS: [string, string][] = [
  ["retornos_vencidos", "Retornos vencidos"], ["exames_para_analisar", "Exames esperando análise"], ["sem_resposta", "Pacientes sem resposta"],
  ["com_dificuldade", "Pediram ajuda"], ["exames_nao_chegaram", "Exames que não chegaram"], ["amanha_sem_confirmacao", "Consultas de amanhã sem confirmação"],
  ["sem_desfecho", "Consultas sem desfecho"], ["queda_de_registros", "Queda de registros no app"],
];

function Counts({ counts }: { counts: NonNullable<Digest["counts"]> }) {
  return (
    <ul className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
      {ITEMS.filter(([k]) => counts[k] > 0).map(([k, label]) => <li key={k} className="min-w-0 break-words"><strong className="tabular-nums">{counts[k]}</strong> {label.toLowerCase()}</li>)}
    </ul>
  );
}

const useDigest = (clinicId: string | null) =>
  useQuery({ queryKey: ["followup", "digest", clinicId], queryFn: () => myDigest(clinicId as string), enabled: Boolean(clinicId), retry: false });

/** Aviso na tela Hoje: só para quem ligou o resumo e tem pendência. */
export function DigestNotice({ clinicId }: { clinicId: string | null }) {
  const d = useDigest(clinicId).data;
  if (!d?.enabled || !d.counts?.total) return null;
  return (
    <section aria-label="Resumo do dia" className="min-w-0 space-y-2 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">Resumo do dia</h2>
        <Link to="/acompanhamento" className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-4 hover:underline">Abrir acompanhamento</Link>
      </div>
      <Counts counts={d.counts} />
    </section>
  );
}

export function DigestSettings({ clinicId }: { clinicId: string }) {
  const qc = useQueryClient();
  const q = useDigest(clinicId);
  const save = useMutation({
    mutationFn: (v: { enabled: boolean; email: boolean }) => saveMyDigest(clinicId, v.enabled, v.email),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["followup", "digest"] }),
  });
  const d = q.data;
  if (!d?.available) return null;
  return (
    <section aria-label="Meu resumo diário" className="min-w-0 space-y-3 rounded-lg border bg-card p-4">
      <h2 className="text-sm font-semibold text-foreground">Meu resumo das 7h</h2>
      <div className="flex flex-wrap gap-x-6 gap-y-3">
        <CheckField id="dg-on" label="Receber aviso no painel" checked={Boolean(d.enabled)} disabled={save.isPending} onChange={(v) => save.mutate({ enabled: v, email: d.send_email ?? true })} />
        <CheckField id="dg-mail" label="Também por e-mail" checked={Boolean(d.send_email)} disabled={save.isPending || !d.enabled} onChange={(v) => save.mutate({ enabled: true, email: v })}
          hint={d.email_enabled ? undefined : "O envio de e-mail da clínica está desligado."} />
        <CheckField id="dg-wa" label="WhatsApp (não disponível)" checked={false} disabled onChange={() => undefined} />
      </div>
      {save.isError ? <p role="alert" className="text-sm text-destructive">{followupErrorText(save.error)}</p> : null}
      {d.enabled ? (d.counts?.total ? <Counts counts={d.counts} /> : <p className="text-sm text-muted-foreground">Nada pendente agora. Sem pendência, o resumo não é enviado.</p>) : null}
    </section>
  );
}
