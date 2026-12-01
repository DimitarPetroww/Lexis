import type { UploadConfig } from "@/config/upload.config";

/**
 * The name/type gate shared by the client pre-check and the server: the
 * extension must be .pdf (case-insensitive) and the MIME type either
 * application/pdf or a lenient value browsers send for PDFs.
 */
export function hasPdfNameAndType(
  file: { name: string; type: string },
  config: UploadConfig,
): boolean {
  const name = file.name.toLowerCase();
  const extensionOk = config.acceptedExtensions.some((ext) =>
    name.endsWith(ext),
  );
  const types: readonly string[] = [
    ...config.acceptedMimeTypes,
    ...config.lenientMimeTypes,
  ];
  return extensionOk && types.includes(file.type);
}
