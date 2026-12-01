"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import { messages } from "@/config/messages";
import { uploadConfig } from "@/config/upload.config";
import { validateFile } from "@/features/invoice/lib/validate-file";
import { cn } from "@/lib/cn";
import { fillTemplate } from "@/lib/template";

export interface UploadDropzoneProps {
  onFileAccepted(file: File): void;
  onFileRejected(code: "FILE_NOT_PDF" | "FILE_TOO_LARGE"): void;
}

const limitsText = fillTemplate(messages.upload.limits, {
  maxMb: uploadConfig.maxBytes / uploadConfig.bytesPerMegabyte,
  maxPages: uploadConfig.maxPages,
});

function hasFiles(event: { dataTransfer: DataTransfer | null }): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes("Files");
}

function PdfIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
      className="size-9 shrink-0"
    >
      <path d="M8 3.5h11l6.5 6.5v18.5H8Z" />
      <path d="M19 3.5V10h6.5" />
      <path d="M12 16.5h9M12 20.5h9M12 24.5h5" strokeLinecap="round" />
    </svg>
  );
}

/**
 * One focusable button that is both the drop target and the file-picker
 * trigger. The real <input type="file"> is hidden and outside the tab order.
 */
export function UploadDropzone({
  onFileAccepted,
  onFileRejected,
}: UploadDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const zoneRef = useRef<HTMLButtonElement>(null);
  const limitsId = useId();
  const [dragActive, setDragActive] = useState(false);

  // A PDF dropped next to the dropzone would make the browser open it and
  // leave the app; swallow drops outside the zone instead.
  useEffect(() => {
    const outside = (event: globalThis.DragEvent) =>
      hasFiles(event) &&
      !(
        event.target instanceof Node && zoneRef.current?.contains(event.target)
      );
    const onDragOver = (event: globalThis.DragEvent) => {
      if (!outside(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
    };
    const onDrop = (event: globalThis.DragEvent) => {
      if (outside(event)) event.preventDefault();
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    const result = validateFile(file);
    if (result.ok) onFileAccepted(file);
    else onFileRejected(result.code);
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    handleFile(event.target.files?.[0]);
    // Reset so picking the same file again still fires a change.
    event.target.value = "";
  };

  const handleDragEnter = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setDragActive(true);
  };

  const handleDragOver = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    if (!dragActive) setDragActive(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLButtonElement>) => {
    // Moving onto a child also fires dragleave; only clear when leaving the zone.
    const next = event.relatedTarget;
    if (next instanceof Node && event.currentTarget.contains(next)) return;
    setDragActive(false);
  };

  const handleDrop = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setDragActive(false);
    handleFile(event.dataTransfer?.files[0]);
  };

  return (
    <div>
      <button
        ref={zoneRef}
        type="button"
        aria-label={messages.upload.dropzoneLabel}
        aria-describedby={limitsId}
        data-drag-active={dragActive ? "true" : undefined}
        onClick={() => inputRef.current?.click()}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          "group flex w-full cursor-pointer flex-col items-start gap-4 rounded-lg border-2 border-dashed border-fg-muted/60 bg-surface px-5 py-6 text-left focus-ring transition-colors sm:flex-row sm:items-center sm:gap-5 sm:px-6",
          "hover:border-accent hover:bg-surface-muted",
          "data-[drag-active=true]:border-solid data-[drag-active=true]:border-accent data-[drag-active=true]:bg-accent/8",
        )}
      >
        <span className="text-accent">
          <PdfIcon />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-2">
          <span className="text-base font-medium text-fg">
            {dragActive
              ? messages.upload.dragActive
              : messages.upload.dropPrompt}
          </span>
          <span className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-fg-muted">
            <span>{messages.upload.or}</span>
            <span className="inline-flex min-h-9 items-center rounded-md border border-fg-muted/70 bg-surface px-3 font-medium text-fg group-hover:border-accent group-hover:text-accent">
              {messages.upload.chooseFile}
            </span>
          </span>
        </span>
        <span id={limitsId} className="text-sm text-fg-muted sm:self-end">
          {limitsText}
        </span>
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={uploadConfig.acceptAttribute}
        aria-label={messages.upload.inputLabel}
        tabIndex={-1}
        className="sr-only"
        onChange={handleChange}
      />
    </div>
  );
}
