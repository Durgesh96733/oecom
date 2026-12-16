import { describe, expect, it } from "vitest";
import { ATTRIBUTES } from "@/generated/attributes";
import { describeAttributes, FILTERABLE, parseFilters } from "@/lib/attributes";

/** niche-electronics: the pack's declarations reach the store intact, and every declared value is safe. Shared logic: core-attributes. */
const KEYS = ["brand", "connectivity", "warranty", "power", "condition"];
const SAFE = /^[A-Za-z0-9][A-Za-z0-9 .+/-]{0,29}$/;

describe("NCH-01/02 niche-electronics attributes", () => {
  it("declares exactly this pack's attributes", () => {
    expect(ATTRIBUTES.map((a) => a.key)).toEqual(KEYS);
  });

  it("every filterable value round-trips through the filter parser; anything else is dropped", () => {
    for (const def of FILTERABLE) {
      for (const v of def.values ?? []) {
        expect(v).toMatch(SAFE);
        expect(parseFilters({ [def.key]: v })).toEqual([{ key: def.key, value: v }]);
        expect(parseFilters({ [def.key]: `${v}<script>` })).toEqual([]);
        expect(parseFilters({ [def.key]: v.toLowerCase() === v ? v.toUpperCase() : v.toLowerCase() })).toEqual([]);
      }
    }
  });

  it("markup stored under a declared text attribute is returned as plain text, never as HTML", () => {
    const text = ATTRIBUTES.find((a) => a.type === "text");
    if (!text) return;
    const [row] = describeAttributes([{ key: text.key, value: "<script>alert(1)</script>" }]);
    expect(row?.value).toBe("<script>alert(1)</script>"); // rendered by React as text (see core-attributes)
  });
});
