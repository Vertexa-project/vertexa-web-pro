import type { ExamPdfLayout } from "@/lib/api/examRequest";

/** «No PDF»: uma folha por exame ou tudo junto. A escolha fica guardada no pedido e vale também em Documentos. */
export function ExamLayoutChoice({ value, onChange }: { value: ExamPdfLayout; onChange: (v: ExamPdfLayout) => void }) {
  return (
    <fieldset className="flex flex-wrap gap-x-5 text-sm">
      <legend className="mb-1 font-medium">No PDF</legend>
      {([["separate", "Uma folha por exame"], ["together", "Tudo junto"]] as const).map(([id, label]) => (
        <label key={id} className="flex min-h-10 cursor-pointer items-center gap-2">
          <input type="radio" name="exam-layout" className="h-4 w-4 accent-primary" checked={value === id} onChange={() => onChange(id)} /> {label}
        </label>
      ))}
    </fieldset>
  );
}
