import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { ATTRIBUTES } from "@/generated/attributes";
import { describeAttributes, FILTERABLE, MAX_FILTERS, parseFilters, whereForFilters } from "@/lib/attributes";
import { db } from "@/lib/db";
import { product } from "../helpers";

const SAFE = /^[A-Za-z0-9][A-Za-z0-9 .+/-]{0,29}$/;

describe("CORE-20 niche attributes and catalog filters", () => {
  it("only declared, filterable keys with declared values become filters; everything else is ignored", () => {
    expect(parseFilters({})).toEqual([]);
    expect(parseFilters({ constructor: "x", __proto__: "y", unknownKey: "M", "attributes.some": "1" })).toEqual([]);
    for (const def of FILTERABLE) {
      const v = def.values?.[0] as string;
      expect(parseFilters({ [def.key]: v })).toEqual([{ key: def.key, value: v }]);
      for (const bad of ["<script>alert(1)</script>", `${v}' OR 1=1--`, "", " ", "x".repeat(500)]) expect(parseFilters({ [def.key]: bad })).toEqual([]);
      expect(parseFilters({ [def.key]: [v, "<b>"] })).toEqual([{ key: def.key, value: v }]);
    }
  });

  it(`at most ${MAX_FILTERS} filters are applied, as AND-ed relation filters (no raw SQL)`, () => {
    const many = Object.fromEntries(FILTERABLE.map((d) => [d.key, d.values?.[0] as string]));
    expect(parseFilters(many).length).toBe(Math.min(FILTERABLE.length, MAX_FILTERS));
    expect(whereForFilters([])).toEqual({});
    expect(whereForFilters([{ key: "k", value: "v" }])).toEqual({ AND: [{ attributes: { some: { key: "k", value: "v" } } }] });
  });

  it("declared values are restricted to a safe character set (schema-enforced)", () => {
    for (const a of ATTRIBUTES) for (const v of a.values ?? []) expect(v).toMatch(SAFE);
  });

  it("product pages show only declared keys and valid values; values are escaped text", async () => {
    const p = await product();
    const def = ATTRIBUTES[0];
    await db.productAttribute.createMany({ data: [{ productId: p.id, key: "evil", value: "<img src=x onerror=alert(1)>" }, ...(def ? [{ productId: p.id, key: def.key, value: def.type === "enum" ? (def.values?.[0] as string) : def.type === "number" ? "12" : "<b>bold</b>" }] : [])] });
    const rows = await db.productAttribute.findMany({ where: { productId: p.id }, select: { key: true, value: true } });
    const shown = describeAttributes(rows);
    expect(shown.map((r) => r.key)).not.toContain("evil");
    const { default: AttributeTable } = await import("@/components/slots/AttributeTable");
    const html = renderToStaticMarkup(createElement("div", null, await AttributeTable({ product: { id: p.id } })));
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<b>");
    if (!def) expect(shown).toEqual([]);
  });

  it("an invalid stored enum or number value is not displayed", () => {
    const e = ATTRIBUTES.find((a) => a.type === "enum");
    const n = ATTRIBUTES.find((a) => a.type === "number");
    if (e) expect(describeAttributes([{ key: e.key, value: "not-allowed-value" }])).toEqual([]);
    if (n) expect(describeAttributes([{ key: n.key, value: "12; drop" }])).toEqual([]);
  });

  it("filtering returns only matching products", async () => {
    const def = FILTERABLE[0];
    if (!def) return;
    const [a, b] = [await product(), await product()];
    const [v1, v2] = [def.values?.[0] as string, (def.values?.[1] ?? def.values?.[0]) as string];
    await db.productAttribute.createMany({ data: [{ productId: a.id, key: def.key, value: v1 }, { productId: b.id, key: def.key, value: v2 === v1 ? "other" : v2 }] });
    const found = await db.product.findMany({ where: { id: { in: [a.id, b.id] }, ...whereForFilters(parseFilters({ [def.key]: v1 })) }, select: { id: true } });
    expect(found.map((x) => x.id)).toEqual([a.id]);
  });
});
