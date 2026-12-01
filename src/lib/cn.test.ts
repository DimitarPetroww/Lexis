import { describe, expect, it } from "vitest";
import { cn } from "@/lib/cn";

describe("cn", () => {
  it("drops falsy values and lets the later Tailwind class win", () => {
    const flag = false;
    expect(cn("p-2", flag && "x", "p-4")).toBe("p-4");
  });

  it("keeps non-conflicting classes and supports object syntax", () => {
    expect(cn("text-fg", { "font-semibold": true, hidden: false })).toBe(
      "text-fg font-semibold",
    );
  });
});
