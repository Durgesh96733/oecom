import { mkdtempSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, isAbsolute } from "node:path";
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { assertSafeRelPath, createWritePlan, executeWritePlan, resolveInside, UnsafePathError } from "../../src/index.js";

const tmp = () => mkdtempSync(join(tmpdir(), "oecom-fs-"));

describe("assertSafeRelPath (SR-B-04)", () => {
  it.each([
    "../etc/passwd", "a/../../b", "..", ".", "a/./b", "/etc/passwd", "a//b", "", "a/", "\\windows\\system32", "a\\..\\b",
    "C:/Windows", "C:evil", "file.txt:stream", "a/\0b", "CON", "con.txt", "a/NUL", "lpt1.css", "COM9.png", "trailing.", "sp ace.txt",
    "$(whoami).css", "a`b`.css", "semi;colon", "~/.ssh/id_rsa", "%2e%2e/x", "a".repeat(201), Array(13).fill("d").join("/"),
    "caf\u0065\u0301.css", // decomposed é (not NFC)
  ])("rejects %j", (p) => {
    expect(() => assertSafeRelPath(p)).toThrow(UnsafePathError);
  });

  it.each(["app/(admin)/page.tsx", "app/orders/[id]/page.tsx", "styles/theme.css", "fonts/Inter-Bold.woff2", "a/b/c/d.e.f"])("accepts %j", (p) => {
    expect(assertSafeRelPath(p)).toBe(p);
  });

  it("property: anything accepted resolves strictly inside the root", () => {
    const root = join(tmpdir(), "jail-root");
    const segment = fc.stringMatching(/^[A-Za-z0-9._\-[\]()@+ /\\:~$%]{1,12}$/);
    fc.assert(
      fc.property(fc.array(fc.oneof(segment, fc.constantFrom("..", ".", "", "C:", "~")), { minLength: 1, maxLength: 6 }), (segs) => {
        const p = segs.join("/");
        try {
          const abs = resolveInside(root, p);
          const rel = relative(root, abs);
          expect(rel.startsWith("..")).toBe(false);
          expect(isAbsolute(rel)).toBe(false);
          expect(rel.length).toBeGreaterThan(0);
        } catch (e) {
          expect(e).toBeInstanceOf(UnsafePathError);
        }
      }),
      { numRuns: 5000 },
    );
  });
});

describe("write plan + executor", () => {
  it("writes files into a new directory", async () => {
    const root = join(tmp(), "out");
    const plan = createWritePlan(root, [{ path: "a/b.txt", content: "hi" }, { path: "c.json", content: "{}" }]);
    expect(await executeWritePlan(plan)).toEqual(["a/b.txt", "c.json"]);
    expect(readFileSync(join(root, "a/b.txt"), "utf8")).toBe("hi");
  });

  it("refuses case-insensitive duplicates (Windows/macOS collisions)", () => {
    expect(() => createWritePlan(tmp(), [{ path: "Readme.md", content: "" }, { path: "README.md", content: "" }])).toThrow(/duplicate/);
  });

  it("refuses a path that is both a file and a directory", () => {
    expect(() => createWritePlan(tmp(), [{ path: "a", content: "" }, { path: "a/b", content: "" }])).toThrow(/both a file and a directory/);
  });

  it("refuses to write into a non-empty directory (no overwrite)", async () => {
    const root = tmp();
    writeFileSync(join(root, "existing.txt"), "keep");
    await expect(executeWritePlan(createWritePlan(root, [{ path: "existing.txt", content: "overwrite" }]))).rejects.toThrow(/not empty/);
    expect(readFileSync(join(root, "existing.txt"), "utf8")).toBe("keep");
  });

  // Creating symlinks on Windows needs admin rights or Developer Mode; covered on Linux/macOS runners.
  it.skipIf(process.platform === "win32")("refuses a target that is a symlink", async () => {
    const base = tmp();
    mkdirSync(join(base, "real"));
    symlinkSync(join(base, "real"), join(base, "link"));
    await expect(executeWritePlan(createWritePlan(join(base, "link"), [{ path: "x.txt", content: "" }]))).rejects.toThrow(UnsafePathError);
  });

  it("enforces size and count limits before writing anything", () => {
    expect(() => createWritePlan(tmp(), [{ path: "big.bin", content: new Uint8Array(11) }], { maxFiles: 10, maxTotalBytes: 100, maxFileBytes: 10 })).toThrow(/too large/);
    expect(() => createWritePlan(tmp(), Array.from({ length: 3 }, (_, i) => ({ path: `f${i}`, content: "" })), { maxFiles: 2, maxTotalBytes: 100, maxFileBytes: 10 })).toThrow(/more than/);
  });

  it("traversal in a planned path never reaches the disk", () => {
    expect(() => createWritePlan(tmp(), [{ path: "../escape.txt", content: "x" }])).toThrow(UnsafePathError);
  });
});
