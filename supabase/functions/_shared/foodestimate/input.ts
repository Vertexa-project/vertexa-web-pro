// Validação da entrada da função vertexa-food-estimate (pura, testada).
import { MAX_TEXT } from "./types.ts";

/** ~4,5 MB de imagem em base64 (a foto comprimida a 1280 px tem ~200-400 KB). */
export const MAX_INLINE_B64 = 6_000_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ParsedInput = { ok: true; text: string; photoPath: string | null; mealId: string | null; photoInline: string | null } | { ok: false; error: "invalid_request" | "empty" | "invalid_meal" | "text_too_long" | "invalid_path" };

/** A foto tem que estar na pasta do próprio paciente do bucket privado (a RLS do Storage confere de novo ao baixar). */
export function parseInput(body: Record<string, unknown>, patientId: string): ParsedInput {
  if (body.action !== "estimate") return { ok: false, error: "invalid_request" };
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (text.length > MAX_TEXT) return { ok: false, error: "text_too_long" };
  const path = typeof body.photo_path === "string" && body.photo_path ? body.photo_path : null;
  if (path && !new RegExp(`^${patientId}/[A-Za-z0-9._-]{1,80}$`, "i").test(path)) return { ok: false, error: "invalid_path" };
  // Foto também pode vir junto no pedido (base64, já comprimida pelo app): o app envia ao bucket ao mesmo tempo, sem esperar o envio terminar.
  const inline = typeof body.photo_base64 === "string" && body.photo_base64 ? body.photo_base64 : null;
  if (inline && (inline.length > MAX_INLINE_B64 || !/^[A-Za-z0-9+/=]+$/.test(inline.slice(0, 200)))) return { ok: false, error: "invalid_path" };
  if (!text && !path && !inline) return { ok: false, error: "empty" };
  // meal_id (opcional): a refeição do plano para a qual o prato é comparado (closest_option)
  const meal = body.meal_id == null || body.meal_id === "" ? null : typeof body.meal_id === "string" && UUID.test(body.meal_id) ? body.meal_id : undefined;
  if (meal === undefined) return { ok: false, error: "invalid_meal" };
  return { ok: true, text, photoPath: path, mealId: meal, photoInline: inline };
}

export function sniffImageMime(b: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
}
