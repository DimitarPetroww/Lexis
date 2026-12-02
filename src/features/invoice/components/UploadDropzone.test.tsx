import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { messages } from "@/config/messages";
import { uploadConfig } from "@/config/upload.config";
import { UploadDropzone } from "@/features/invoice/components/UploadDropzone";
import { fillTemplate } from "@/lib/template";

const pdfFile = (name = "invoice.pdf") =>
  new File([new Uint8Array([37, 80, 68, 70, 45, 49])], name, {
    type: "application/pdf",
  });

function renderDropzone() {
  const onFileAccepted = vi.fn<(file: File) => void>();
  const onFileRejected =
    vi.fn<(code: "FILE_NOT_PDF" | "FILE_TOO_LARGE") => void>();
  render(
    <UploadDropzone
      onFileAccepted={onFileAccepted}
      onFileRejected={onFileRejected}
    />,
  );
  const dropzone = screen.getByRole("button", {
    name: messages.upload.dropzoneLabel,
  });
  const input = screen.getByLabelText(messages.upload.inputLabel);
  if (!(input instanceof HTMLInputElement))
    throw new Error("file input not found");
  return { onFileAccepted, onFileRejected, dropzone, input };
}

const dataTransfer = (files: File[]) => ({
  dataTransfer: { files, types: ["Files"] },
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("UploadDropzone — structure", () => {
  it("is a single button named by dropzoneLabel and described by the limits", () => {
    const { dropzone } = renderDropzone();
    expect(dropzone).toHaveAttribute("type", "button");
    expect(dropzone).toHaveAccessibleDescription(
      fillTemplate(messages.upload.limits, { maxMb: 10, maxPages: 20 }),
    );
    // "Choose file" is a styled span, not a nested button.
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("shows the drop prompt and the choose-file text", () => {
    const { dropzone } = renderDropzone();
    expect(dropzone).toHaveTextContent(messages.upload.dropPrompt);
    expect(dropzone).toHaveTextContent(messages.upload.chooseFile);
  });

  it("its accessible name contains the visible choose-file text (WCAG 2.5.3)", () => {
    const { dropzone } = renderDropzone();
    const name = dropzone.getAttribute("aria-label") ?? "";
    expect(name.toLowerCase()).toContain(
      messages.upload.chooseFile.toLowerCase(),
    );
  });

  it("has a hidden PDF-only file input outside the tab order", () => {
    const { input } = renderDropzone();
    expect(input).toHaveAttribute("type", "file");
    expect(input).toHaveAttribute("accept", "application/pdf,.pdf");
    expect(input).toHaveAttribute("accept", uploadConfig.acceptAttribute);
    expect(input.tabIndex).toBe(-1);
  });
});

describe("UploadDropzone — file picker", () => {
  it("a valid PDF calls onFileAccepted(file) once and never onFileRejected", async () => {
    const user = userEvent.setup();
    const { input, onFileAccepted, onFileRejected } = renderDropzone();
    const file = pdfFile();
    await user.upload(input, file);
    expect(onFileAccepted).toHaveBeenCalledTimes(1);
    expect(onFileAccepted).toHaveBeenCalledWith(file);
    expect(onFileRejected).not.toHaveBeenCalled();
  });

  it("an upper-case .PDF with an empty type is accepted", async () => {
    const user = userEvent.setup({ applyAccept: false });
    const { input, onFileAccepted, onFileRejected } = renderDropzone();
    const file = new File([new Uint8Array([37, 80, 68, 70, 45])], "SCAN.PDF", {
      type: "",
    });
    await user.upload(input, file);
    expect(onFileAccepted).toHaveBeenCalledWith(file);
    expect(onFileRejected).not.toHaveBeenCalled();
  });

  it("a non-PDF is rejected with FILE_NOT_PDF before any upload", async () => {
    const user = userEvent.setup({ applyAccept: false });
    const { input, onFileAccepted, onFileRejected } = renderDropzone();
    await user.upload(
      input,
      new File(["png"], "photo.png", { type: "image/png" }),
    );
    expect(onFileRejected).toHaveBeenCalledTimes(1);
    expect(onFileRejected).toHaveBeenCalledWith("FILE_NOT_PDF");
    expect(onFileAccepted).not.toHaveBeenCalled();
  });

  it("a PDF over maxBytes is rejected with FILE_TOO_LARGE", async () => {
    const user = userEvent.setup();
    const { input, onFileAccepted, onFileRejected } = renderDropzone();
    const big = pdfFile("big.pdf");
    Object.defineProperty(big, "size", { value: uploadConfig.maxBytes + 1 });
    await user.upload(input, big);
    expect(onFileRejected).toHaveBeenCalledWith("FILE_TOO_LARGE");
    expect(onFileAccepted).not.toHaveBeenCalled();
  });

  it("an empty (0-byte) PDF is rejected with FILE_NOT_PDF", async () => {
    const user = userEvent.setup();
    const { input, onFileAccepted, onFileRejected } = renderDropzone();
    await user.upload(
      input,
      new File([], "empty.pdf", { type: "application/pdf" }),
    );
    expect(onFileRejected).toHaveBeenCalledWith("FILE_NOT_PDF");
    expect(onFileAccepted).not.toHaveBeenCalled();
  });

  it("picking two files in a row reports each one", async () => {
    const user = userEvent.setup();
    const { input, onFileAccepted } = renderDropzone();
    const first = pdfFile("a.pdf");
    const second = pdfFile("b.pdf");
    await user.upload(input, first);
    await user.upload(input, second);
    expect(onFileAccepted).toHaveBeenNthCalledWith(1, first);
    expect(onFileAccepted).toHaveBeenNthCalledWith(2, second);
  });
});

describe("UploadDropzone — drag and drop", () => {
  it("dropping a valid PDF calls onFileAccepted", () => {
    const { dropzone, onFileAccepted, onFileRejected } = renderDropzone();
    const file = pdfFile();
    fireEvent.dragEnter(dropzone, dataTransfer([file]));
    fireEvent.dragOver(dropzone, dataTransfer([file]));
    fireEvent.drop(dropzone, dataTransfer([file]));
    expect(onFileAccepted).toHaveBeenCalledTimes(1);
    expect(onFileAccepted).toHaveBeenCalledWith(file);
    expect(onFileRejected).not.toHaveBeenCalled();
  });

  it("dropping a .txt is rejected with FILE_NOT_PDF", () => {
    const { dropzone, onFileAccepted, onFileRejected } = renderDropzone();
    const txt = new File(["hello"], "notes.txt", { type: "text/plain" });
    fireEvent.dragOver(dropzone, dataTransfer([txt]));
    fireEvent.drop(dropzone, dataTransfer([txt]));
    expect(onFileRejected).toHaveBeenCalledWith("FILE_NOT_PDF");
    expect(onFileAccepted).not.toHaveBeenCalled();
  });

  it("only the first dropped file is used", () => {
    const { dropzone, onFileAccepted } = renderDropzone();
    const first = pdfFile("first.pdf");
    fireEvent.drop(dropzone, dataTransfer([first, pdfFile("second.pdf")]));
    expect(onFileAccepted).toHaveBeenCalledTimes(1);
    expect(onFileAccepted).toHaveBeenCalledWith(first);
  });

  it("a drop with no files calls neither callback", () => {
    const { dropzone, onFileAccepted, onFileRejected } = renderDropzone();
    fireEvent.drop(dropzone, dataTransfer([]));
    expect(onFileAccepted).not.toHaveBeenCalled();
    expect(onFileRejected).not.toHaveBeenCalled();
  });

  it("dragover and drop prevent the browser default (so the PDF isn't opened)", () => {
    const { dropzone } = renderDropzone();
    const file = pdfFile();
    expect(fireEvent.dragOver(dropzone, dataTransfer([file]))).toBe(false);
    expect(fireEvent.drop(dropzone, dataTransfer([file]))).toBe(false);
  });

  it('sets data-drag-active="true" while dragging and clears it on dragLeave', () => {
    const { dropzone } = renderDropzone();
    const file = pdfFile();
    expect(dropzone).not.toHaveAttribute("data-drag-active", "true");
    fireEvent.dragEnter(dropzone, dataTransfer([file]));
    expect(dropzone).toHaveAttribute("data-drag-active", "true");
    fireEvent.dragOver(dropzone, dataTransfer([file]));
    expect(dropzone).toHaveAttribute("data-drag-active", "true");
    fireEvent.dragLeave(dropzone, dataTransfer([file]));
    expect(dropzone).not.toHaveAttribute("data-drag-active", "true");
  });

  it("clears data-drag-active after a drop", () => {
    const { dropzone } = renderDropzone();
    const file = pdfFile();
    fireEvent.dragEnter(dropzone, dataTransfer([file]));
    fireEvent.dragOver(dropzone, dataTransfer([file]));
    expect(dropzone).toHaveAttribute("data-drag-active", "true");
    fireEvent.drop(dropzone, dataTransfer([file]));
    expect(dropzone).not.toHaveAttribute("data-drag-active", "true");
  });
});

describe("UploadDropzone — keyboard and click", () => {
  it("Tab focuses the dropzone; Enter and then Space each open the file picker once", async () => {
    const user = userEvent.setup();
    const click = vi
      .spyOn(HTMLInputElement.prototype, "click")
      .mockImplementation(() => undefined);
    const { dropzone } = renderDropzone();

    await user.tab();
    expect(dropzone).toHaveFocus();

    await user.keyboard("{Enter}");
    expect(click).toHaveBeenCalledTimes(1);

    await user.keyboard(" ");
    expect(click).toHaveBeenCalledTimes(2);
  });

  it("the hidden input is skipped by Tab", async () => {
    const user = userEvent.setup();
    const { dropzone, input } = renderDropzone();
    await user.tab();
    expect(dropzone).toHaveFocus();
    await user.tab();
    expect(input).not.toHaveFocus();
  });

  it("a mouse click on the dropzone opens the file picker", async () => {
    const user = userEvent.setup();
    const click = vi
      .spyOn(HTMLInputElement.prototype, "click")
      .mockImplementation(() => undefined);
    const { dropzone } = renderDropzone();
    await user.click(dropzone);
    expect(click).toHaveBeenCalledTimes(1);
  });
});
