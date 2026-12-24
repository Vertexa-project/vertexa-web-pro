// Agenda › Locais: liga e desliga a página pública de agendamento, edita o endereço (slug) e copia o link. Só admin e gestor editam; a Recepção vê o link.
import { useEffect, useState } from "react";
import { Copy, Globe } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePublicPageAdmin, usePublicPageAdminSave } from "@/hooks/usePublicBooking";
import { cleanSlugInput, isValidSlug, publicLink, publicPageAdminErrorText } from "@/lib/domain/publicBooking";

export function PublicPageCard({ clinicId }: { clinicId: string }) {
  const q = usePublicPageAdmin(clinicId);
  const save = usePublicPageAdminSave(clinicId);
  const d = q.data;
  const [enabled, setEnabled] = useState(false);
  const [slug, setSlug] = useState("");
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  useEffect(() => { if (d) { setEnabled(d.enabled); setSlug(d.slug ?? d.suggested_slug ?? ""); } }, [d]);
  if (!d) return null;
  const saved = d.slug;
  const link = saved ? publicLink(window.location.origin, saved) : null;
  const slugOk = isValidSlug(slug);
  // sem endereço a página não tem onde abrir; em branco só passa desligada e nunca usada
  const missing = slug === "" && (enabled || Boolean(d.slug));
  const dirty = enabled !== d.enabled || slug !== (d.slug ?? "");
  const empty = d.online_services === 0 || d.online_locations === 0;

  async function copy() {
    if (!link) return;
    try { await navigator.clipboard.writeText(link); setMsg({ kind: "ok", text: "Link copiado." }); }
    catch { setMsg({ kind: "error", text: "Não foi possível copiar. Selecione o link e copie." }); }
  }
  function submit() {
    setMsg(null);
    save.mutate({ enabled, slug: slug || null }, { onSuccess: () => setMsg({ kind: "ok", text: enabled ? "Página pública ligada." : "Página pública salva (desligada)." }), onError: (e) => setMsg({ kind: "error", text: publicPageAdminErrorText(e) }) });
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><Globe className="h-4 w-4" aria-hidden />Página pública de agendamento</CardTitle>
        <CardDescription>Um link para o Instagram, o Google e o site: quem ainda não é paciente escolhe o local, o serviço e um horário livre e deixa os dados. A consulta aparece na Agenda como “Agendado pela página”. Nasce desligada.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {d.can_edit ? (
          <>
            <label className="flex items-center gap-2 text-sm text-foreground"><input type="checkbox" className="h-4 w-4 accent-primary" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />Página pública ligada</label>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="pp-slug">Endereço da página</Label>
              <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <span className="shrink-0">{window.location.host}/agendar/</span>
                <Input id="pp-slug" className="min-w-0 flex-1 basis-40" value={slug} maxLength={60} aria-invalid={missing || (slug !== "" && !slugOk)} onChange={(e) => setSlug(cleanSlugInput(e.target.value))} />
              </div>
              {missing ? <p role="alert" className="text-xs font-medium text-destructive">Escreva o endereço da página para salvar.{saved ? ` O atual é ${saved}.` : ""}</p> : slug !== "" && !slugOk ? <p role="alert" className="text-xs font-medium text-destructive">Use de 3 a 60 letras minúsculas, números e hífens.</p> : <p className="text-xs text-muted-foreground">Só letras minúsculas, números e hífens. Trocar o endereço invalida o link antigo.</p>}
            </div>
          </>
        ) : <p className="text-sm text-muted-foreground">Só o administrador ou o gestor ligam ou desligam a página. {d.enabled ? "Ela está ligada." : "Ela está desligada."}</p>}
        {d.enabled && empty ? <p className="text-sm text-diet" role="status">Atenção: a página está ligada, mas não mostra horários porque falta liberar {d.online_services === 0 ? "ao menos um serviço (Configurações › Agenda online)" : "ao menos um local para marcação online (tabela acima)"}.</p> : null}
        {link ? (
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="pp-link">Link para divulgar</Label>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Input id="pp-link" readOnly className="min-w-0 flex-1 basis-56" value={link} onFocus={(e) => e.currentTarget.select()} />
              <Button type="button" variant="outline" onClick={() => void copy()}><Copy aria-hidden /> Copiar link</Button>
            </div>
            {!d.enabled ? <p className="text-xs text-muted-foreground">Enquanto estiver desligada, quem abrir o link vê “indisponível”.</p> : null}
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          {d.can_edit ? <Button onClick={submit} disabled={save.isPending || !dirty || missing || (slug !== "" && !slugOk)}>{save.isPending ? "Salvando…" : "Salvar"}</Button> : null}
          {msg ? <p role={msg.kind === "error" ? "alert" : "status"} className={msg.kind === "error" ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>{msg.text}</p> : null}
        </div>
      </CardContent>
    </Card>
  );
}
