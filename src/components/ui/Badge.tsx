import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export interface BadgeProps {
  variant: "solid" | "outline" | "success" | "warning" | "neutral";
  /** A small leading dot in the badge's colour (decorative; the text carries the meaning). */
  dot?: boolean;
  children: ReactNode;
  className?: string;
}

const variantClasses: Record<BadgeProps["variant"], string> = {
  solid: "border-accent bg-accent text-accent-fg",
  outline: "border-converted bg-transparent text-converted",
  success: "border-success/40 bg-success/10 text-success",
  warning: "border-warning/40 bg-warning/10 text-warning",
  neutral: "border-border bg-surface-muted text-fg-muted",
};

/** A short label whose meaning is always in its text, never in colour alone. */
export function Badge({
  variant,
  dot = false,
  children,
  className,
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-sm border px-1.5 py-px text-xs leading-5 font-medium whitespace-nowrap",
        variantClasses[variant],
        className,
      )}
    >
      {dot ? (
        <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      ) : null}
      {children}
    </span>
  );
}
