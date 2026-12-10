// Relacionamento › WhatsApp (Quadro #2577): caixa de entrada + CRM do primeiro atendimento. Só no plano máximo; só admin, Gestor e Recepção.
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { KanbanSquare, MessageSquare, ShieldAlert, Unplug } from "lucide-react";

import { EmptyState } from "@/components/feedback/EmptyState";
import { ErrorState } from "@/components/feedback/ErrorState";
import { LoadingState } from "@/components/feedback/LoadingState";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { ChatPane } from "@/components/whatsapp/ChatPane";
import { ConversationList, type InboxFilters } from "@/components/whatsapp/ConversationList";
import { LeadBoard } from "@/components/whatsapp/LeadBoard";
import { LeadPanel } from "@/components/whatsapp/LeadPanel";
import { UpgradeNotice } from "@/components/whatsapp/UpgradeNotice";
import { useCanSeeWhatsapp, useWaAccess, useWaLeads, useWaStageCounts } from "@/hooks/useWhatsapp";
import type { WaLead } from "@/lib/api/whatsapp";
import { cn } from "@/lib/utils";

function useIsDesktop(): boolean {
  const q = "(min-width: 1024px)";
  const [v, setV] = useState(() => (typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(q).matches : false));
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const m = window.matchMedia(q);
    const on = () => setV(m.matches);
    on();
    m.addEventListener?.("change", on);
    return () => m.removeEventListener?.("change", on);
  }, []);
  return v;
}

export function WhatsAppInboxPage() {
  const { allowed, loading, clinicId } = useCanSeeWhatsapp();
  const access = useWaAccess(allowed ? clinicId : null);
  const [params, setParams] = useSearchParams();
  const [view, setView] = useState<"conversas" | "quadro">("conversas");
  const [filters, setFilters] = useState<InboxFilters>({ search: "", stage: "all", assigned: "all" });
  const [debounced, setDebounced] = useState("");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const desktop = useIsDesktop();
  const selectedId = params.get("conversa");

  useEffect(() => { const t = setTimeout(() => setDebounced(filters.search), 250); return () => clearTimeout(t); }, [filters.search]);

  const live = Boolean(access.data?.entitled);
  const leads = useWaLeads(clinicId, { search: debounced, stage: filters.stage === "all" ? null : filters.stage, assigned: filters.assigned === "all" ? null : filters.assigned }, live && view === "conversas");
  const board = useWaLeads(clinicId, { limit: 300 }, live && view === "quadro");
  const counts = useWaStageCounts(clinicId, live && view === "quadro");

  // A conversa aberta não some quando o filtro a esconde.
  const lastSel = useRef<WaLead | null>(null);
  const found = useMemo(() => (leads.data ?? board.data ?? []).find((l) => l.id === selectedId) ?? null, [leads.data, board.data, selectedId]);
  if (found) lastSel.current = found;
  const selected = selectedId ? (found ?? (lastSel.current?.id === selectedId ? lastSel.current : null)) : null;

  function open(id: string) {
    setView("conversas");
    setParams((p) => { const n = new URLSearchParams(p); n.set("conversa", id); return n; });
  }
  function close() {
    setParams((p) => { const n = new URLSearchParams(p); n.delete("conversa"); return n; }, { replace: false });
    setDetailsOpen(false);
  }

  if (loading || (allowed && access.isLoading)) return <div className="space-y-6"><PageHeader title="WhatsApp" /><LoadingState label="Carregando…" /></div>;
  if (!allowed) {
    return (
      <div className="space-y-6">
        <PageHeader title="WhatsApp" />
        <EmptyState icon={ShieldAlert} title="Seu perfil não atende o WhatsApp" description="O WhatsApp da clínica é atendido pelo administrador, pelo Gestor e pela Recepção." />
      </div>
    );
  }
  if (access.isError || !access.data) return <div className="space-y-6"><PageHeader title="WhatsApp" /><ErrorState onRetry={() => access.refetch()} /></div>;
  const acc = access.data;
  if (!acc.entitled) return <div className="space-y-6"><PageHeader title="WhatsApp" description="Primeiro atendimento pelo WhatsApp da clínica." /><UpgradeNotice isAdmin={acc.is_admin} /></div>;

  return (
    <div className="space-y-4" data-testid="wa-inbox">
      <PageHeader
        title="WhatsApp"
        description="Quem chama no WhatsApp da clínica, do primeiro contato ao cadastro como paciente."
        actions={
          <div className="inline-flex rounded-md border p-0.5" role="tablist" aria-label="Visão">
            <Button type="button" role="tab" aria-selected={view === "conversas"} variant={view === "conversas" ? "secondary" : "ghost"} size="sm" onClick={() => setView("conversas")}><MessageSquare className="h-4 w-4" aria-hidden /> Conversas</Button>
            <Button type="button" role="tab" aria-selected={view === "quadro"} variant={view === "quadro" ? "secondary" : "ghost"} size="sm" onClick={() => setView("quadro")}><KanbanSquare className="h-4 w-4" aria-hidden /> Quadro</Button>
          </div>
        }
      />

      {!acc.connected ? (
        <div role="status" className="flex flex-col gap-2 rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm sm:flex-row sm:items-center sm:justify-between" data-testid="wa-not-connected">
          <span className="flex items-start gap-2"><Unplug className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> O WhatsApp da clínica ainda não está conectado: não dá para receber nem enviar até a conexão ser feita.</span>
          {acc.is_admin ? <Button asChild size="sm"><Link to="/configuracoes/whatsapp">Conectar o WhatsApp</Link></Button> : <span className="text-muted-foreground">Peça ao administrador em Configurações &gt; WhatsApp.</span>}
        </div>
      ) : null}

      {view === "quadro" ? (
        <div className="flex h-[calc(100dvh-16rem)] min-h-[26rem] overflow-hidden rounded-lg border bg-card">
          <LeadBoard leads={board.data} loading={board.isLoading} counts={counts.data} onOpen={open} />
        </div>
      ) : (
        <div className="flex h-[calc(100dvh-16rem)] min-h-[28rem] overflow-hidden rounded-lg border bg-card">
          <div className={cn("min-h-0 w-full lg:flex lg:w-80 lg:shrink-0", selected ? "hidden" : "flex")}>
            <ConversationList leads={leads.data} loading={leads.isLoading} error={leads.isError} selectedId={selectedId} onSelect={open} filters={filters} onFilters={setFilters} />
          </div>
          <div className={cn("min-h-0 min-w-0 flex-1 flex-col lg:flex", selected ? "flex" : "hidden")}>
            {selected && clinicId ? (
              <div className="flex min-h-0 flex-1">
                <ChatPane clinicId={clinicId} lead={selected} onBack={close} onDetails={() => setDetailsOpen(true)} />
                {desktop ? <LeadPanel clinicId={clinicId} lead={selected} isAdmin={acc.is_admin} /> : null}
              </div>
            ) : (
              <div className="hidden flex-1 items-center justify-center p-6 text-sm text-muted-foreground lg:flex">Escolha uma conversa à esquerda.</div>
            )}
          </div>
        </div>
      )}

      {!desktop && selected && clinicId ? (
        <Sheet open={detailsOpen} onOpenChange={setDetailsOpen}>
          <SheetContent side="right" className="w-full max-w-md overflow-y-auto p-0 sm:max-w-md">
            <SheetTitle className="px-4 pt-4">Detalhes do contato</SheetTitle>
            <SheetDescription className="px-4 text-sm text-muted-foreground">Etapa, responsável, paciente, agenda e notas.</SheetDescription>
            <LeadPanel clinicId={clinicId} lead={selected} isAdmin={acc.is_admin} />
          </SheetContent>
        </Sheet>
      ) : null}
    </div>
  );
}
