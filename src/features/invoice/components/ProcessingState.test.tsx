import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { messages } from "@/config/messages";
import { uiConfig } from "@/config/ui.config";
import { ProcessingState } from "@/features/invoice/components/ProcessingState";
import { fillTemplate } from "@/lib/template";

const START = Date.parse("2026-12-01T12:00:00.000Z");

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ProcessingState", () => {
  it("shows the reading text with the file name and the hint", () => {
    render(
      <ProcessingState
        fileName="invoice-0042.pdf"
        startedAt={START}
        now={() => Date.now()}
      />,
    );
    expect(
      screen.getByText(
        fillTemplate(messages.processing.reading, {
          fileName: "invoice-0042.pdf",
        }),
        {
          exact: false,
        },
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.processing.hint, { exact: false }),
    ).toBeInTheDocument();
  });

  it("has no live-region role of its own (the parent provides it)", () => {
    render(
      <ProcessingState
        fileName="a.pdf"
        startedAt={START}
        now={() => Date.now()}
      />,
    );
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the slow message only once processingSlowAfterMs has passed", () => {
    render(
      <ProcessingState
        fileName="a.pdf"
        startedAt={START}
        now={() => Date.now()}
      />,
    );
    expect(
      screen.queryByText(messages.processing.slow, { exact: false }),
    ).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(uiConfig.processingSlowAfterMs - 1);
    });
    expect(
      screen.queryByText(messages.processing.slow, { exact: false }),
    ).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(
      screen.getByText(messages.processing.slow, { exact: false }),
    ).toBeInTheDocument();
  });

  it("measures from startedAt, not from mount", () => {
    const startedAt = START - (uiConfig.processingSlowAfterMs - 100);
    render(
      <ProcessingState
        fileName="a.pdf"
        startedAt={startedAt}
        now={() => Date.now()}
      />,
    );
    expect(
      screen.queryByText(messages.processing.slow, { exact: false }),
    ).not.toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(
      screen.getByText(messages.processing.slow, { exact: false }),
    ).toBeInTheDocument();
  });

  it("shows the slow message right away when startedAt is already past the threshold", () => {
    const startedAt = START - uiConfig.processingSlowAfterMs - 5000;
    render(
      <ProcessingState
        fileName="a.pdf"
        startedAt={startedAt}
        now={() => Date.now()}
      />,
    );
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(
      screen.getByText(messages.processing.slow, { exact: false }),
    ).toBeInTheDocument();
  });

  it("defaults now to the system clock", () => {
    render(<ProcessingState fileName="a.pdf" startedAt={START} />);
    act(() => {
      vi.advanceTimersByTime(uiConfig.processingSlowAfterMs);
    });
    expect(
      screen.getByText(messages.processing.slow, { exact: false }),
    ).toBeInTheDocument();
  });

  it("cleans up its timer on unmount", () => {
    const { unmount } = render(
      <ProcessingState
        fileName="a.pdf"
        startedAt={START}
        now={() => Date.now()}
      />,
    );
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
