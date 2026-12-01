import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TBody, TFoot, THead, Table, Td, Th, Tr } from "@/components/ui/Table";

function Example({ captionHidden }: { captionHidden?: boolean }) {
  return (
    <Table caption="Line items" captionHidden={captionHidden}>
      <THead>
        <Tr>
          <Th scope="col" sticky>
            Name
          </Th>
          <Th scope="col" numeric>
            Amount
          </Th>
        </Tr>
      </THead>
      <TBody>
        <Tr>
          <Th scope="row" sticky>
            Widget
          </Th>
          <Td numeric>10</Td>
        </Tr>
      </TBody>
      <TFoot>
        <Tr>
          <Th scope="row">Total</Th>
          <Td numeric>10</Td>
        </Tr>
      </TFoot>
    </Table>
  );
}

describe("Table", () => {
  it("wraps the table in a keyboard-scrollable region named by the caption", () => {
    render(<Example />);
    const region = screen.getByRole("region", { name: "Line items" });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(
      within(region).getByRole("table", { name: "Line items" }),
    ).toBeInTheDocument();
  });

  it("keeps the caption in the DOM when visually hidden", () => {
    render(<Example captionHidden />);
    expect(
      screen.getByRole("table", { name: "Line items" }),
    ).toBeInTheDocument();
  });

  it('Th scope="col" is a columnheader', () => {
    render(<Example />);
    expect(screen.getByRole("columnheader", { name: "Name" })).toHaveAttribute(
      "scope",
      "col",
    );
    expect(
      screen.getByRole("columnheader", { name: "Amount" }),
    ).toBeInTheDocument();
  });

  it('Th scope="row" is a rowheader', () => {
    render(<Example />);
    expect(screen.getByRole("rowheader", { name: "Widget" })).toHaveAttribute(
      "scope",
      "row",
    );
    expect(
      screen.getByRole("rowheader", { name: "Total" }),
    ).toBeInTheDocument();
  });

  it("Td renders cells", () => {
    render(<Example />);
    const row = screen.getByRole("rowheader", { name: "Widget" }).closest("tr");
    expect(row).not.toBeNull();
    expect(within(row as HTMLElement).getByRole("cell")).toHaveTextContent(
      "10",
    );
  });
});
