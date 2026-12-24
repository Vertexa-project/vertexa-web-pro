// Ficha › Documentos: enviar ao paciente um documento da biblioteca, com a marca da clínica (#3428 C25). App, WhatsApp, e-mail ou impressão.
import { useEffect, useState } from "react";
import { Download, Library, Mail, MessageCircle, Smartphone } from "lucide-react";
import { Link } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useBookletProfile, useLibraryDocs } from "@/hooks/useClinicLibrary";
import { useSendPdf } from "@/hooks/useDeliveries";
import { LIBRARY_CATEGORY } from "@/lib/api/clinicLibrary";
import { sendErrorMessage } from "@/lib/domain/deliveries";
import { downloadPdf, shareByEmail, shareOnWhatsapp } from "@/lib/mealShare/shareFile";

type Way = "app" | "whatsapp" | "email" | "download";

export function SendLibraryDocDialog({ patientId, patientName, clinicId, professionalId }: { patientId: string; patientName: string; clinicId: string; professionalId: string }) {
  const [open, setOpen] = useState(false);
  const docs = useLibraryDocs(open ? clinicId : null);
  const profile = useBookletProfile(open ? clinicId : null);
  const send = useSendPdf(patientId);
  const [id, setId] = useState("");
  const [busy, setBusy] = useState<Way | null>(null);
  const [msg, setMsg] = useState<{ error: boolean; text: string } | null>(null);
  const doc = docs.data?.find((d) => d.id === id);
  const booklet = profile.data ?? null;
  const profileReady = profile.isSuccess;
  useEffect(() => { if (open) void import("@/lib/pdf/generateLibraryDocPdf").then((m) => m.warmLibraryPdf()).catch(() => undefined); }, [open]);
  // escolheu: já monta o arquivo, para o envio não esperar por isso
  useEffect(() => { if (doc && profileReady) void import("@/lib/pdf/generateLibraryDocPdf").then((m) => m.buildLibraryDocPdf(doc, booklet)).catch(() => undefined); }, [doc, booklet, profileReady]);
  const first = patientName.trim().split(/\s+/)[0];

  async function go(way: Way) {
    if (!doc) return;
    setBusy(way); setMsg(null);
    try {
      const { buildLibraryDocPdf } = await import("@/lib/pdf/generateLibraryDocPdf");
      const blob = await buildLibraryDocPdf(doc, booklet);
      const fileName = `${doc.title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "documento"}.pdf`;
      if (way === "app") {
        try {
          await send.mutateAsync({ patientId, professionalId, blob, fileName, kind: "documento", title: doc.title });
          setMsg({ error: false, text: "Enviado. Está em Documentos, no app do paciente." });
        } catch (e) { setMsg({ error: true, text: sendErrorMessage(e, "documento") }); }
      } else if (way === "download") { downloadPdf(blob, fileName); setMsg({ error: false, text: "PDF baixado. É só abrir e imprimir." }); }
      else {
        const o = { patientName, title: doc.title, message: `${first ? `Olá, ${first}! ` : "Olá! "}Segue o documento “${doc.title}”.` };
        const r = way === "whatsapp" ? await shareOnWhatsapp(blob, fileName, o) : await shareByEmail(blob, fileName, o);
        setMsg({ error: false, text: r.cancelled ? "Compartilhamento cancelado." : r.via === "share" ? "PDF aberto no compartilhamento do aparelho." : `PDF baixado. Anexe o arquivo ${way === "whatsapp" ? "à conversa do WhatsApp" : "ao e-mail que abriu"}.` });
      }
    } catch { setMsg({ error: true, text: "Não foi possível montar o documento. Tente de novo." }); }
    setBusy(null);
  }
  const WAYS: Array<[Way, string, typeof Mail]> = [["app", "Enviar ao app", Smartphone], ["whatsapp", "WhatsApp", MessageCircle], ["email", "E-mail", Mail], ["download", "Baixar para imprimir", Download]];
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); setMsg(null); if (!o) setId(""); }}>
      <DialogTrigger asChild><Button type="button" size="sm" variant="outline"><Library aria-hidden /> Da biblioteca</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Enviar documento da biblioteca</DialogTitle><DialogDescription>Sai com a marca da clínica para {patientName || "o paciente"}.</DialogDescription></DialogHeader>
        <DialogBody className="space-y-4 pb-6">
          {docs.isError ? <p role="alert" className="text-sm text-destructive">Não foi possível carregar a biblioteca.</p> : docs.data?.length === 0 ? <p className="text-sm text-muted-foreground">A biblioteca está vazia. <Link className="underline" to="/configuracoes/cartilhas">Subir documentos</Link></p> : (
            <div className="space-y-1.5"><Label htmlFor="lib-doc">Documento</Label>
              <Select value={id} onValueChange={(v) => { setId(v); setMsg(null); }}><SelectTrigger id="lib-doc" className="w-full" disabled={!docs.data}><SelectValue placeholder={docs.data ? "Escolha" : "Carregando…"} /></SelectTrigger><SelectContent>{(docs.data ?? []).map((d) => <SelectItem key={d.id} value={d.id}>{d.title} · {LIBRARY_CATEGORY[d.category]}</SelectItem>)}</SelectContent></Select></div>
          )}
          <div className="grid gap-2 sm:grid-cols-2">
            {WAYS.map(([w, label, Icon]) => <Button key={w} type="button" variant={w === "app" ? "default" : "outline"} disabled={!doc || busy !== null || !profile.isSuccess} onClick={() => void go(w)}><Icon aria-hidden /> {busy === w ? "Montando…" : label}</Button>)}
          </div>
          {msg ? <p role={msg.error ? "alert" : "status"} className={msg.error ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>{msg.text}</p> : null}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
