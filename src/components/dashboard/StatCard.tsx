import type { LucideIcon } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type Tone = "default" | "primary" | "success" | "warning" | "destructive";

interface StatCardProps {
  icon: LucideIcon;
  label: string;
  value: string | number;
  hint?: string;
  tone?: Tone;
  /** Valor comprido (dinheiro, "56 / 15 / 28"): corpo menor, para caber sem cortar. */
  compact?: boolean;
}

const toneClasses: Record<Tone, string> = {
  default: "bg-muted text-muted-foreground",
  primary: "bg-training-bg text-training",
  success: "bg-done-bg text-done",
  warning: "bg-diet-bg text-diet",
  destructive: "bg-danger-bg text-danger",
};

export function StatCard({ icon: Icon, label, value, hint, tone = "default", compact = false }: StatCardProps) {
  return (
    <Card className="transition-shadow duration-200 hover:shadow-elevated">
      <CardContent className="flex items-start gap-3 p-4 sm:p-5">
        <div className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-lg", toneClasses[tone])}>
          <Icon className="h-5 w-5" aria-hidden />
        </div>
        <div className="min-w-0">
          {/* Sem truncate: rótulos curtos podem quebrar em 2 linhas em telas estreitas.
              min-h reserva 2 linhas → os números ficam ~na mesma baseline entre cards. */}
          <p className="t-rotulo flex min-h-[2.25rem] items-start !leading-tight text-muted-foreground">
            {label}
          </p>
          {/* Valor em palavras ("Sem registro") não cabe no tamanho de número (#2660, D281). */}
          <p className={cn("mt-1 break-words text-foreground", compact || (typeof value === "string" && !/\d/.test(value)) ? "text-lg font-semibold leading-snug" : "t-numero")}>
            {value}
          </p>
          {hint ? <p className="mt-1 text-xs leading-tight text-muted-foreground">{hint}</p> : null}
        </div>
      </CardContent>
    </Card>
  );
}
