// Dados da clínica que saem na capa dos documentos e na última página das cartilhas (#3428 C25). Nada vem preenchido com dado de outra clínica.
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useBookletProfile, useClinicLibraryMutations } from "@/hooks/useClinicLibrary";
import { BOOKLET_FIELDS, type BookletField, type BookletProfile } from "@/lib/api/clinicLibrary";
import { validReviewLink } from "@/lib/promo/promo";

const FIELD: Record<BookletField, { label: string; max: number; placeholder?: string }> = {
  professional: { label: "Profissional responsável", max: 160 },
  registry: { label: "Registro", max: 160, placeholder: "CRM-UF 0000 · RQE 0000" },
  specialties: { label: "Especialidades", max: 160 },
  contact: { label: "Telefone e endereço", max: 240 },
  site: { label: "Site", max: 160 },
  instagram: { label: "Instagram", max: 80, placeholder: "@clinica" },
  qr_link: { label: "Link do QR (opcional)", max: 200, placeholder: "https://" },
  qr_caption: { label: "Texto do QR", max: 120 },
};

export function BookletProfileCard({ clinicId, canEdit }: { clinicId: string; canEdit: boolean }) {
  const q = useBookletProfile(clinicId);
  const save = useClinicLibraryMutations(clinicId).profile;
  const [draft, setDraft] = useState<Partial<BookletProfile>>({});
  const [msg, setMsg] = useState<{ error: boolean; text: string } | null>(null);
  const value = (f: BookletField) => (draft[f] !== undefined ? draft[f] : q.data?.[f]) ?? "";
  const badLink = value("qr_link").trim() !== "" && !validReviewLink(value("qr_link"));
  const submit = () => {
    setMsg(null);
    save.mutate(Object.fromEntries(BOOKLET_FIELDS.map((f) => [f, value(f).trim() || null])) as BookletProfile, {
      onSuccess: () => { setDraft({}); setMsg({ error: false, text: "Dados salvos." }); },
      onError: () => setMsg({ error: true, text: "Não foi possível salvar. Tente de novo." }),
    });
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Dados que saem nos documentos</CardTitle>
        <CardDescription>Aparecem na capa dos documentos e na última página das cartilhas, com o logo e a cor da clínica. Campo em branco não aparece.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          {BOOKLET_FIELDS.map((f) => (
            <div key={f} className="space-y-1.5">
              <Label htmlFor={`bk-${f}`}>{FIELD[f].label}</Label>
              <Input id={`bk-${f}`} value={value(f)} maxLength={FIELD[f].max} placeholder={FIELD[f].placeholder} disabled={!canEdit || q.isLoading || q.isError} onChange={(e) => { setMsg(null); setDraft((d) => ({ ...d, [f]: e.target.value })); }} />
              {f === "qr_link" && badLink ? <p role="alert" className="text-xs font-medium text-destructive">O link precisa começar com https://.</p> : null}
            </div>
          ))}
        </div>
        {q.isError ? <p role="alert" className="text-sm text-destructive">Não foi possível carregar os dados. Recarregue a página.</p> : null}
        <div className="flex flex-wrap items-center gap-3">
          {canEdit ? <Button type="button" onClick={submit} disabled={Object.keys(draft).length === 0 || badLink || save.isPending || !q.isSuccess}>{save.isPending ? "Salvando…" : "Salvar"}</Button> : <p className="text-sm text-muted-foreground">Só o administrador ou o gestor muda estes dados.</p>}
          {msg ? <p role={msg.error ? "alert" : "status"} className={msg.error ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>{msg.text}</p> : null}
        </div>
      </CardContent>
    </Card>
  );
}
