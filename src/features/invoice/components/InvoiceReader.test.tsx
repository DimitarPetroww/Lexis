import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";
import { formatErrorMessage, messages } from "@/config/messages";
import { InvoiceReader } from "@/features/invoice/components/InvoiceReader";
import type { InvoiceView } from "@/lib/schemas/invoice-view.schema";
import { fillTemplate } from "@/lib/template";
import { makeInvoiceView } from "../../../../test/support/invoice-fixtures";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const pdf = (name = "invoice.pdf") =>
  new File([new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55])], name, {
    type: "application/pdf",
  });

let fetchMock: Mock<typeof fetch>;
let pending: Array<ReturnType<typeof deferred<Response>>>;

beforeEach(() => {
  pending = [];
  fetchMock = vi.fn<typeof fetch>(() => {
    const d = deferred<Response>();
    pending.push(d);
    return d.promise;
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderReader() {
  render(<InvoiceReader />);
  const dropzone = screen.getByRole("button", {
    name: messages.upload.dropzoneLabel,
  });
  const input = screen.getByLabelText(messages.upload.inputLabel);
  return { dropzone, input };
}

const readingText = (fileName: string) =>
  fillTemplate(messages.processing.reading, { fileName });

const totalRow = () => {
  const row = screen
    .getByRole("rowheader", { name: messages.results.rows.total })
    .closest("tr");
  if (!row) throw new Error("no total row");
  return row;
};

const viewWithItem = (description: string): InvoiceView => {
  const base = makeInvoiceView();
  return {
    ...base,
    lineItems: base.lineItems.map((item, i) =>
      i === 0 ? { ...item, description } : item,
    ),
  };
};

describe("InvoiceReader", () => {
  it("happy path: picker upload → POST → processing status → results in USD, EUR and GBP", async () => {
    const user = userEvent.setup();
    const { input } = renderReader();

    await user.upload(input, pdf("invoice.pdf"));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("/api/invoices/parse");
    expect(init?.method).toBe("POST");
    expect(init?.body).toBeInstanceOf(FormData);
    const sent = init?.body instanceof FormData ? init.body.get("file") : null;
    expect(sent instanceof File ? sent.name : null).toBe("invoice.pdf");

    expect(screen.getByRole("status")).toHaveTextContent(
      readingText("invoice.pdf"),
    );

    await act(async () => {
      pending[0]?.resolve(jsonResponse({ ok: true, data: makeInvoiceView() }));
    });

    expect(
      await screen.findByRole("rowheader", { name: "Consulting, November" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("rowheader", { name: "Hosting" }),
    ).toBeInTheDocument();

    const cells = Array.from(totalRow().querySelectorAll("[data-kind]"));
    expect(
      cells.map((c) => (c.textContent ?? "").replace(/\s+/g, " ").trim()),
    ).toEqual(["£1,498.80", "≈ $1,956.74", "≈ €1,793.54"]);

    expect(screen.getByText("From invoice")).toBeInTheDocument();
    expect(screen.getByText("Live rates")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: messages.upload.dropzoneLabel }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(readingText("invoice.pdf"), { exact: false }),
    ).not.toBeInTheDocument();
  });

  it("announces the result in the live region", async () => {
    const user = userEvent.setup();
    const { input } = renderReader();
    await user.upload(input, pdf());
    await act(async () => {
      pending[0]?.resolve(jsonResponse({ ok: true, data: makeInvoiceView() }));
    });
    await waitFor(() => {
      const live = screen
        .getAllByRole("status")
        .find((el) => el.getAttribute("aria-live") === "polite");
      expect(live).toHaveTextContent(
        fillTemplate(messages.results.ready, { count: 2 }),
      );
    });
  });

  it("drag-and-drop also triggers the upload", async () => {
    const { dropzone } = renderReader();
    const file = pdf("dropped.pdf");
    fireEvent.dragEnter(dropzone, {
      dataTransfer: { files: [file], types: ["Files"] },
    });
    fireEvent.dragOver(dropzone, {
      dataTransfer: { files: [file], types: ["Files"] },
    });
    fireEvent.drop(dropzone, {
      dataTransfer: { files: [file], types: ["Files"] },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toHaveTextContent(
      readingText("dropped.pdf"),
    );

    await act(async () => {
      pending[0]?.resolve(jsonResponse({ ok: true, data: makeInvoiceView() }));
    });
    expect(
      await screen.findByRole("rowheader", { name: "Consulting, November" }),
    ).toBeInTheDocument();
  });

  it("a non-PDF is rejected client-side: no fetch, FILE_NOT_PDF alert", async () => {
    const user = userEvent.setup({ applyAccept: false });
    const { input } = renderReader();
    await user.upload(
      input,
      new File(["png"], "photo.png", { type: "image/png" }),
    );

    expect(fetchMock).not.toHaveBeenCalled();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(formatErrorMessage("FILE_NOT_PDF").title);
    expect(alert).toHaveTextContent(
      formatErrorMessage("FILE_NOT_PDF").description,
    );
  });

  it("a dropped non-PDF is rejected client-side too", async () => {
    const { dropzone } = renderReader();
    const txt = new File(["hi"], "notes.txt", { type: "text/plain" });
    fireEvent.drop(dropzone, {
      dataTransfer: { files: [txt], types: ["Files"] },
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      formatErrorMessage("FILE_NOT_PDF").title,
    );
  });

  it("a 422 CURRENCY_UNSUPPORTED { detected: JPY } → the alert names JPY", async () => {
    const user = userEvent.setup();
    const { input } = renderReader();
    await user.upload(input, pdf("jpy.pdf"));
    await act(async () => {
      pending[0]?.resolve(
        jsonResponse(
          {
            ok: false,
            error: {
              code: "CURRENCY_UNSUPPORTED",
              message: "server text",
              details: { detected: "JPY" },
            },
          },
          422,
        ),
      );
    });
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("JPY");
    expect(alert).toHaveTextContent(
      formatErrorMessage("CURRENCY_UNSUPPORTED", { detected: "JPY" })
        .description,
    );
    expect(alert).not.toHaveTextContent("server text");
  });

  it("a 422 CURRENCY_UNDETECTED → the alert shows that code's title", async () => {
    const user = userEvent.setup();
    const { input } = renderReader();
    await user.upload(input, pdf("none.pdf"));
    await act(async () => {
      pending[0]?.resolve(
        jsonResponse(
          {
            ok: false,
            error: { code: "CURRENCY_UNDETECTED", message: "server text" },
          },
          422,
        ),
      );
    });
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      formatErrorMessage("CURRENCY_UNDETECTED").title,
    );
    expect(alert).toHaveTextContent(
      formatErrorMessage("CURRENCY_UNDETECTED").description,
    );
  });

  it("fetch rejecting with a TypeError → NETWORK alert", async () => {
    const user = userEvent.setup();
    const { input } = renderReader();
    await user.upload(input, pdf());
    await act(async () => {
      pending[0]?.reject(new TypeError("Failed to fetch"));
    });
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(formatErrorMessage("NETWORK").title);
    expect(alert).toHaveTextContent(formatErrorMessage("NETWORK").description);
  });

  it("a new file while processing aborts the first request and only the second result renders", async () => {
    const user = userEvent.setup();
    const { input } = renderReader();

    await user.upload(input, pdf("first.pdf"));
    await user.upload(input, pdf("second.pdf"));

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(fetchMock.mock.calls[1]?.[1]?.signal?.aborted).toBe(false);
    expect(screen.getByRole("status")).toHaveTextContent(
      readingText("second.pdf"),
    );

    await act(async () => {
      pending[1]?.resolve(
        jsonResponse({ ok: true, data: viewWithItem("Second invoice item") }),
      );
    });
    expect(
      await screen.findByRole("rowheader", { name: "Second invoice item" }),
    ).toBeInTheDocument();

    await act(async () => {
      pending[0]?.resolve(
        jsonResponse({ ok: true, data: viewWithItem("First invoice item") }),
      );
    });
    expect(
      screen.queryByRole("rowheader", { name: "First invoice item" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("rowheader", { name: "Second invoice item" }),
    ).toBeInTheDocument();
  });

  it("previous results are hidden while a new file processes", async () => {
    const user = userEvent.setup();
    const { input } = renderReader();
    await user.upload(input, pdf("first.pdf"));
    await act(async () => {
      pending[0]?.resolve(jsonResponse({ ok: true, data: makeInvoiceView() }));
    });
    expect(
      await screen.findByRole("rowheader", { name: "Consulting, November" }),
    ).toBeInTheDocument();

    await user.upload(input, pdf("second.pdf"));
    expect(
      screen.queryByRole("rowheader", { name: "Consulting, November" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      readingText("second.pdf"),
    );
  });

  it("a new valid file after an error clears the alert", async () => {
    const user = userEvent.setup({ applyAccept: false });
    const { input } = renderReader();
    await user.upload(
      input,
      new File(["png"], "photo.png", { type: "image/png" }),
    );
    expect(await screen.findByRole("alert")).toBeInTheDocument();

    await user.upload(input, pdf("good.pdf"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const live = screen
      .getAllByRole("status")
      .find((el) => el.getAttribute("aria-live") === "polite");
    expect(
      live && within(live).getByText(readingText("good.pdf"), { exact: false }),
    ).toBeTruthy();
  });
});
