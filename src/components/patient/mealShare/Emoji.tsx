// Emoji do plano: Twemoji do próprio domínio (public/twemoji, CC-BY 4.0), igual ao PDF. Fora do conjunto, cai no texto.
import { inTwemojiSet, twemojiUrl } from "@/lib/domain/mealShare/emojiSet";
import { cn } from "@/lib/utils";

export function Emoji({ value, className }: { value: string; className?: string }) {
  if (!value) return null;
  if (!inTwemojiSet(value)) return <span className={className}>{value}</span>;
  return <img src={twemojiUrl(value)} alt={value} draggable={false} className={cn("inline-block h-[1.15em] w-[1.15em] align-[-0.2em]", className)} />;
}
