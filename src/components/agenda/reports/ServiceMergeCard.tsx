import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";

import { Field, NativeSelect } from "@/components/fin/FinUi";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { applyMerge, getServiceTools, previewMerge, undoMerge, type MergePreview, type ServiceInfo } from "@/lib/api/agendaReports";
import { dateBRText, todayBR } from "@/lib/domain/agendaReports";

const label = (s: ServiceInfo) => `${s.name}${s.active ? "" : " (desativado)"} · ${s.appointments} consulta(s)`;

export function ServiceMergeCard({ clinicId }: { clinicId: string }) {
  const qc = useQueryClient();
  const data = useQuery({ queryKey: ["agendaReports", clinicId, "services"], queryFn: () => getServiceTools(clinicId), staleTime: 30_000 });
  const [keep, setKeep] = useState("");
  const [drop, setDrop] = useState("");
  const [preview, setPreview] = useState<MergePreview | null>(null);
  const [allPast, setAllPast] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const services = data.data?.services ?? [];

  async function run(job: () => Promise<string | null>) {
    setBusy(true); setError(null); setMessage(null);
    try { setMessage(await job()); }
    catch { setError("Não foi possível concluir agora. Nada foi mudado; tente de novo."); }
    finally { setBusy(false); }
  }
  const refresh = () => qc.invalidateQueries({ queryKey: ["agendaReports", clinicId] });
  const see = () => run(async () => { setPreview(await previewMerge(clinicId, drop, keep)); return null; });
  const apply = () => run(async () => {
    const r = await applyMerge(clinicId, drop, keep); setPreview(null); setDrop(""); await refresh();
    return `Serviços unificados: ${r.appointments} consulta(s) mudaram. Dá para desfazer abaixo.`;
  });
  const undo = (id: string) => run(async () => {
    const r = await undoMerge(clinicId, id); await refresh();
    return `Unificação desfeita: ${r.restored} consulta(s) voltaram${r.kept ? `; ${r.kept} mudaram depois e ficaram como estão` : ""}.`;
  });

  return (
    <Card>
      <CardContent className="space-y-3 p-4 sm:p-6">
        <h3 className="font-display text-base font-medium">Unificar serviços repetidos</h3>
        <p className="text-sm text-muted-foreground">Escolha o serviço que fica e o repetido. As consultas passam para o que fica, o valor de cada uma não muda e o repetido é desativado. O Financeiro não é alterado.</p>
        {data.isError ? <p role="alert" className="text-sm text-destructive">Não foi possível carregar os serviços.</p> : null}
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Serviço que fica" htmlFor="mg-keep">
            <NativeSelect id="mg-keep" value={keep} onChange={(e) => { setKeep(e.target.value); setPreview(null); }}>
              <option value="">Escolha</option>
              {services.filter((s) => s.active && s.id !== drop).map((s) => <option key={s.id} value={s.id}>{label(s)}</option>)}
            </NativeSelect>
          </Field>
          <Field label="Serviço repetido (será desativado)" htmlFor="mg-drop">
            <NativeSelect id="mg-drop" value={drop} onChange={(e) => { setDrop(e.target.value); setPreview(null); }}>
              <option value="">Escolha</option>
              {services.filter((s) => s.id !== keep && (s.active || s.appointments > 0)).map((s) => <option key={s.id} value={s.id}>{label(s)}</option>)}
            </NativeSelect>
          </Field>
        </div>
        {preview ? (
          <div role="status" className="space-y-2 rounded-md border p-3 text-sm">
            <p><strong>{preview.appointments} consulta(s)</strong> ({preview.upcoming} ainda por vir) passam de “{preview.from_name}” para “{preview.to_name}”.</p>
            {preview.changes_return ? <p className="text-destructive">Atenção: só um dos dois é serviço de retorno; a contagem de retornos vai mudar.</p> : null}
            <div className="flex flex-wrap gap-2">
              <Button type="button" className="min-h-11" disabled={busy} onClick={() => void apply()}>Unificar agora</Button>
              <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={() => setPreview(null)}>Cancelar</Button>
            </div>
          </div>
        ) : <Button type="button" variant="outline" className="min-h-11" disabled={busy || !keep || !drop} onClick={() => void see()}>{busy ? <Loader2 className="animate-spin" aria-hidden /> : null}Ver o que muda</Button>}
        {message ? <p role="status" className="text-sm font-medium">{message}</p> : null}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        {data.data?.merges.length ? (
          <ul aria-label="Unificações feitas" className="divide-y text-sm">
            {data.data.merges.slice(0, allPast ? undefined : 5).map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0 break-words">{dateBRText(todayBR(new Date(m.created_at)))} · {m.from_name} → {m.to_name} · {m.appointments} consulta(s)</span>
                {m.undone_at ? <span className="text-muted-foreground">desfeita</span>
                  : <Button type="button" variant="outline" className="min-h-11" disabled={busy} aria-label={`Desfazer unificação de ${m.from_name} em ${m.to_name}`} onClick={() => void undo(m.id)}>Desfazer</Button>}
              </li>
            ))}
          </ul>
        ) : null}
        {!allPast && (data.data?.merges.length ?? 0) > 5 ? <Button type="button" variant="outline" className="min-h-11" onClick={() => setAllPast(true)}>Ver unificações anteriores ({(data.data?.merges.length ?? 0) - 5})</Button> : null}
      </CardContent>
    </Card>
  );
}
