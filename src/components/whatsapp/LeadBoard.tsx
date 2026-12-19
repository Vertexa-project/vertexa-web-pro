import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import type { WaLead } from "@/lib/api/whatsapp";
import { formatRelative } from "@/lib/domain/format";
import { leadTitle, WA_STAGES } from "@/lib/domain/whatsapp";

/** Quadro por etapas do primeiro atendimento. Toque no cartão abre a conversa; a etapa muda no painel do contato. */
export function LeadBoard({ leads, loading, counts, onOpen }: { leads: WaLead[] | undefined; loading: boolean; counts: Record<string, number> | undefined; onOpen: (id: string) => void }) {
  return (
    <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto p-3" data-testid="wa-board" aria-label="Quadro por etapa">
      {WA_STAGES.map((s) => {
        const col = (leads ?? []).filter((l) => l.stage === s.key);
        return (
          <section key={s.key} className="flex w-64 shrink-0 flex-col rounded-lg border bg-muted/30" aria-label={s.label}>
            <header className="flex items-center justify-between border-b px-3 py-2">
              <h3 className="text-sm font-semibold">{s.label}</h3>
              <Badge tone={s.tone}>{counts?.[s.key] ?? col.length}</Badge>
            </header>
            <ul className="min-h-24 flex-1 space-y-2 overflow-y-auto p-2">
              {loading ? <li><Skeleton className="h-16 w-full" /></li> : null}
              {!loading && col.length === 0 ? <li className="px-1 py-3 text-xs text-muted-foreground">Nenhum contato.</li> : null}
              {col.map((l) => (
                <li key={l.id}>
                  <button type="button" onClick={() => onOpen(l.id)} className="block w-full rounded-md border bg-card p-2.5 text-left shadow-sm hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium">{leadTitle(l)}</span>
                      {l.unread_count > 0 ? <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1.5 text-[11px] font-semibold text-on-action">{l.unread_count}</span> : null}
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{l.last_message_preview ?? "—"}</p>
                    <p className="mt-1.5 truncate text-[11px] text-muted-foreground">{l.assigned_name ?? "Sem responsável"}{l.last_message_at ? ` · ${formatRelative(l.last_message_at)}` : ""}</p>
                    {s.key === "perdido" && l.lost_reason ? <p className="mt-1 text-[11px] text-muted-foreground">Motivo: {l.lost_reason}</p> : null}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
