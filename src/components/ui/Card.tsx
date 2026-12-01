import type { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /** "muted" sits the card on the muted surface. */
  tone?: "plain" | "muted";
}

const toneClasses: Record<NonNullable<CardProps["tone"]>, string> = {
  plain: "bg-surface",
  muted: "bg-surface-muted",
};

/** A bordered surface. */
export function Card({ tone = "plain", className, ...props }: CardProps) {
  return (
    <div
      className={cn(
        "rounded-lg border border-border",
        toneClasses[tone],
        className,
      )}
      {...props}
    />
  );
}
