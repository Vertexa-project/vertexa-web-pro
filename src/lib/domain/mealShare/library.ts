// Biblioteca do cliente (Quadro #3181): emoji padrão por refeição e conjunto limitado de emojis do seletor (todos embutidos como Twemoji em public/twemoji).
export const MEAL_EMOJIS: ReadonlyArray<{ nome: string; emoji: string }> = [
  { nome: "Café da manhã", emoji: "☕️" },
  { nome: "Lanche da manhã", emoji: "🍎" },
  { nome: "Almoço", emoji: "🍽️" },
  { nome: "Lanche da tarde", emoji: "🍌" },
  { nome: "Pré-treino", emoji: "⚡️" },
  { nome: "Pós-treino", emoji: "💪" },
  { nome: "Jantar", emoji: "🌙" },
  { nome: "Ceia", emoji: "🫖" },
  { nome: "Extra", emoji: "🥛" },
];

export const DEFAULT_MEAL_EMOJI = "🍽️";
export const DEFAULT_GUIDANCE_EMOJI = "💡";

/** Emoji padrão pelo nome da refeição ("Café da manhã" → ☕️). Desconhecido: prato. */
export function mealEmojiFor(name: string): string {
  const n = name.toLowerCase();
  const hit = MEAL_EMOJIS.find((m) => n.includes(m.nome.toLowerCase().replace("é", "e")) || n.includes(m.nome.toLowerCase()));
  if (hit) return hit.emoji;
  if (/cafe|desjejum/.test(n.normalize("NFD").replace(/[\u0300-\u036f]/g, ""))) return "☕️";
  if (/ceia/.test(n)) return "🫖";
  if (/jantar/.test(n)) return "🌙";
  if (/almoc/.test(n.normalize("NFD").replace(/[\u0300-\u036f]/g, ""))) return "🍽️";
  if (/lanche/.test(n)) return /manha|manhã/.test(n) ? "🍎" : "🍌";
  if (/pre.?treino/.test(n.normalize("NFD").replace(/[\u0300-\u036f]/g, ""))) return "⚡️";
  if (/pos.?treino/.test(n.normalize("NFD").replace(/[\u0300-\u036f]/g, ""))) return "💪";
  return DEFAULT_MEAL_EMOJI;
}
