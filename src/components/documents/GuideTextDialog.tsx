// Personalizar o texto da cartilha (#3428 C25): mesma estrutura e referências; salvar cria uma versão marcada, usada nos próximos documentos.
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useClinicLibraryMutations } from "@/hooks/useClinicLibrary";
import type { GuideModelRow } from "@/lib/api/clinicLibrary";
import { setLeaf, textLeaves } from "@/lib/domain/guideText";

export function GuideTextDialog({ clinicId, model, onClose }: { clinicId: string; model: GuideModelRow; onClose: (saved: boolean) => void }) {
  const [sections, setSections] = useState(model.content.secoes);
  const [id, setId] = useState(model.content.secoes[0].id);
  const [error, setError] = useState<string | null>(null);
  const save = useClinicLibraryMutations(clinicId).customize;
  const index = sections.findIndex((s) => s.id === id);
  // o texto aberto é a referência do limite na tela; o banco confere com o original
  const leaves = useMemo(() => textLeaves(sections[index].dados, model.content.secoes[index].dados), [sections, index, model]);
  const dirty = sections !== model.content.secoes;
  const empty = sections.some((s, i) => textLeaves(model.content.secoes[i].dados).length !== textLeaves(s.dados).length || textLeaves(s.dados).some((l) => !l.value.trim()));
  const close = () => { if (!dirty || window.confirm("Há alterações não salvas. Fechar mesmo assim?")) onClose(false); };
  const submit = () => {
    setError(null);
    save.mutate({ modelKey: model.model_key, sections }, {
      onSuccess: () => onClose(true),
      onError: (e) => setError(/GUIDE_TEXT_INVALID/.test((e as { message?: string }).message ?? "") ? "Algum texto ficou longo demais em relação ao original e sairia da página. Encurte e salve de novo." : "Não foi possível salvar. Tente de novo."),
    });
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader><DialogTitle>Personalizar: {model.content.modelo.titulo}</DialogTitle><DialogDescription>O texto novo vale para as próximas cartilhas e sai marcado como personalizado, com a data. As referências não mudam.</DialogDescription></DialogHeader>
        <DialogBody className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="guide-section">Página</Label>
            <Select value={id} onValueChange={setId}>
              <SelectTrigger id="guide-section" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{sections.map((s, i) => <SelectItem key={s.id} value={s.id}>{i + 1}. {s.titulo}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {leaves.map((l, i) => (
            <div key={`${id}${l.path}`} className="space-y-1">
              <Label htmlFor={`guide-leaf-${i}`} className="text-xs text-muted-foreground">Texto {i + 1}</Label>
              <Textarea id={`guide-leaf-${i}`} rows={l.value.length > 90 ? 4 : l.value.length > 38 ? 2 : 1} className="min-h-10" maxLength={l.max} value={l.value}
                onChange={(e) => { const v = e.target.value || " "; setSections((all) => all.map((s, k) => (k === index ? { ...s, dados: setLeaf(s.dados, l.path, v) } : s))); }} />
            </div>
          ))}
        </DialogBody>
        <DialogFooter className="items-center">
          {error || empty ? <p role="alert" className="mr-auto text-sm text-destructive">{error ?? "Há texto em branco."}</p> : null}
          <Button type="button" variant="outline" onClick={close}>Cancelar</Button>
          <Button type="button" onClick={submit} disabled={!dirty || empty || save.isPending}>{save.isPending ? "Salvando…" : "Salvar texto"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
