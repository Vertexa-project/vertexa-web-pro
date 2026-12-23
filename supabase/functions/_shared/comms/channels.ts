// Quadro #3428 C11 — escolha do canal, em um lugar só (o C20 reutiliza). Puro (sem Deno/DOM).
// Cascata: app (o conteúdo fica sempre salvo lá) -> WhatsApp da clínica -> e-mail. SMS não entra.
// Fora do app só vai AVISO e LINK: nenhum dado clínico em WhatsApp ou e-mail.
export const AGREEMENTS_CHANNELS = "agreements_channels";
export const PATIENT_APP_LINK = "https://paciente.vertexa.app.br";
/** Modelo que a clínica precisa ter aprovado na Meta para avisar fora da janela de 24 h: {{1}} clínica, {{2}} link. */
export const WHATSAPP_TEMPLATE = { name: "aviso_vertexa", language: "pt_BR" } as const;

export type Channel = "app" | "whatsapp" | "email";
export const CHANNELS: Channel[] = ["app", "whatsapp", "email"];
export const CHANNEL_NAME: Record<Channel, string> = { app: "App", whatsapp: "WhatsApp", email: "E-mail" };

export interface ChannelFacts {
  has_app: boolean;
  has_phone: boolean;
  has_email: boolean;
  accepts_email: boolean;
  email_enabled: boolean;
  whatsapp_connected: boolean;
  /** Quem está na tela pode atender o WhatsApp da clínica (papel e plano). */
  whatsapp_allowed: boolean;
}

export function blockedReason(channel: Channel, f: ChannelFacts): string | null {
  if (channel === "app") return f.has_app ? null : "O paciente ainda não usa o app.";
  if (channel === "whatsapp") {
    if (!f.whatsapp_connected) return "O número de WhatsApp da clínica não está conectado.";
    if (!f.whatsapp_allowed) return "Seu acesso não envia pelo WhatsApp da clínica.";
    return f.has_phone ? null : "O paciente não tem telefone no cadastro.";
  }
  if (!f.email_enabled) return "O envio de e-mail está desligado na clínica.";
  if (!f.has_email) return "O paciente não tem e-mail no cadastro.";
  return f.accepts_email ? null : "O paciente não aceita e-mail.";
}

export interface ChannelPlan {
  channels: Array<{ channel: Channel; reason: string | null }>;
  /** Por onde o paciente fica sabendo; null = por nenhum (só fica salvo no app). */
  notice: Channel | null;
}

export function planChannels(f: ChannelFacts): ChannelPlan {
  const channels = CHANNELS.map((channel) => ({ channel, reason: blockedReason(channel, f) }));
  return { channels, notice: channels.find((c) => !c.reason)?.channel ?? null };
}

export function noticeText(clinicName: string): { subject: string; body: string } {
  const clinic = clinicName.replace(/\s+/g, " ").trim().slice(0, 80) || "sua clínica";
  return { subject: `Aviso da ${clinic}`.slice(0, 160), body: `Olá! Há uma novidade da ${clinic} para você no app: ${PATIENT_APP_LINK}` };
}
