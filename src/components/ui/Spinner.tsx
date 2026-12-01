import { cn } from "@/lib/cn";

export interface SpinnerProps {
  className?: string;
}

/**
 * Decorative activity indicator. The surrounding live region carries the
 * text, so this is hidden from assistive technology. With reduced motion it
 * turns slowly instead of stopping, so activity stays visible.
 */
export function Spinner({ className }: SpinnerProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      className={cn(
        "size-5 shrink-0 animate-spin motion-reduce:animate-spin-slow",
        className,
      )}
    >
      <circle
        cx="12"
        cy="12"
        r="9"
        stroke="currentColor"
        strokeWidth="2.5"
        className="opacity-20"
      />
      <path
        d="M21 12a9 9 0 0 0-9-9"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
