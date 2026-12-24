// Acompanhamento de pacientes (Quadro #3428, C19): quem precisa de ação hoje, com a situação calculada no servidor.
// Substitui a tela de Retenção: as coortes de adesão seguem na aba "Adesão" (só para quem tem acesso clínico).
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";

import { DigestSettings } from "@/components/followup/DigestCard";
import { FollowupAlerts } from "@/components/followup/FollowupAlerts";
import { FollowupDetail } from "@/components/followup/FollowupDetail";
import { ErrorState } from "@/components/feedback/ErrorState";
import { LoadingState } from "@/components/feedback/LoadingState";
import { Field, FinTable, NativeSelect } from "@/components/fin/FinUi";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCurrentProfessional } from "@/hooks/useCurrentProfessional";
import { followupList, type FollowupFilters, type FollowupRow } from "@/lib/api/followup";
import { CHANNEL_TEXT, SITUATIONS, STEP_LABEL, dayBr, followupErrorText, situationInfo } from "@/lib/domain/followup";
import { RetentionOverview } from "@/pages/RetentionPage";

const PAGE = 30;
const SELECT = "h-11";

export function FollowupPage() {
  const { data: me } = useCurrentProfessional();
  const clinicId = me?.clinicId ?? null;
  const [filters, setFilters] = useState<FollowupFilters>({});
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<FollowupRow | null>(null);
  const [tab, setTab] = useState<"lista" | "adesao">("lista");
  const list = useQuery({
    queryKey: ["followup", "list", clinicId, filters, page],
    queryFn: () => followupList(clinicId as string, filters, PAGE, page * PAGE),
    enabled: Boolean(clinicId),
    placeholderData: (prev) => prev,
  });
  const data = list.data;
  const set = (patch: FollowupFilters) => { setPage(0); setFilters((f) => ({ ...f, ...patch })); };
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1;

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader title="Acompanhamento" description="Quem precisa de ação hoje. A situação é calculada sozinha."
        actions={data?.can_configure ? <Button asChild variant="outline" className="h-11"><Link to="/acompanhamento/regua">Régua automática{data.rules_on ? " (ligada)" : " (desligada)"}</Link></Button> : undefined} />
      {clinicId && data?.clinical ? <FollowupAlerts clinicId={clinicId} /> : null}
      {data?.clinical ? (
        <div className="flex gap-2" role="tablist" aria-label="Acompanhamento">
          {([["lista", "Pacientes"], ["adesao", "Adesão"]] as const).map(([k, label]) => (
            <Button key={k} role="tab" aria-selected={tab === k} variant={tab === k ? "default" : "outline"} className="h-11" onClick={() => setTab(k)}>{label}</Button>
          ))}
        </div>
      ) : null}

      {tab === "adesao" && data?.clinical ? <RetentionOverview /> : list.isError ? (
        <ErrorState description={followupErrorText(list.error)} onRetry={() => void list.refetch()} />
      ) : !data ? <LoadingState /> : (
        <>
          <div className="flex min-w-0 flex-wrap gap-2" aria-label="Filtrar por situação" role="group">
            {[{ key: "", label: "Todos" }, ...SITUATIONS].map((s) => {
              const n = s.key ? (data.counts[s.key] ?? 0) : Object.values(data.counts).reduce((a, b) => a + b, 0);
              const active = (filters.situation ?? "") === s.key;
              return (
                <Button key={s.key || "todos"} variant={active ? "default" : "outline"} aria-pressed={active} className="h-11" onClick={() => set({ situation: s.key })}>
                  {s.label} <span className="tabular-nums opacity-70">{n}</span>
                </Button>
              );
            })}
          </div>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Field label="Nome" htmlFor="fu-search"><Input id="fu-search" className={SELECT} value={filters.search ?? ""} onChange={(e) => set({ search: e.target.value })} /></Field>
            <Field label="Última consulta" htmlFor="fu-last">
              <NativeSelect id="fu-last" className={SELECT} value={filters.last_visit ?? ""} onChange={(e) => set({ last_visit: e.target.value })}>
                <option value="">Qualquer</option><option value="ate30">Até 30 dias</option><option value="31a90">De 31 a 90 dias</option>
                <option value="91a180">De 91 a 180 dias</option><option value="mais180">Mais de 180 dias</option><option value="nunca">Nunca veio</option>
              </NativeSelect>
            </Field>
            <Field label="Próxima mensagem" htmlFor="fu-next">
              <NativeSelect id="fu-next" className={SELECT} value={filters.next_step ?? ""} onChange={(e) => set({ next_step: e.target.value })}>
                <option value="">Qualquer</option><option value="nenhum">Nenhuma</option>
                {Object.entries(STEP_LABEL).filter(([k]) => k !== "d45").map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Mensagens enviadas" htmlFor="fu-sent">
              <NativeSelect id="fu-sent" className={SELECT} value={filters.sent ?? ""} onChange={(e) => set({ sent: e.target.value })}>
                <option value="">Qualquer</option><option value="nenhuma">Nenhuma</option><option value="1a2">1 ou 2</option><option value="3mais">3 ou mais</option>
              </NativeSelect>
            </Field>
            <Field label="Canal" htmlFor="fu-channel">
              <NativeSelect id="fu-channel" className={SELECT} value={filters.channel ?? ""} onChange={(e) => set({ channel: e.target.value })}>
                <option value="">Qualquer</option><option value="app">App</option><option value="email">E-mail</option><option value="sem_canal">Sem canal</option>
              </NativeSelect>
            </Field>
          </div>

          {data.items.length === 0 ? <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">Nenhum paciente com estes filtros.</p> : (
            <FinTable
              label="Pacientes em acompanhamento" rows={data.items} rowKey={(r) => r.patient_id}
              columns={[
                { header: "Paciente", role: "title", cell: (r) => r.name },
                { header: "Situação", role: "badge", cell: (r) => <Badge tone={situationInfo(r.situation).tone}>{situationInfo(r.situation).label}</Badge> },
                { header: "Última consulta", cell: (r) => dayBr(r.last_visit_on) || "Nunca" },
                { header: "Retorno", cell: (r) => (r.next_appt_at ? `Marcado ${dayBr(r.next_appt_at)}` : dayBr(r.return_on) || "Sem data") },
                { header: "Próxima mensagem", cell: (r) => (r.paused ? "Pausada" : !data.rules_on ? "Régua desligada" : !r.consent ? "Sem consentimento" : r.next_step ? `${STEP_LABEL[r.next_step]} em ${dayBr(r.next_on && r.next_on > data.today ? r.next_on : data.today)}` : "Nenhuma") },
                { header: "Enviadas", cell: (r) => r.sent_count },
                { header: "Canal", cell: (r) => CHANNEL_TEXT[r.channel] ?? r.channel },
                { header: "Ações", role: "action", cell: (r) => <Button variant="outline" className="h-11" onClick={() => setOpen(r)} aria-label={`Ver ${r.name}`}>Ver</Button> },
              ]}
            />
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
            <span>{data.total} {data.total === 1 ? "paciente" : "pacientes"}. Página {page + 1} de {pages}.</span>
            <span className="flex gap-2">
              <Button variant="outline" className="h-11" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Anterior</Button>
              <Button variant="outline" className="h-11" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>Próxima</Button>
            </span>
          </div>
        </>
      )}
      {clinicId && data?.clinical ? <DigestSettings clinicId={clinicId} /> : null}
      {open ? <FollowupDetail row={open} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}
