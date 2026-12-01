import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export interface AlertProps {
  tone: "danger" | "warning" | "info";
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
}

const toneClasses: Record<AlertProps["tone"], string> = {
  danger: "border-danger/50 bg-danger/8",
  warning: "border-warning/50 bg-warning/8",
  info: "border-border bg-surface-muted",
};

const iconClasses: Record<AlertProps["tone"], string> = {
  danger: "text-danger",
  warning: "text-warning",
  info: "text-fg-muted",
};

function ToneIcon({ tone }: { tone: AlertProps["tone"] }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("mt-0.5 size-5 shrink-0", iconClasses[tone])}
    >
      {tone === "warning" ? (
        <>
          <path d="M10 2.75 18.25 17H1.75Z" />
          <path d="M10 8v4" />
          <path d="M10 14.5h.01" />
        </>
      ) : (
        <>
          <circle cx="10" cy="10" r="8" />
          {tone === "danger" ? (
            <>
              <path d="M10 5.75v5" />
              <path d="M10 14h.01" />
            </>
          ) : (
            <>
              <path d="M10 9v5" />
              <path d="M10 6h.01" />
            </>
          )}
        </>
      )}
    </svg>
  );
}

/**
 * A message box. "danger" is an assertive role="alert"; the other tones are
 * a polite role="status". The title is bold text, not a heading.
 */
export function Alert({ tone, title, children, className }: AlertProps) {
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn(
        "flex gap-3 rounded-md border px-4 py-3 text-sm text-fg",
        toneClasses[tone],
        className,
      )}
    >
      <ToneIcon tone={tone} />
      <div className="min-w-0 space-y-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className="text-fg">{children}</div> : null}
      </div>
    </div>
  );
}
