import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { formatErrorMessage } from "@/config/messages";
import { ErrorAlert } from "@/features/invoice/components/ErrorAlert";
import { ERROR_CODES } from "@/lib/errors";

describe("ErrorAlert", () => {
  it.each([...ERROR_CODES])(
    "%s renders an alert with its title and description",
    (code) => {
      render(<ErrorAlert code={code} />);
      const alert = screen.getByRole("alert");
      const copy = formatErrorMessage(code);
      expect(alert).toHaveTextContent(copy.title);
      expect(alert).toHaveTextContent(copy.description);
    },
  );

  it("CURRENCY_UNDETECTED renders its own copy, different from CURRENCY_UNSUPPORTED", () => {
    render(<ErrorAlert code="CURRENCY_UNDETECTED" />);
    const alert = screen.getByRole("alert");
    const undetected = formatErrorMessage("CURRENCY_UNDETECTED");
    const unsupported = formatErrorMessage("CURRENCY_UNSUPPORTED");
    expect(alert).toHaveTextContent(undetected.title);
    expect(alert).toHaveTextContent(undetected.description);
    expect(alert).not.toHaveTextContent(unsupported.description);
  });

  it('CURRENCY_UNSUPPORTED with { detected: "JPY" } names JPY and the supported currencies', () => {
    render(
      <ErrorAlert code="CURRENCY_UNSUPPORTED" details={{ detected: "JPY" }} />,
    );
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("JPY");
    expect(alert).toHaveTextContent("USD, EUR and GBP");
    expect(alert).toHaveTextContent(
      formatErrorMessage("CURRENCY_UNSUPPORTED", { detected: "JPY" })
        .description,
    );
  });

  it("renders exactly one alert", () => {
    render(<ErrorAlert code="NETWORK" />);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });
});
