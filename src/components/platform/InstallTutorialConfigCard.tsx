import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { ErrorState } from "@/components/feedback/ErrorState";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  getPlatformInstallTutorialConfig,
  setPlatformInstallTutorialConfig,
} from "@/lib/api/installTutorialConfig";
import { formatDate } from "@/lib/domain/format";

const KEY = ["platform", "installTutorialConfig"] as const;

function errorText(error: unknown): string {
  const raw = error as { message?: unknown } | null | undefined;
  const msg = error instanceof Error ? error.message : typeof raw?.message === "string" ? raw.message : "";
  if (/platform_admin_required/.test(msg)) return "Só o administrador da plataforma pode mudar esta configuração.";
  if (/invalid_config/.test(msg)) return "Informe de 0 a 60 dias.";
  return "Não foi possível salvar. Tente de novo.";
}

/**
 * Quadro #3297: liga e desliga o tutorial "Adicione o Vertexa à sua tela de início" do app do
 * paciente, sem publicar código novo. O app lê a configuração ao abrir.
 */
export function InstallTutorialConfigCard({ enabled }: { enabled: boolean }) {
  const qc = useQueryClient();
  const config = useQuery({ queryKey: KEY, queryFn: getPlatformInstallTutorialConfig, enabled });
  const save = useMutation({
    mutationFn: ({ on, days }: { on: boolean; days: number }) => setPlatformInstallTutorialConfig(on, days),
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
  });
  const [on, setOn] = useState(true);
  const [days, setDays] = useState("3");

  useEffect(() => {
    if (config.data) {
      setOn(config.data.enabled);
      setDays(String(config.data.snoozeDays));
    }
  }, [config.data]);

  const daysNum = Number(days);
  const daysValid = days.trim() !== "" && Number.isInteger(daysNum) && daysNum >= 0 && daysNum <= 60;
  const dirty = config.data ? on !== config.data.enabled || daysNum !== config.data.snoozeDays : false;

  return (
    <Card data-testid="install-tutorial-config">
      <CardHeader>
        <CardTitle>Tutorial da tela de início (app do paciente)</CardTitle>
        <CardDescription>
          Ensina o paciente a colocar o ícone do Vertexa na tela de início do celular. Vale enquanto o
          app não está na App Store e no Google Play: quando publicar nas lojas, desligue aqui. Desligado,
          o tutorial e o atalho do Perfil somem do app.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {config.isLoading ? <Skeleton className="h-24 w-full" /> : null}
        {config.isError ? (
          <ErrorState
            title="Não foi possível carregar a configuração"
            description="Tente de novo em instantes."
            onRetry={() => void config.refetch()}
          />
        ) : null}
        {config.data ? (
          <>
            <label className="flex min-h-11 cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                className="h-5 w-5 accent-primary"
                checked={on}
                onChange={(e) => setOn(e.target.checked)}
                data-testid="install-tutorial-enabled"
              />
              <span className="text-sm font-medium">Mostrar o tutorial e o atalho no app do paciente</span>
            </label>
            <div className="space-y-1.5">
              <Label htmlFor="install-tutorial-days">Dias até mostrar de novo depois de “Lembrar depois”</Label>
              <Input
                id="install-tutorial-days"
                type="number"
                inputMode="numeric"
                min={0}
                max={60}
                className="w-28"
                value={days}
                onChange={(e) => setDays(e.target.value)}
                data-testid="install-tutorial-days"
              />
              <p className="text-xs text-muted-foreground">0 = mostra de novo no próximo acesso.</p>
              {!daysValid ? <p className="text-xs text-destructive">Informe de 0 a 60 dias.</p> : null}
            </div>
            <p className="text-xs text-muted-foreground">
              {config.data.shownPatients} paciente(s) viram o tutorial e {config.data.donePatients} já colocaram o
              Vertexa na tela de início.
              {config.data.updatedAt
                ? ` Última mudança em ${formatDate(config.data.updatedAt)}${config.data.updatedByName ? `, por ${config.data.updatedByName}` : ""}.`
                : ""}
            </p>
            {save.isError ? <p className="text-sm text-destructive">{errorText(save.error)}</p> : null}
            <Button
              type="button"
              disabled={!dirty || !daysValid || save.isPending}
              onClick={() => save.mutate({ on, days: daysNum })}
              data-testid="install-tutorial-save"
            >
              {save.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
              Salvar
            </Button>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
