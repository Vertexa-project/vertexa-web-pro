import { Button } from "@/components/ui/button";

export const ENTRY_TABS = { consulta: "Consulta", bloqueio: "Bloqueio", lembrete: "Lembrete" } as const;
export type EntryTab = keyof typeof ENTRY_TABS;

/** O que está sendo criado no horário escolhido (Quadro #3428, C17). */
export function EntryTabs({ value, onChange }: { value: EntryTab; onChange: (t: EntryTab) => void }) {
  return (
    <div role="group" aria-label="Tipo de registro" className="grid grid-cols-3 gap-1 rounded-md bg-muted p-1">
      {(Object.keys(ENTRY_TABS) as EntryTab[]).map((t) => (
        <Button key={t} type="button" size="sm" className="min-h-10" variant={value === t ? "default" : "ghost"} aria-pressed={value === t} onClick={() => onChange(t)}>{ENTRY_TABS[t]}</Button>
      ))}
    </div>
  );
}
