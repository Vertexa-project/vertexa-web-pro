import { Lock } from "lucide-react";
import { Link } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

/** Clínica fora do plano máximo: vê a tela com o aviso, sem nenhum dado do WhatsApp. */
export function UpgradeNotice({ isAdmin }: { isAdmin: boolean }) {
  return (
    <Card data-testid="wa-upgrade">
      <CardContent className="flex flex-col items-center gap-3 px-6 py-14 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-muted text-muted-foreground" aria-hidden>
          <Lock className="h-6 w-6" />
        </span>
        <h2 className="text-lg font-semibold">WhatsApp no Vertexa: disponível no plano máximo</h2>
        <p className="max-w-md text-sm text-muted-foreground">
          Com o plano máximo você atende quem chama no WhatsApp da clínica dentro do Vertexa, com conversa, responsável, etapas do primeiro atendimento
          e o cadastro do paciente a um clique. O plano atual da clínica não inclui esse recurso.
        </p>
        {isAdmin ? (
          <Button asChild>
            <Link to="/configuracoes/faturamento">Ver planos e fazer upgrade</Link>
          </Button>
        ) : (
          <p className="text-sm text-muted-foreground">Peça ao administrador da clínica para fazer o upgrade em Configurações &gt; Faturamento.</p>
        )}
      </CardContent>
    </Card>
  );
}
