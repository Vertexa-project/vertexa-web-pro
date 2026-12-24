import { useId, useMemo, useState } from "react";

import { Input } from "@/components/ui/input";
import { useListInView } from "@/hooks/useListInView";
import { cn } from "@/lib/utils";

const LIMIT = 8;
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

export interface PickerPatient {
  id: string;
  phone?: string | null;
  profile?: { full_name?: string | null; email?: string | null } | null;
}

/** Pacientes que casam com o texto (nome, e-mail ou telefone, sem diferenciar acento); no máximo 8 na lista. */
export function searchPatients(patients: PickerPatient[], text: string): { found: PickerPatient[]; more: number } {
  const words = fold(text).split(/\s+/).filter(Boolean);
  const digits = /^[\d\s()+.-]+$/.test(text) ? text.replace(/\D/g, "") : "";
  const all = patients.filter((p) => {
    if (digits.length >= 4) return (p.phone ?? "").replace(/\D/g, "").includes(digits);
    const hay = `${fold(p.profile?.full_name ?? "")} ${fold(p.profile?.email ?? "")}`;
    return words.every((w) => hay.includes(w));
  });
  return { found: all.slice(0, LIMIT), more: Math.max(0, all.length - LIMIT) };
}

/** Escolha de paciente por busca (Quadro #3428, C17): a lista da clínica tem centenas de nomes. */
export function PatientPicker({ id, patients, value, onChange, onSearch }: { id: string; patients: PickerPatient[]; value: string | null; onChange: (id: string | null) => void; onSearch?: (text: string) => void }) {
  const listId = useId();
  const [text, setText] = useState<string | null>(null); // null = mostra o escolhido
  const [active, setActive] = useState(0);
  const open = text !== null;
  const chosen = useMemo(() => patients.find((p) => p.id === value) ?? null, [patients, value]);
  const { found, more } = useMemo(() => searchPatients(patients, text ?? ""), [patients, text]);
  const listRef = useListInView<HTMLUListElement>(open, found.length);
  const nameOf = (p: PickerPatient) => p.profile?.full_name ?? "Sem nome";

  function pick(p: PickerPatient | null) {
    onChange(p?.id ?? null);
    setText(null);
    setActive(0);
  }

  return (
    <div className="relative">
      <Input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && found[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        placeholder="Buscar por nome ou telefone"
        value={text ?? (chosen ? nameOf(chosen) : "")}
        onFocus={(e) => { setText(""); e.target.select(); }}
        onClick={() => { if (!open) setText(""); }} // depois do Esc o campo segue com o foco: tocar de novo reabre
        onBlur={() => setText(null)}
        onChange={(e) => { setText(e.target.value); setActive(0); onSearch?.(e.target.value); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (!open) setText("");
            else setActive((i) => Math.max(0, Math.min(found.length - 1, i + (e.key === "ArrowDown" ? 1 : -1))));
          } else if (e.key === "Enter" && open && found[active]) {
            e.preventDefault();
            pick(found[active]);
          } else if (e.key === "Escape" && open) {
            e.preventDefault();
            e.stopPropagation();
            setText(null);
          }
        }}
      />
      {open ? (
        // preventDefault no mousedown: o campo não perde o foco antes do clique na opção
        <ul ref={listRef} id={listId} role="listbox" aria-label="Pacientes" onMouseDown={(e) => e.preventDefault()} className="absolute z-50 mt-1 max-h-64 w-full overflow-y-auto rounded-md border bg-popover p-1 text-sm text-popover-foreground shadow-md">
          {found.map((p, i) => (
            <li key={p.id} id={`${listId}-${i}`} role="option" aria-selected={p.id === value} onClick={() => pick(p)} className={cn("min-h-10 cursor-pointer break-words rounded-sm px-2 py-2 hover:bg-accent", i === active && "bg-accent")}>
              {nameOf(p)}
            </li>
          ))}
          {found.length === 0 ? <li role="presentation" className="px-2 py-2 text-muted-foreground">Nenhum paciente encontrado.</li> : null}
          {more > 0 ? <li role="presentation" className="px-2 py-2 text-muted-foreground">Mais {more}. Continue digitando.</li> : null}
        </ul>
      ) : null}
      {value && !open ? (
        <button type="button" className="mt-1 min-h-8 text-sm text-primary underline-offset-2 hover:underline" onClick={() => pick(null)}>Tirar paciente</button>
      ) : null}
    </div>
  );
}
