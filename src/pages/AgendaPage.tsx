import { useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { ShieldAlert } from "lucide-react";

import { AgendaTabs } from "@/components/agenda/AgendaTabs";
import { agendaTabsFor } from "@/lib/domain/agendaOnline";
import { AgendaCard } from "@/components/dashboard/AgendaCard";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { useAgendaAccess, useAgendaRequests } from "@/hooks/useAgendaOnline";
import { useCurrentProfessional } from "@/hooks/useCurrentProfessional";

/** Agenda em tela própria: o mesmo componente que continua na tela Hoje, com as abas de pedidos de agendamento e disponibilidade (E7). */
export function AgendaPage() {
  const [params, setParams] = useSearchParams();
  // "Novo compromisso" do Hoje (?novo=1) abre o formulário em branco. Vindo do WhatsApp (Quadro #2577): abre o novo compromisso já com o paciente e/ou o título.
  const prefill = useMemo(() => {
    const patientId = params.get("agendar");
    const title = params.get("titulo");
    return patientId || title || params.get("novo") ? { patientId: patientId || null, title: title || null } : null;
  }, [params]);
  const { data: professional } = useCurrentProfessional();
  const clinicId = professional?.clinicId ?? null;
  // Formulário já aberto (o efeito do AgendaCard roda antes deste): tira o pedido do endereço, para recarregar ou voltar não reabrir sozinho.
  useEffect(() => {
    if (!prefill || !clinicId) return;
    setParams((p) => { const n = new URLSearchParams(p); for (const k of ["novo", "agendar", "titulo"]) n.delete(k); return n; }, { replace: true });
  }, [prefill, clinicId, setParams]);
  const access = useAgendaAccess(clinicId);
  const a = access.data;
  const open = useAgendaRequests(a?.can_manage ? clinicId : null);
  const tabs = useMemo(() => agendaTabsFor(a, open.data?.length ?? 0), [a, open.data]);
  // Financeiro e Estoque não acessam a agenda (a regra já vigente no banco); só some o calendário vazio e explica.
  const noAccess = Boolean(a && !a.can_manage && !a.is_admin && a.professional_id === null);
  const roleOnly = Boolean(a && !a.can_manage && !a.is_admin && a.professional_id !== null && !a.can_config_own);
  return (
    <div className="space-y-6">
      <PageHeader title="Agenda" description="Compromissos da clínica e do seu Google Agenda." />
      <AgendaTabs tabs={tabs} />
      {noAccess || roleOnly ? (
        <Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground"><ShieldAlert className="h-5 w-5 shrink-0" aria-hidden />Seu perfil não acessa a agenda da clínica.</CardContent></Card>
      ) : (
        <AgendaCard clinicId={clinicId} defaultProfessionalId={professional?.id ?? null} viaRpc={Boolean(a?.can_manage && !a.is_admin)} prefill={prefill} wholeClinic={Boolean(a?.can_manage || a?.is_admin)} />
      )}
    </div>
  );
}
