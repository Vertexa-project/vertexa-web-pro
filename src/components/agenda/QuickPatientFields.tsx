import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { QuickPatientResult } from "@/lib/api/agendaQuick";
import type { QuickPatient } from "@/lib/domain/quickPatient";

const OPTIONAL: { key: keyof QuickPatient; label: string; type?: string; mode?: "email" | "numeric" }[] = [
  { key: "email", label: "E-mail", type: "email", mode: "email" },
  { key: "birthDate", label: "Nascimento", type: "date" },
  { key: "cpf", label: "CPF", mode: "numeric" },
  { key: "postalCode", label: "CEP", mode: "numeric" },
  { key: "address", label: "Endereço" },
];

/** Paciente novo sem sair do compromisso: nome e telefone obrigatórios, o resto se quiser. */
export function QuickPatientFields({ value, onChange }: { value: QuickPatient; onChange: (p: QuickPatient) => void }) {
  const field = (key: keyof QuickPatient, label: string, type = "text", mode?: "email" | "numeric" | "tel", required = false) => (
    <div key={key} className="space-y-1.5">
      <Label htmlFor={`qp-${key}`}>{label}{required ? <span className="text-destructive"> *</span> : null}</Label>
      <Input id={`qp-${key}`} type={type} inputMode={mode} autoFocus={key === "name"} autoComplete="off" value={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.value })} />
    </div>
  );
  return (
    <fieldset className="space-y-3 rounded-md border p-3">
      <legend className="px-1 text-sm font-medium">Paciente novo</legend>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {field("name", "Nome", "text", undefined, true)}
        {field("phone", "Telefone com WhatsApp", "tel", "tel", true)}
      </div>
      <details>
        <summary className="min-h-10 cursor-pointer py-2 text-sm text-primary">Mais dados (opcional)</summary>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{OPTIONAL.map((f) => field(f.key, f.label, f.type, f.mode))}</div>
      </details>
    </fieldset>
  );
}

/** O telefone já é de alguém da clínica: avisa e deixa seguir. */
export function DuplicatePhoneWarning({ duplicates, disabled, onUse, onAnyway }: { duplicates: QuickPatientResult["duplicates"]; disabled: boolean; onUse: (id: string, name: string) => void; onAnyway: () => void }) {
  return (
    <div role="alert" className="space-y-2 rounded-md border border-destructive/40 p-3 text-sm">
      <p>Este telefone já é de {duplicates.map((d) => d.name ?? "outro paciente da clínica").join(", ")}.</p>
      <div className="flex flex-wrap gap-2">
        {duplicates.map((d) => (d.id && d.name ? <Button key={d.id} type="button" size="sm" variant="outline" className="min-h-10" disabled={disabled} onClick={() => onUse(d.id!, d.name!)}>Usar {d.name}</Button> : null))}
        <Button type="button" size="sm" variant="outline" className="min-h-10" disabled={disabled} onClick={onAnyway}>Cadastrar mesmo assim</Button>
      </div>
    </div>
  );
}
