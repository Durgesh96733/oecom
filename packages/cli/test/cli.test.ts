import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseCliArgs, UsageError } from "../src/args.js";
import { main } from "../src/index.js";

describe("parseCliArgs", () => {
  it("parses flags", () => {
    expect(parseCliArgs(["shop", "--yes", "--dry-run"])).toMatchObject({ projectName: "shop", yes: true, dryRun: true });
  });
  it.each([
    [["--unknown"]],
    [["a", "b"]],
    [["../evil"]],
    [["Evil"]],
    [["x;rm -rf ~"]],
    [["--yes", "--config", "a.json"]],
    [["--template", "x".repeat(2000)]],
  ])("rejects %j", (argv) => {
    expect(() => parseCliArgs(argv)).toThrow(UsageError);
  });
});

describe("main (non-interactive)", () => {
  let cwd: string;
  const orig = process.cwd();
  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), "cli-"));
    process.chdir(cwd);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => {
    process.chdir(orig);
    vi.restoreAllMocks();
  });

  it("--yes writes a valid store.config.json and nothing else", async () => {
    expect(await main(["shop", "--yes"])).toBe(0);
    const cfg = JSON.parse(readFileSync(join(cwd, "shop/store.config.json"), "utf8"));
    expect(cfg.resolved.modules.map((m: { id: string }) => m.id)).toContain("physical-goods");
  });

  it("--dry-run writes nothing", async () => {
    expect(await main(["shop", "--yes", "--dry-run"])).toBe(0);
    expect(existsSync(join(cwd, "shop"))).toBe(false);
  });

  it("refuses to overwrite an existing non-empty folder", async () => {
    expect(await main(["shop", "--yes"])).toBe(0);
    expect(await main(["shop", "--yes"])).toBe(1);
  });

  it("--config with a malicious file fails closed", async () => {
    writeFileSync(join(cwd, "evil.json"), '{"__proto__":{"isAdmin":true}}');
    expect(await main(["--config", "evil.json"])).toBe(1);
    expect(({} as Record<string, unknown>)["isAdmin"]).toBeUndefined();
  });

  it("--config round-trips a generated config", async () => {
    expect(await main(["shop", "--yes"])).toBe(0);
    const cfg = readFileSync(join(cwd, "shop/store.config.json"), "utf8");
    writeFileSync(join(cwd, "in.json"), cfg.replace('"name": "shop"', '"name": "shop-two"'));
    expect(await main(["--config", "in.json"])).toBe(0);
    expect(existsSync(join(cwd, "shop-two/store.config.json"))).toBe(true);
  });

  it("custom template without --trust-template fails non-interactively", async () => {
    expect(await main(["shop", "--yes", "--template", `github:acme/tpl#${"a".repeat(40)}`])).toBe(1);
  });

  it("unpinned GitHub template is refused", async () => {
    expect(await main(["shop", "--yes", "--template", "github:acme/tpl#main"])).toBe(1);
  });

  it("no TTY and no --yes/--config exits with usage error", async () => {
    expect(await main(["shop"])).toBe(2);
  });
});
