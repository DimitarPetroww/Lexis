import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Alert } from "@/components/ui/Alert";

describe("Alert", () => {
  it('tone "danger" renders role="alert" with title and children', () => {
    render(
      <Alert tone="danger" title="Something failed">
        Details here
      </Alert>,
    );
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Something failed");
    expect(alert).toHaveTextContent("Details here");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it.each(["warning", "info"] as const)(
    'tone "%s" renders role="status"',
    (tone) => {
      render(
        <Alert tone={tone} title="Heads up">
          Body text
        </Alert>,
      );
      const status = screen.getByRole("status");
      expect(status).toHaveTextContent("Heads up");
      expect(status).toHaveTextContent("Body text");
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    },
  );

  it("renders the title as text, not as a heading", () => {
    render(<Alert tone="danger" title="Title text" />);
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
    expect(screen.getByText("Title text")).toBeInTheDocument();
  });

  it("renders children without a title", () => {
    render(<Alert tone="warning">Only body</Alert>);
    expect(screen.getByRole("status")).toHaveTextContent("Only body");
  });

  it("merges a custom className", () => {
    render(<Alert tone="info" className="custom-x" />);
    expect(screen.getByRole("status")).toHaveClass("custom-x");
  });
});
