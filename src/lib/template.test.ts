import { describe, expect, it } from "vitest";
import { fillTemplate } from "@/lib/template";

describe("fillTemplate", () => {
  it("replaces every occurrence of a repeated placeholder", () => {
    expect(fillTemplate("{a} and {a} and {b}", { a: "x", b: "y" })).toBe(
      "x and x and y",
    );
  });

  it("stringifies numbers", () => {
    expect(
      fillTemplate("max {maxMb} MB · {maxPages} pages", {
        maxMb: 10,
        maxPages: 20,
      }),
    ).toBe("max 10 MB · 20 pages");
  });

  it("leaves unknown placeholders intact", () => {
    expect(fillTemplate("{known} {unknown}", { known: "k" })).toBe(
      "k {unknown}",
    );
  });

  it("does not interpret replacement patterns in values", () => {
    expect(fillTemplate("cost {amount}", { amount: "$1 $& $$" })).toBe(
      "cost $1 $& $$",
    );
  });

  it("returns the template unchanged when there are no placeholders", () => {
    expect(fillTemplate("plain", { a: 1 })).toBe("plain");
  });
});
