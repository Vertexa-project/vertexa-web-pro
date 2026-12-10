// Telefone do WhatsApp: a mesma pessoa pode chegar como 5541999998888 ou 554199998888 (a Meta às vezes omite o 9 do celular).
// Espelha private.wa_phone_key do banco (20261210120000): um lead por telefone-chave dentro da clínica.

export function onlyDigits(v: string | null | undefined): string {
  return String(v ?? "").replace(/\D/g, "");
}

/** Chave só com dígitos, sem 55, com o 9 do celular (DDD + 9 + 8). Outros formatos voltam como vieram (sem 55 só se for BR de 12/13). */
export function phoneKey(v: string | null | undefined): string | null {
  const d = onlyDigits(v);
  if (!d) return null;
  const n = (d.length === 12 || d.length === 13) && d.startsWith("55") ? d.slice(2) : d;
  if (n.length === 10 && "6789".includes(n[2])) return n.slice(0, 2) + "9" + n.slice(2);
  return n;
}

/** Exibição amigável: +55 41 99999-8888. Número fora do padrão BR volta com +. */
export function formatPhone(v: string | null | undefined): string {
  const d = onlyDigits(v);
  if (!d) return "";
  const key = phoneKey(d);
  if (key && key.length === 11 && (d.startsWith("55") || d.length <= 11)) return `+55 ${key.slice(0, 2)} ${key.slice(2, 7)}-${key.slice(7)}`;
  if (key && key.length === 10) return `+55 ${key.slice(0, 2)} ${key.slice(2, 6)}-${key.slice(6)}`;
  return `+${d}`;
}
