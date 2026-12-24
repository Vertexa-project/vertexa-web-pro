// Exportar e compartilhar o PDF do plano (Quadro #3181): navigator.share com o arquivo quando o aparelho aceita;
// senão baixa o PDF e abre o WhatsApp (wa.me) com uma mensagem curta para anexar o arquivo.
import { whatsappLink } from "@/lib/api/helpAdmin";
import type { ExportChannel } from "@/lib/api/mealShare";

export interface ShareEnv {
  nav: Pick<Navigator, "canShare" | "share"> | undefined;
  download: (blob: Blob, fileName: string) => void;
  open: (url: string) => void;
}

export function browserShareEnv(): ShareEnv {
  return {
    nav: typeof navigator === "undefined" ? undefined : navigator,
    download: (blob, fileName) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
    open: (url) => {
      window.open(url, "_blank", "noopener,noreferrer");
    },
  };
}

export function mealShareFileName(patientName: string): string {
  const slug = patientName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `plano-alimentar${slug ? `-${slug}` : ""}.pdf`;
}

export function whatsappMessage(patientName: string): string {
  const first = patientName.trim().split(/\s+/)[0];
  return `${first ? `Olá, ${first}! ` : "Olá! "}Segue o seu plano alimentar em PDF. Anexe o arquivo baixado a esta conversa.`;
}

/** Link do WhatsApp com a mensagem; sem telefone válido, abre o WhatsApp para escolher o contato. */
export function whatsappUrl(phone: string | null | undefined, message: string): string {
  const base = phone ? whatsappLink(phone) : null;
  return `${base ?? "https://wa.me/"}?text=${encodeURIComponent(message)}`;
}

export type ShareResult = { channel: ExportChannel; via: "share" | "download" | "whatsapp"; cancelled?: false } | { cancelled: true };

/** Só baixar. */
export function downloadPdf(blob: Blob, fileName: string, env: ShareEnv = browserShareEnv()): ShareResult {
  env.download(blob, fileName);
  return { channel: "download", via: "download" };
}

/** Compartilhar no WhatsApp: folha de compartilhar do aparelho com o arquivo; senão baixa e abre o wa.me. */
export async function shareOnWhatsapp(blob: Blob, fileName: string, o: { patientName: string; phone?: string | null; message?: string; title?: string }, env: ShareEnv = browserShareEnv()): Promise<ShareResult> {
  const file = new File([blob], fileName, { type: "application/pdf" });
  const text = o.message ?? whatsappMessage(o.patientName);
  if (env.nav?.canShare?.({ files: [file] })) {
    try {
      await env.nav.share({ files: [file], title: o.title ?? "Plano alimentar", text });
      return { channel: "share", via: "share" };
    } catch (e) {
      if ((e as { name?: string } | null)?.name === "AbortError") return { cancelled: true };
      // falha da folha de compartilhar: cai no caminho de baixar + wa.me
    }
  }
  env.download(blob, fileName);
  env.open(whatsappUrl(o.phone, text));
  return { channel: "whatsapp", via: "whatsapp" };
}

/** E-mail do próprio aparelho: folha de compartilhar com o arquivo; senão baixa o PDF e abre um e-mail pronto para anexar. O sistema não envia nada. */
export async function shareByEmail(blob: Blob, fileName: string, o: { title: string; message: string }, env: ShareEnv = browserShareEnv()): Promise<ShareResult> {
  const file = new File([blob], fileName, { type: "application/pdf" });
  if (env.nav?.canShare?.({ files: [file] })) {
    try { await env.nav.share({ files: [file], title: o.title, text: o.message }); return { channel: "share", via: "share" }; }
    catch (e) { if ((e as { name?: string } | null)?.name === "AbortError") return { cancelled: true }; }
  }
  env.download(blob, fileName);
  env.open(`mailto:?subject=${encodeURIComponent(o.title)}&body=${encodeURIComponent(o.message)}`);
  return { channel: "download", via: "download" };
}
