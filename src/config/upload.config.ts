const BYTES_PER_MIB = 1024 * 1024;
const MAX_BYTES = 10 * BYTES_PER_MIB;

export const uploadConfig = {
  /** 10 MB. Larger files → FILE_TOO_LARGE. */
  maxBytes: MAX_BYTES,
  maxPages: 20,
  /** Content-Length guard: the file limit plus 1 MiB of multipart overhead. */
  maxRequestBytes: MAX_BYTES + BYTES_PER_MIB,
  /** Used to show the limit in MB in copy. */
  bytesPerMegabyte: BYTES_PER_MIB,
  acceptedMimeTypes: ["application/pdf"],
  /** Accepted only together with a .pdf extension; the server's magic-byte check decides. */
  lenientMimeTypes: ["", "application/octet-stream"],
  acceptedExtensions: [".pdf"],
  acceptAttribute: "application/pdf,.pdf",
  formField: "file",
  pdfMagic: "%PDF-",
  endpoint: "/api/invoices/parse",
} as const;

export type UploadConfig = typeof uploadConfig;
