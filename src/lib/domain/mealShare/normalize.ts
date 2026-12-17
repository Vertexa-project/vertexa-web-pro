// Normalização de nome (sem acento, minúsculo): a MESMA regra de private.food_norm no banco.
const FROM = "áàâãäéèêëíìîïóòôõöúùûüçñ";
const TO = "aaaaaeeeeiiiiooooouuuucn";

export function normalizeName(s: string | null | undefined): string {
  let out = "";
  for (const ch of (s ?? "").toLowerCase()) {
    const i = FROM.indexOf(ch);
    out += i >= 0 ? TO[i] : ch;
  }
  return out.replace(/\s+/g, " ").trim();
}

/** Minúsculo sem acento, MESMO tamanho do texto (posição a posição), para cortar o texto original pelos índices do normalizado. */
export function foldChars(s: string): string {
  let out = "";
  for (const ch of s) {
    const l = ch.toLowerCase();
    const i = FROM.indexOf(l);
    out += i >= 0 ? TO[i] : l.length === 1 ? l : ch;
  }
  return out;
}
