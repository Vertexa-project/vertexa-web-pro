import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

// Tons baseados nos tokens de status. Usados em fundo suave (/10) + texto na cor cheia,
// padrão sóbrio do produto. "primary" é o laranja-acento.
const badgeVariants = cva(
  "inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-1 t-chip transition-colors focus:outline-none",
  {
    variants: {
      tone: {
        success: "border-transparent bg-done-bg text-done",
        warning: "border-transparent bg-diet-bg text-diet",
        destructive: "border-transparent bg-danger-bg text-danger",
        info: "border-transparent bg-water-bg text-water",
        primary: "border-transparent bg-training-bg text-action-text",
        muted: "border-transparent bg-muted text-muted-foreground",
        outline: "text-foreground",
      },
    },
    defaultVariants: {
      tone: "muted",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, tone, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ tone }), className)} {...props} />;
}

export { Badge, badgeVariants };
