"use client";

import { useEffect, useState } from "react";
import { Spinner } from "@/components/ui/Spinner";
import { messages } from "@/config/messages";
import { uiConfig } from "@/config/ui.config";
import { fillTemplate } from "@/lib/template";

export interface ProcessingStateProps {
  fileName: string;
  /** Epoch ms when the upload started; the slow message is measured from here. */
  startedAt: number;
  now?: () => number;
}

/**
 * What's happening while the invoice is read. Has no live-region role of its
 * own: the parent's status region announces it.
 */
export function ProcessingState({
  fileName,
  startedAt,
  now = Date.now,
}: ProcessingStateProps) {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (slow) return;
    // One timeout for the time left, cleared on unmount (no polling).
    const remaining = Math.max(
      0,
      uiConfig.processingSlowAfterMs - (now() - startedAt),
    );
    const timer = setTimeout(() => setSlow(true), remaining);
    return () => clearTimeout(timer);
  }, [slow, now, startedAt]);

  return (
    <div className="flex items-start gap-3 py-1">
      <Spinner className="mt-0.5 text-accent" />
      <div className="min-w-0 space-y-0.5">
        <p className="font-medium break-words text-fg">
          {fillTemplate(messages.processing.reading, { fileName })}
        </p>
        <p className="text-sm text-fg-muted">{messages.processing.hint}</p>
        {slow ? (
          <p className="text-sm text-fg-muted">{messages.processing.slow}</p>
        ) : null}
      </div>
    </div>
  );
}
