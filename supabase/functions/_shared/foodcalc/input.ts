// Validação da entrada da função vertexa-food-calc (pura, testada).
import type { CalcItemIn } from "./calc.ts";

export const MAX_ITEMS = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type CalcRequest =
  | { ok: true; action: "calc"; items: CalcItemIn[]; band: boolean }
  | { ok: true; action: "search"; q: string; limit: number }
  | { ok: false; error: "invalid_request" | "too_many_items" };

export function parseCalcRequest(body: Record<string, unknown>): CalcRequest {
  if (body.action === "search") {
    const q = typeof body.q === "string" ? body.q.trim().slice(0, 80) : "";
    if (!q) return { ok: false, error: "invalid_request" };
    const limit = typeof body.limit === "number" && Number.isFinite(body.limit) ? Math.min(Math.max(Math.trunc(body.limit), 1), 50) : 20;
    return { ok: true, action: "search", q, limit };
  }
  if (body.action !== "calc" || !Array.isArray(body.items) || body.items.length === 0) return { ok: false, error: "invalid_request" };
  if (body.items.length > MAX_ITEMS) return { ok: false, error: "too_many_items" };
  const items: CalcItemIn[] = [];
  for (const x of body.items) {
    const o = (x ?? {}) as Record<string, unknown>;
    const name = typeof o.name === "string" ? o.name.trim().slice(0, 120) : "";
    const qty = o.qty == null ? null : typeof o.qty === "number" && Number.isFinite(o.qty) && o.qty >= 0 && o.qty <= 100000 ? o.qty : undefined;
    const unit = o.unit == null ? null : typeof o.unit === "string" ? o.unit.trim().slice(0, 30) : undefined;
    const foodId = o.food_id == null ? null : typeof o.food_id === "string" && UUID.test(o.food_id) ? o.food_id : undefined;
    if (!name || qty === undefined || unit === undefined || foodId === undefined) return { ok: false, error: "invalid_request" };
    items.push({ name, qty, unit: unit || null, food_id: foodId });
  }
  return { ok: true, action: "calc", items, band: body.band === true };
}
