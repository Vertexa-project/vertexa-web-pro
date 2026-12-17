// Campos pequenos do editor do plano compartilhável (Quadro #3181). 16 px nos campos evita o zoom automático do iOS.
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export const selectClass = "h-10 w-full rounded-md border border-input bg-background px-2 text-base ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-sm";

export function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("block min-w-0 space-y-1", className)}>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <Input {...props} className={cn("text-base md:text-sm", props.className)} />;
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cn(selectClass, props.className)} />;
}

/** "1,5" ou "1.5" vira número; vazio vira nulo. */
export function parseDecimal(s: string): number | null {
  const t = s.trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export const decimalText = (n: number | null | undefined): string => (n == null ? "" : String(n).replace(".", ","));
