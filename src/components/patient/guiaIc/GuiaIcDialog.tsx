// "Gerar documento com VertexAI" na ficha do paciente (Quadro #3183). Só aparece para quem tem acesso clínico e só se a clínica tem o modelo.
import { FileText, Loader2, Sparkles } from "lucide-react";
import { useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useDocContext } from "@/hooks/useClinicalDocs";
import { useGuideDocs, useGuideMutations, useGuideModels } from "@/hooks/useGuiaIc";
import { guideErrorMessage } from "@/lib/api/guiaIc";
import { GuiaEditor } from "./GuiaEditor";

const STATUS = { rascunho: "Rascunho", aprovado: "Aprovado", substituido: "Substituído" } as const;

export function GuiaIcButton({ patientId, patientName }: { patientId: string; patientName: string }) {
  const { clinicId, access } = useDocContext();
  const clinical = Boolean(clinicId) && access.kind === "clinical";
  const models = useGuideModels(clinical);
  const [open, setOpen] = useState(false);
  if (!clinical || (models.data ?? []).length === 0) return null;
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Sparkles className="h-4 w-4" aria-hidden /> Gerar documento com VertexAI
      </Button>
      {open ? <GuiaIcDialog patientId={patientId} patientName={patientName} models={models.data ?? []} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function GuiaIcDialog({ patientId, patientName, models, onClose }: { patientId: string; patientName: string; models: Array<{ model_key: string; name: string }>; onClose: () => void }) {
  const guard = useRef<() => boolean>(() => true);
  const [docId, setDocId] = useState<string | null>(null);
  return (
    <Dialog open onOpenChange={(o) => { if (!o && guard.current()) onClose(); }}>
      <DialogContent className={docId
        ? "left-0 top-0 h-[100dvh] max-h-none w-screen max-w-none translate-x-0 translate-y-0 gap-0 rounded-none border-0 sm:left-[2vw] sm:top-[2vh] sm:h-[96vh] sm:w-[96vw] sm:rounded-lg sm:border"
        : "max-h-[92dvh] w-full max-w-lg"}>
        {docId ? <GuiaEditor key={docId} docId={docId} patientName={patientName} guard={guard} onOpenDoc={setDocId} />
          : <Chooser patientId={patientId} models={models} onOpen={setDocId} />}
      </DialogContent>
    </Dialog>
  );
}

function Chooser({ patientId, models, onOpen }: { patientId: string; models: Array<{ model_key: string; name: string }>; onOpen: (id: string) => void }) {
  const [modelKey, setModelKey] = useState(models[0]?.model_key ?? "");
  const [error, setError] = useState<string | null>(null);
  const list = useGuideDocs(patientId);
  const { generate } = useGuideMutations(patientId);
  const run = () => {
    setError(null);
    generate.mutate(modelKey, { onSuccess: (r) => onOpen(r.doc_id), onError: (e) => setError(guideErrorMessage(e)) });
  };
  return (
    <>
      <DialogHeader>
        <DialogTitle>Gerar documento com VertexAI</DialogTitle>
        <DialogDescription>A VertexAI monta o rascunho a partir do prontuário. Você revisa, edita e aprova antes de qualquer envio. Nome, CPF, telefone, endereço, e-mail e data de nascimento não vão para a IA.</DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <fieldset className="space-y-2" disabled={generate.isPending}>
          <legend className="text-sm font-medium">Documento</legend>
          {models.map((m) => (
            <label key={m.model_key} className="flex items-center gap-2 rounded-md border p-3 text-sm">
              <input type="radio" name="guia-modelo" value={m.model_key} checked={modelKey === m.model_key} onChange={() => setModelKey(m.model_key)} />
              <FileText className="h-4 w-4" aria-hidden /> {m.name}
            </label>
          ))}
        </fieldset>
        {generate.isPending ? (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground" data-testid="guia-progresso"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Lendo o prontuário e montando o rascunho. Leva alguns segundos.</p>
        ) : null}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        {(list.data ?? []).length > 0 ? (
          <section aria-label="Documentos já gerados" className="space-y-2">
            <h3 className="text-sm font-semibold">Já gerados para este paciente</h3>
            <ul className="space-y-1.5">
              {(list.data ?? []).map((d) => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
                  <span className="min-w-0">Versão {d.version} <Badge tone={d.status === "aprovado" ? "success" : "muted"}>{STATUS[d.status]}</Badge>
                    {d.mode === "demo" ? <Badge tone="outline" className="ml-1">demonstração</Badge> : null}
                    <span className="block text-xs text-muted-foreground">{new Date(d.generated_at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}{d.generated_by_name ? ` por ${d.generated_by_name}` : ""}{d.approved_by_name ? `; aprovado por ${d.approved_by_name}` : ""}</span>
                  </span>
                  <Button size="sm" variant="outline" onClick={() => onOpen(d.id)}>Abrir</Button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </DialogBody>
      <DialogFooter>
        <Button onClick={run} disabled={!modelKey || generate.isPending}>
          {generate.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Sparkles className="h-4 w-4" aria-hidden />} Gerar
        </Button>
      </DialogFooter>
    </>
  );
}
