// Agenda › Locais: material de divulgação com a marca da clínica e o QR (cartaz, cartão, imagens, TV) e o código para o site (#3428 C24).
import { useEffect, useRef, useState } from "react";
import { Copy, Download, Megaphone } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useBookletProfile } from "@/hooks/useClinicLibrary";
import { useClinicBrand } from "@/hooks/useClinicBrand";
import { useMessageConfig } from "@/hooks/useAgendaMessages";
import { usePublicPageAdmin } from "@/hooks/usePublicBooking";
import { publicLink } from "@/lib/domain/publicBooking";
import { downloadBlob } from "@/lib/domain/tableExport";
import { drawPromo } from "@/lib/promo/draw";
import { PROMO_FORMATS, PROMO_TEXT, promoFileName, siteButton, siteFrame, validPromoName, validPromoRegistry, validReviewLink, type PromoFormat, type PromoPurpose } from "@/lib/promo/promo";

const FALLBACK = "#FF4D1F";
type Loaded = { el: HTMLImageElement; w: number; h: number };

/** Logo com permissão de leitura (CORS), senão o navegador não deixa baixar o desenho. */
function useLogo(url: string | null | undefined): { logo: Loaded | null; ready: boolean } {
  const [state, setState] = useState<{ url: string; logo: Loaded | null } | null>(null);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    const el = new Image();
    el.crossOrigin = "anonymous";
    el.onload = () => { if (alive) setState({ url, logo: { el, w: el.naturalWidth, h: el.naturalHeight } }); };
    el.onerror = () => { if (alive) setState({ url, logo: null }); };
    el.src = url;
    return () => { alive = false; };
  }, [url]);
  return url ? { logo: state?.url === url ? state.logo : null, ready: state?.url === url } : { logo: null, ready: true };
}

/** O campo para de aceitar letra no limite: sem aviso, parece que o material cortou o texto. */
function LimitHint({ value, max }: { value: string; max: number }) {
  const full = value.length >= max;
  return <p role={full ? "status" : undefined} className={full ? "text-xs font-medium text-destructive" : "text-xs text-muted-foreground"}>{full ? `Chegou ao limite de ${max} letras: confira se a frase ficou inteira.` : `${value.length} de ${max} letras`}</p>;
}

export function PromoKitCard({ clinicId }: { clinicId: string }) {
  const page = usePublicPageAdmin(clinicId).data;
  const brandQ = useClinicBrand();
  const brand = brandQ.data?.clinicId === clinicId ? brandQ.data : null;
  const savedReview = useMessageConfig(clinicId).data?.settings?.review_url ?? "";
  const { logo, ready } = useLogo(brand?.logoUrl);
  const [purpose, setPurpose] = useState<PromoPurpose>("agendar");
  const [format, setFormat] = useState<PromoFormat>("cartaz");
  const [title, setTitle] = useState(PROMO_TEXT.agendar.title);
  const [body, setBody] = useState(PROMO_TEXT.agendar.body);
  const booklet = useBookletProfile(clinicId).data;
  const [typedName, setName] = useState<string | null>(null);
  const [typedRegistry, setRegistry] = useState<string | null>(null);
  const [review, setReview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ error: boolean; text: string } | null>(null);
  const preview = useRef<HTMLCanvasElement>(null);

  const booking = page?.slug ? publicLink(window.location.origin, page.slug) : null;
  const reviewLink = (review ?? savedReview).trim();
  const link = purpose === "agendar" ? booking : validReviewLink(reviewLink) ? reviewLink : null;
  const color = brand?.color ?? FALLBACK;
  const clinicName = brand?.name ?? page?.clinic_name ?? "";
  const info = PROMO_FORMATS[format];
  // nome e registro já cadastrados em Cartilhas e documentos; a pessoa pode trocar
  const proName = typedName ?? booklet?.professional ?? "";
  const registry = typedRegistry ?? booklet?.registry ?? "";
  const proLine = [proName.trim(), registry.trim()].filter(Boolean).join(" · ");
  // o CFM exige nome e registro na peça; o QR sozinho não é peça
  const badName = !validPromoName(proName);
  const badRegistry = !validPromoRegistry(registry);
  const proMissing = format !== "qr" && (badName || badRegistry);

  useEffect(() => {
    if (!link || !ready || !preview.current) return;
    drawPromo(preview.current, format, { clinicName, color, title, body, proLine, link, logo: logo?.el ?? null, logoSize: logo });
  }, [link, ready, format, clinicName, color, title, body, proLine, logo]);

  if (!page) return null;

  function pickPurpose(p: PromoPurpose) {
    // o texto que a pessoa mudou não é trocado
    if (title === PROMO_TEXT[purpose].title) setTitle(PROMO_TEXT[p].title);
    if (body === PROMO_TEXT[purpose].body) setBody(PROMO_TEXT[p].body);
    setPurpose(p); setMsg(null);
  }
  async function download() {
    const canvas = preview.current;
    if (!canvas || !link || proMissing) return;
    setBusy(true); setMsg(null);
    try {
      const name = promoFileName(purpose, format);
      if (info.pdf) {
        const { promoPdf } = await import("@/lib/pdf/promoPdf");
        downloadBlob(await promoPdf(canvas.toDataURL("image/png"), info.pdf, title), name, "application/pdf");
      } else {
        const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/png"));
        if (!blob) throw new Error("PROMO_BLOB");
        downloadBlob(blob, name, "image/png");
      }
      setMsg({ error: false, text: "Arquivo baixado." });
    } catch {
      setMsg({ error: true, text: "Não foi possível gerar o arquivo. Tente de novo." });
    } finally { setBusy(false); }
  }
  async function copy(text: string, done: string) {
    try { await navigator.clipboard.writeText(text); setMsg({ error: false, text: done }); }
    catch { setMsg({ error: true, text: "O navegador não deixou copiar." }); }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><Megaphone className="h-4 w-4" aria-hidden />Material de divulgação</CardTitle>
        <CardDescription>Cartaz, cartão, imagens e quadro para a TV com a marca da clínica e o QR. O paciente aponta a câmera e cai no lugar certo.</CardDescription>
      </CardHeader>
      <CardContent className="grid min-w-0 gap-5 lg:grid-cols-2">
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Para que é o material">
            <Button type="button" size="sm" variant={purpose === "agendar" ? "default" : "outline"} aria-pressed={purpose === "agendar"} onClick={() => pickPurpose("agendar")}>Agendar consulta</Button>
            <Button type="button" size="sm" variant={purpose === "avaliar" ? "default" : "outline"} aria-pressed={purpose === "avaliar"} onClick={() => pickPurpose("avaliar")}>Pedir avaliação</Button>
          </div>
          {purpose === "avaliar" ? (
            <div className="space-y-1.5">
              <Label htmlFor="promo-review">Link de avaliação</Label>
              <Input id="promo-review" type="url" inputMode="url" maxLength={200} placeholder="https://" value={review ?? savedReview} onChange={(e) => setReview(e.target.value)} />
              <p className={reviewLink && !validReviewLink(reviewLink) ? "text-xs font-medium text-destructive" : "text-xs text-muted-foreground"} role={reviewLink && !validReviewLink(reviewLink) ? "alert" : undefined}>
                {reviewLink && !validReviewLink(reviewLink) ? "O link precisa começar com https:// e ter até 200 letras." : "O link do Google ou da página da clínica. Vem de Agenda › Mensagens, quando já cadastrado."}
              </p>
            </div>
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="promo-format">Formato</Label>
            <Select value={format} onValueChange={(v) => { setFormat(v as PromoFormat); setMsg(null); }}>
              <SelectTrigger id="promo-format" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{(Object.keys(PROMO_FORMATS) as PromoFormat[]).map((f) => <SelectItem key={f} value={f}>{PROMO_FORMATS[f].label}</SelectItem>)}</SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{info.hint}</p>
          </div>
          {format !== "qr" ? (
            <>
              <div className="space-y-1.5"><Label htmlFor="promo-title">Chamada</Label><Input id="promo-title" maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} /><LimitHint value={title} max={60} /></div>
              <div className="space-y-1.5"><Label htmlFor="promo-body">Texto</Label><Input id="promo-body" maxLength={140} value={body} onChange={(e) => setBody(e.target.value)} /><LimitHint value={body} max={140} /></div>
              <div className="space-y-1.5">
                <Label htmlFor="promo-pro">Profissional responsável</Label>
                <Input id="promo-pro" maxLength={80} placeholder="Nome de quem responde pelo material" aria-invalid={badName} value={proName} onChange={(e) => setName(e.target.value)} />
                {badName ? <p role="alert" className="text-xs font-medium text-destructive">Escreva o nome do profissional, sem número nem sigla (CRM, RQE), para baixar. O registro vai no campo de baixo.</p> : null}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="promo-registry">Registro</Label>
                <Input id="promo-registry" maxLength={60} placeholder="CRM-UF 0000 · RQE 0000" aria-invalid={badRegistry} value={registry} onChange={(e) => setRegistry(e.target.value)} />
                {badRegistry ? <p role="alert" className="text-xs font-medium text-destructive">Escreva o conselho e o número (ex.: CRM-UF 0000) para baixar.</p> : null}
                {badName || badRegistry ? <p className="text-xs text-muted-foreground">Para vir preenchido, salve em Configurações › Cartilhas e documentos.</p> : null}
                <p className="text-xs text-muted-foreground">O CFM pede nome e CRM no material, e o RQE quando citar especialidade. Não use promessa de resultado, preço promocional nem depoimento de paciente.</p>
              </div>
            </>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" onClick={() => void download()} disabled={!link || !ready || busy || proMissing}><Download aria-hidden /> {busy ? "Gerando…" : "Baixar"}</Button>
            {msg ? <p role={msg.error ? "alert" : "status"} className={msg.error ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>{msg.text}</p> : null}
          </div>
          {booking ? (
            <div className="space-y-2 border-t pt-4">
              <p className="text-sm font-medium text-foreground">Para o site da clínica</p>
              <p className="text-xs text-muted-foreground">Copie e mande para quem cuida do site: o botão abre a página; a agenda aparece dentro do site.</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => void copy(siteButton(booking, color), "Código do botão copiado.")}><Copy aria-hidden /> Copiar botão</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => void copy(siteFrame(booking, clinicName), "Código da agenda copiado.")}><Copy aria-hidden /> Copiar agenda</Button>
              </div>
            </div>
          ) : null}
        </div>
        <div className="min-w-0 space-y-2">
          <p className="text-sm font-medium text-foreground">Prévia</p>
          {link ? (
            <canvas ref={preview} role="img" aria-label={`Prévia: ${info.label}, com QR para ${link}`} className="mx-auto h-auto max-h-[32rem] w-auto max-w-full rounded-md border bg-white" />
          ) : <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">{purpose === "agendar" ? "Salve o endereço da página pública, no cartão acima, para o QR ter para onde levar." : "Escreva o link de avaliação para ver a prévia."}</p>}
          {purpose === "agendar" && booking && !page.enabled ? <p role="status" className="text-xs text-muted-foreground">A página pública está desligada: quem ler o QR vê “indisponível”. Ligue antes de divulgar.</p> : null}
        </div>
      </CardContent>
    </Card>
  );
}
