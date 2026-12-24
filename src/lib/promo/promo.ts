// Divulgação da clínica (Quadro #3428 · C24): textos, formatos e regras dos materiais. Sem promessa de resultado, preço, sorteio nem
// depoimento de paciente (regras de publicidade médica do CFM); a linha do profissional leva nome, CRM e, para especialidade, o RQE.
import type { CSSProperties } from "react";

export type PromoPurpose = "agendar" | "avaliar";
export type PromoFormat = "cartaz" | "cartao" | "quadrada" | "story" | "tv" | "qr";

export interface PromoFormatInfo { label: string; hint: string; w: number; h: number; pdf?: { w: number; h: number } }
const MM = 72 / 25.4;
/** Tamanho do desenho em px; os de papel saem em PDF no tamanho real (300 pontos por polegada). */
export const PROMO_FORMATS: Record<PromoFormat, PromoFormatInfo> = {
  cartaz: { label: "Cartaz A4 (PDF)", hint: "Para imprimir e pôr na recepção.", w: 2480, h: 3508, pdf: { w: 210 * MM, h: 297 * MM } },
  cartao: { label: "Cartão 85 x 55 mm (PDF)", hint: "Tamanho de cartão de visita.", w: 1004, h: 650, pdf: { w: 85 * MM, h: 55 * MM } },
  quadrada: { label: "Imagem quadrada", hint: "Para o feed do Instagram e o Facebook.", w: 1080, h: 1080 },
  story: { label: "Imagem para story", hint: "Para o Instagram e o status do WhatsApp.", w: 1080, h: 1920 },
  tv: { label: "Quadro para a TV", hint: "Para a TV da sala de espera.", w: 1920, h: 1080 },
  qr: { label: "Só o QR", hint: "Para usar em outra arte.", w: 1024, h: 1024 },
};

export const PROMO_TEXT: Record<PromoPurpose, { title: string; body: string }> = {
  agendar: { title: "Agende sua consulta", body: "Aponte a câmera do celular para o código e escolha o melhor horário." },
  avaliar: { title: "Conte como foi sua consulta", body: "Aponte a câmera do celular para o código e deixe sua avaliação." },
};

export interface PromoContent { clinicName: string; color: string; title: string; body: string; proLine: string; link: string; logo: CanvasImageSource | null; logoSize: { w: number; h: number } | null }

export const validReviewLink = (s: string): boolean => /^https:\/\/\S+\.\S+$/.test(s.trim()) && s.trim().length <= 200;
/** Endereço curto de ler: sem https:// e sem a barra final. */
export const shortLink = (s: string): string => s.replace(/^https?:\/\//, "").replace(/\/+$/, "");

/** Preto ou branco, o que lê melhor sobre a cor da clínica. */
export function inkOn(hex: string): "#FFFFFF" | "#111111" {
  const n = parseInt(/^#[0-9a-f]{6}$/i.test(hex) ? hex.slice(1) : "FF4D1F", 16);
  const lum = [n >> 16, (n >> 8) & 255, n & 255].map((c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  const l = 0.2126 * lum[0] + 0.7152 * lum[1] + 0.0722 * lum[2];
  return 1.05 / (l + 0.05) > (l + 0.05) / 0.0556 ? "#FFFFFF" : "#111111";
}

const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Botão para colar no site da clínica: um link comum, sem script. */
export const siteButton = (link: string, color: string): string =>
  `<a href="${attr(link)}" target="_blank" rel="noopener" style="display:inline-block;padding:14px 24px;border-radius:10px;background:${attr(color)};color:${inkOn(color)};font:600 16px system-ui,sans-serif;text-decoration:none">Agendar consulta</a>`;
/** Agenda dentro da página do site. */
export const siteFrame = (link: string, clinic: string): string =>
  `<iframe src="${attr(link)}" title="Agendar consulta em ${attr(clinic)}" loading="lazy" style="width:100%;max-width:640px;height:900px;border:0"></iframe>`;

export const promoFileName = (purpose: PromoPurpose, f: PromoFormat): string => `${purpose === "agendar" ? "agendar-consulta" : "avaliar-clinica"}-${f}.${PROMO_FORMATS[f].pdf ? "pdf" : "png"}`;

/** Cor da clínica nos botões da página pública (as variáveis do tema são "matiz saturação% luz%"). Sem cor válida, fica o tema. */
export function brandVars(hex: string | null | undefined): CSSProperties | undefined {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return undefined;
  const n = parseInt(hex.slice(1), 16), [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((c) => c / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const h = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const hsl = `${Math.round(h * 60)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%`;
  return { "--primary": hsl, "--ring": hsl, "--primary-foreground": inkOn(hex) === "#FFFFFF" ? "0 0% 100%" : "0 0% 7%" } as CSSProperties;
}

// Nome e registro na peça (regra do CFM; os outros conselhos pedem o mesmo). Um campo para cada: num só, "CRM 123" passava por nome.
const COUNCIL = /(?<!\p{L})(CREFITO|CREMERJ|CREMESP|CREMEPE|CREMEB|CREM|CRM|CRN|CRP|CRF|CRO|CREF|CRBM|CRFA|CRESS|COREN)([\s\-/]?(A[CLMP]|BA|CE|DF|ES|GO|M[AGST]|P[ABEIR]|R[JNORS]|S[CEP]|TO))?(?!\p{L})/iu;
/** Nome de pessoa: sem número (é o que pega o registro em qualquer grafia) e sem sigla de conselho. */
export const validPromoName = (v: string): boolean => !/\d/.test(v) && !COUNCIL.test(v) && !/\bRQE\b/i.test(v) && /\p{L}{2,}/u.test(v.trim().replace(/^(dra?|profa?)\b\.?/iu, ""));
export const validPromoRegistry = (v: string): boolean => COUNCIL.test(v) && /\d{3,}/.test(v.replace(/\./g, ""));
