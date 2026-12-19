import { Search } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import type { WaLead } from "@/lib/api/whatsapp";
import { formatRelative } from "@/lib/domain/format";
import { leadTitle, stageLabel, stageTone, WA_STAGES, type WaStage } from "@/lib/domain/whatsapp";
import { cn } from "@/lib/utils";

export interface InboxFilters { search: string; stage: WaStage | "all"; assigned: "all" | "me" | "none" }

export function ConversationList({ leads, loading, error, selectedId, onSelect, filters, onFilters }: {
  leads: WaLead[] | undefined; loading: boolean; error: boolean; selectedId: string | null; onSelect: (id: string) => void; filters: InboxFilters; onFilters: (f: InboxFilters) => void;
}) {
  return (
    <aside className="flex min-h-0 w-full min-w-0 flex-col border-r lg:w-80 lg:shrink-0" aria-label="Conversas">
      <div className="space-y-2 border-b p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={filters.search} onChange={(e) => onFilters({ ...filters, search: e.target.value })} placeholder="Buscar por nome, telefone ou texto" aria-label="Buscar conversas" className="pl-9" />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Select value={filters.stage} onValueChange={(v) => onFilters({ ...filters, stage: v as InboxFilters["stage"] })}>
            <SelectTrigger aria-label="Filtrar por etapa"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas as etapas</SelectItem>
              {WA_STAGES.map((s) => <SelectItem key={s.key} value={s.key}>{s.label}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={filters.assigned} onValueChange={(v) => onFilters({ ...filters, assigned: v as InboxFilters["assigned"] })}>
            <SelectTrigger aria-label="Filtrar por responsável"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos</SelectItem>
              <SelectItem value="me">Minhas</SelectItem>
              <SelectItem value="none">Sem responsável</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto" data-testid="wa-list">
        {loading ? Array.from({ length: 5 }).map((_, i) => <li key={i} className="space-y-2 border-b p-3"><Skeleton className="h-4 w-1/2" /><Skeleton className="h-3 w-4/5" /></li>) : null}
        {error ? <li role="alert" className="p-4 text-sm text-destructive">Não foi possível carregar as conversas.</li> : null}
        {!loading && !error && leads && leads.length === 0 ? <li className="p-6 text-center text-sm text-muted-foreground">Nenhuma conversa{filters.search || filters.stage !== "all" || filters.assigned !== "all" ? " com esses filtros" : " ainda. Quando alguém escrever para o WhatsApp da clínica, aparece aqui"}.</li> : null}
        {(leads ?? []).map((l) => (
          <li key={l.id}>
            <button
              type="button"
              onClick={() => onSelect(l.id)}
              aria-current={selectedId === l.id ? "true" : undefined}
              className={cn("block w-full border-b px-3 py-3 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", selectedId === l.id && "bg-accent")}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={cn("truncate text-sm", l.unread_count > 0 ? "font-semibold" : "font-medium")}>{leadTitle(l)}</span>
                <span className="shrink-0 text-[11px] text-muted-foreground">{l.last_message_at ? formatRelative(l.last_message_at) : ""}</span>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-2">
                <span className="truncate text-xs text-muted-foreground">{l.last_message_preview ?? "—"}</span>
                {l.unread_count > 0 ? <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-brand px-1.5 text-[11px] font-semibold text-on-action" aria-label={`${l.unread_count} não lidas`}>{l.unread_count}</span> : null}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <Badge tone={stageTone(l.stage)}>{stageLabel(l.stage)}</Badge>
                {l.assigned_name ? <span className="truncate text-[11px] text-muted-foreground">{l.assigned_name}</span> : <span className="text-[11px] text-muted-foreground">Sem responsável</span>}
              </div>
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}
