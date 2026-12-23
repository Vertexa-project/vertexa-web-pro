// Quadro #3428 C12: ponto único do avatar da VertexAI no painel. O arquivo oficial (Ernani) ainda não está no
// repositório: quando chegar, importar aqui em AVATAR_SRC. Até lá, o ícone atual.
import { Sparkles } from "lucide-react";

import { cn } from "@/lib/utils";

const AVATAR_SRC: string | null = null;

export function VertexaAiAvatar({ className }: { className?: string }) {
  if (AVATAR_SRC) return <img src={AVATAR_SRC} alt="" className={cn("shrink-0 rounded-full object-cover", className)} />;
  return <Sparkles className={cn("shrink-0 text-brand", className)} aria-hidden />;
}
