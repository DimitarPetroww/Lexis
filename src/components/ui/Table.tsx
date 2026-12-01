import type {
  HTMLAttributes,
  TableHTMLAttributes,
  TdHTMLAttributes,
  ThHTMLAttributes,
} from "react";
import { cn } from "@/lib/cn";

export interface TableProps extends TableHTMLAttributes<HTMLTableElement> {
  caption: string;
  /** Keeps the caption for assistive technology but hides it visually. */
  captionHidden?: boolean;
}

export interface ThProps extends ThHTMLAttributes<HTMLTableCellElement> {
  scope: "col" | "row";
  /** Sticks to the inline start while the table scrolls horizontally. */
  sticky?: boolean;
  numeric?: boolean;
}

export interface TdProps extends TdHTMLAttributes<HTMLTableCellElement> {
  sticky?: boolean;
  numeric?: boolean;
}

const stickyClasses = "sticky left-0 z-10 bg-surface";
const numericClasses = "text-right tabular-nums whitespace-nowrap";

/**
 * A table inside a keyboard-focusable, horizontally scrollable region named by
 * the caption, so the page itself never scrolls sideways.
 */
export function Table({
  caption,
  captionHidden = false,
  className,
  children,
  ...props
}: TableProps) {
  return (
    <div
      role="region"
      aria-label={caption}
      tabIndex={0}
      className="max-w-full overflow-x-auto overscroll-x-contain rounded-sm focus-ring"
    >
      <table
        className={cn(
          "w-full border-separate border-spacing-0 text-sm",
          className,
        )}
        {...props}
      >
        <caption
          className={cn(
            captionHidden ? "sr-only" : "pb-2 text-left text-sm text-fg-muted",
          )}
        >
          {caption}
        </caption>
        {children}
      </table>
    </div>
  );
}

export function THead({
  className,
  ...props
}: HTMLAttributes<HTMLTableSectionElement>) {
  return <thead className={cn(className)} {...props} />;
}

export function TBody({
  className,
  ...props
}: HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className={cn(className)} {...props} />;
}

export function TFoot({
  className,
  ...props
}: HTMLAttributes<HTMLTableSectionElement>) {
  return <tfoot className={cn(className)} {...props} />;
}

export function Tr({
  className,
  ...props
}: HTMLAttributes<HTMLTableRowElement>) {
  return <tr className={cn(className)} {...props} />;
}

export function Th({
  scope,
  sticky = false,
  numeric = false,
  className,
  ...props
}: ThProps) {
  return (
    <th
      scope={scope}
      className={cn(
        "border-b border-border px-3 py-2.5 text-left align-top",
        scope === "col"
          ? "text-xs font-medium text-fg-muted"
          : "font-normal text-fg",
        numeric && numericClasses,
        sticky && stickyClasses,
        className,
      )}
      {...props}
    />
  );
}

export function Td({
  sticky = false,
  numeric = false,
  className,
  ...props
}: TdProps) {
  return (
    <td
      className={cn(
        "border-b border-border px-3 py-2.5 align-top",
        numeric && numericClasses,
        sticky && stickyClasses,
        className,
      )}
      {...props}
    />
  );
}
