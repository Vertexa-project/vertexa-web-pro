// Conjunto LIMITADO de emojis do plano compartilhável (Quadro #3181): os da biblioteca do cliente.
// Cada um tem o PNG Twemoji (CC-BY 4.0) em public/twemoji, servido do próprio domínio e embutido no PDF. Sem CDN.
export const TWEMOJI_SET: readonly string[] = [
  "\u{2615}\u{fe0f}",
  "\u{26a1}\u{fe0f}",
  "\u{1f319}",
  "\u{1f32f}",
  "\u{1f330}",
  "\u{1f331}",
  "\u{1f33d}",
  "\u{1f33e}",
  "\u{1f33f}",
  "\u{1f345}",
  "\u{1f347}",
  "\u{1f348}",
  "\u{1f349}",
  "\u{1f34a}",
  "\u{1f34c}",
  "\u{1f34d}",
  "\u{1f34e}",
  "\u{1f350}",
  "\u{1f353}",
  "\u{1f354}",
  "\u{1f357}",
  "\u{1f35a}",
  "\u{1f35d}",
  "\u{1f35e}",
  "\u{1f360}",
  "\u{1f36b}",
  "\u{1f36c}",
  "\u{1f36f}",
  "\u{1f372}",
  "\u{1f373}",
  "\u{1f375}",
  "\u{1f37d}\u{fe0f}",
  "\u{1f3c3}\u{200d}\u{2640}\u{fe0f}",
  "\u{1f3cb}\u{fe0f}",
  "\u{1f3f7}\u{fe0f}",
  "\u{1f41f}",
  "\u{1f422}",
  "\u{1f44b}",
  "\u{1f4a1}",
  "\u{1f4a7}",
  "\u{1f4aa}",
  "\u{1f4de}",
  "\u{1f501}",
  "\u{1f634}",
  "\u{1f6d2}",
  "\u{1f922}",
  "\u{1f944}",
  "\u{1f951}",
  "\u{1f952}",
  "\u{1f954}",
  "\u{1f955}",
  "\u{1f956}",
  "\u{1f957}",
  "\u{1f95a}",
  "\u{1f95b}",
  "\u{1f95c}",
  "\u{1f95d}",
  "\u{1f95e}",
  "\u{1f963}",
  "\u{1f964}",
  "\u{1f965}",
  "\u{1f966}",
  "\u{1f969}",
  "\u{1f96a}",
  "\u{1f96c}",
  "\u{1f96d}",
  "\u{1f983}",
  "\u{1f9c0}",
  "\u{1f9c2}",
  "\u{1f9c3}",
  "\u{1f9c8}",
  "\u{1f9ca}",
  "\u{1f9fc}",
  "\u{1fa78}",
  "\u{1fa7a}",
  "\u{1fad0}",
  "\u{1fad2}",
  "\u{1fad3}",
  "\u{1fad6}",
  "\u{1fad8}",
];

/** Nome do arquivo (sem extensão): pontos de código em hexa, sem seletor de variação (fe0f), como o @react-pdf monta a URL. */
export function twemojiName(emoji: string): string {
  return Array.from(emoji)
    .filter((c) => c.codePointAt(0) !== 0xfe0f)
    .map((c) => (c.codePointAt(0) as number).toString(16))
    .join("-");
}

const SET_NAMES = new Set(TWEMOJI_SET.map(twemojiName));

export function inTwemojiSet(emoji: string): boolean {
  return SET_NAMES.has(twemojiName(emoji));
}

export function twemojiUrl(emoji: string): string {
  return `/twemoji/${twemojiName(emoji)}.png`;
}

/** Emoji que o editor e o PDF mostram: o do conjunto, ou vazio (nunca um emoji sem PNG, que sairia como texto quebrado no PDF). */
export function supportedEmoji(emoji: string | null | undefined): string {
  const e = (emoji ?? "").trim();
  return e && inTwemojiSet(e) ? e : "";
}

const EMOJI_CLUSTER = /\p{Extended_Pictographic}(?:\p{Emoji_Modifier}|\uFE0F|\u200D\p{Extended_Pictographic})*/gu;

/** Texto livre sem os emojis fora do conjunto (o PDF só desenha os que têm PNG local). */
export function stripUnsupportedEmoji(text: string): string {
  let removed = false;
  const out = text.replace(EMOJI_CLUSTER, (m) => {
    if (inTwemojiSet(m)) return m;
    removed = true;
    return "";
  });
  return removed ? out.replace(/[ \t]{2,}/g, " ").replace(/^[ \t]+|[ \t]+$/gm, "") : text;
}
