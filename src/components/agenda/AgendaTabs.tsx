import { Link, useLocation } from "react-router-dom";

import { Badge } from "@/components/ui/badge";
import type { AgendaTab } from "@/lib/domain/agendaOnline";
import { cn } from "@/lib/utils";

/** Abas da Agenda (calendário, pedidos de agendamento e disponibilidade). Quebram de linha em vez de rolar de lado. */
export function AgendaTabs({ tabs }: { tabs: AgendaTab[] }) {
  const { pathname } = useLocation();
  if (tabs.length <= 1) return null;
  return (
    <nav aria-label="Seções da agenda" className="min-w-0 max-w-full border-b border-border">
      <ul className="flex flex-wrap gap-x-1">
        {tabs.map((t) => {
          const on = pathname === t.to;
          return (
            <li key={t.to}>
              <Link to={t.to} aria-current={on ? "page" : undefined}
                className={cn("-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  on ? "border-brand font-semibold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
                {t.label}
                {t.count ? <Badge tone="muted" aria-label={`${t.count} em aberto`}>{t.count}</Badge> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
