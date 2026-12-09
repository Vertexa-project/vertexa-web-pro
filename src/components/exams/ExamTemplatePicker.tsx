// Passo 1 do pedido: escolher um ou vários modelos (busca por nome). Marca mais de um, sem limite de tela: a lista rola dentro do diálogo.
import { useState } from "react";
import { Loader2, Search } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { useExamTemplates } from "@/hooks/useExamTemplates";
import type { ExamTemplateRow } from "@/lib/api/examTemplates";
import { matchesSearch, MAX_BLOCKS } from "@/lib/domain/examRequest";

const ORIGIN_LABEL = { plataforma: "Vertexa", clinica: "Clínica", pessoal: "Meu" } as const;

export function ExamTemplatePicker({ selected, onChange }: { selected: string[]; onChange: (ids: string[]) => void }) {
  const q = useExamTemplates(false);
  const [search, setSearch] = useState("");
  const rows = (q.data ?? []).filter((t) => matchesSearch(t, search));
  const toggle = (t: ExamTemplateRow) => onChange(selected.includes(t.id) ? selected.filter((i) => i !== t.id) : selected.length >= MAX_BLOCKS ? selected : [...selected, t.id]);

  if (q.isLoading) return <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Carregando modelos…</p>;
  if (q.isError) return <p className="text-sm text-destructive" role="alert">Não foi possível carregar os modelos. <button type="button" className="underline" onClick={() => void q.refetch()}>Tentar de novo</button></p>;
  return (
    <div className="min-w-0 space-y-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input aria-label="Buscar modelo de exame" className="pl-9" placeholder="Buscar exame…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {rows.length === 0 ? (
        <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">{search.trim() ? `Nenhum modelo com “${search.trim()}”.` : "Nenhum modelo cadastrado. Crie em Configurações › Modelos de pedido de exame."}</p>
      ) : (
        <ul className="max-h-[48vh] min-w-0 divide-y overflow-y-auto rounded-md border" aria-label="Modelos de exame">
          {rows.map((t) => {
            const on = selected.includes(t.id);
            return (
              <li key={t.id}>
                <label className={`flex min-w-0 cursor-pointer items-start gap-3 px-3 py-2.5 ${on ? "bg-primary/5" : ""}`}>
                  <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-primary" checked={on} onChange={() => toggle(t)} aria-label={t.title} />
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2"><span className="break-words text-sm font-medium">{t.title}</span><Badge tone="outline">{ORIGIN_LABEL[t.origin]}</Badge></span>
                    <span className="line-clamp-2 break-words text-xs text-muted-foreground">{t.evaluates || t.requests}</span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
