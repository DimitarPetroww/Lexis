import { Alert } from "@/components/ui/Alert";
import { formatErrorMessage } from "@/config/messages";
import type { ErrorCode, ErrorDetails } from "@/lib/errors";

export interface ErrorAlertProps {
  code: ErrorCode;
  details?: ErrorDetails;
}

/** The copy for an error code, as an assertive alert. */
export function ErrorAlert({ code, details }: ErrorAlertProps) {
  const copy = formatErrorMessage(code, details);
  return (
    <Alert tone="danger" title={copy.title}>
      <p>{copy.description}</p>
    </Alert>
  );
}
