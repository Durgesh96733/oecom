import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { ExecError, installArgs, planInvocation, render, RenderError, runPackageManager, type ExecFileFn } from "../../src/index.js";

describe("render — logic-less, no code execution (SR-B-01, D5)", () => {
  const vars = new Map([["store.name", "Bob's <Shop> & \"Co\""], ["slug", "my-store"], ["evil", "${process.exit()}`</script>"]]);

  it("substitutes known keys with context escaping", () => {
    expect(render("<h1>{{ store.name }}</h1>", vars, "html")).toBe("<h1>Bob&#39;s &#60;Shop&#62; &#38; &#34;Co&#34;</h1>");
    expect(render("const n = '{{store.name}}';", vars, "js-string")).not.toMatch(/'s|<Shop>/);
    expect(render("const e = `{{evil}}`;", vars, "js-string")).not.toMatch(/\$\{|`<|<\/script/);
    expect(render('{"name": {{store.name}}}', vars, "json")).toBe('{"name": "Bob\'s \\u003cShop\\u003e & \\"Co\\""}');
  });

  it.each([
    ["unknown variable", "{{nope}}"],
    ["prototype lookup", "{{constructor}}"],
    ["__proto__", "{{__proto__}}"],
    ["section", "{{#items}}x{{/items}}"],
    ["partial", "{{> header}}"],
    ["unescaped triple", "{{{slug}}}"],
    ["expression", "{{ slug + 1 }}"],
    ["function call", "{{ require('fs') }}"],
    ["unclosed", "{{slug"],
    ["stray close", "slug}}"],
  ])("rejects %s", (_n, tpl) => {
    expect(() => render(tpl, vars, "html")).toThrow(RenderError);
  });

  it("slug mode refuses non-slug values instead of inserting them raw", () => {
    expect(render("{{slug}}", vars, "slug")).toBe("my-store");
    expect(() => render("{{store.name}}", vars, "slug")).toThrow(RenderError);
  });

  it("property: html mode never lets a value introduce markup characters", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }), (v) => {
        const out = render("<p>{{x}}</p>", new Map([["x", v]]), "html");
        expect(out.slice(3, -4)).not.toMatch(/[<>"'`]/);
      }),
      { numRuns: 2000 },
    );
  });

  it("property: js-string output always round-trips as a JS string literal", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }), (v) => {
        const lit = render('"{{x}}"', new Map([["x", v]]), "js-string");
        expect(JSON.parse(lit.replace(/\\u0027/g, "'").replace(/\\u0060/g, "`").replace(/\\u0024/g, "$"))).toBe(v);
      }),
      { numRuns: 2000 },
    );
  });
});

describe("exec — no shell, allowlisted argv (SR-B-06, SR-B-07)", () => {
  it("install never runs lifecycle scripts unless explicitly allowed", () => {
    expect(installArgs("pnpm", { allowScripts: false })).toContain("--ignore-scripts");
    expect(installArgs("npm", { allowScripts: false })).toContain("--ignore-scripts");
    expect(installArgs("pnpm", { allowScripts: true })).not.toContain("--ignore-scripts");
  });

  it.each(["; rm -rf ~", "$(whoami)", "`id`", "a b", "x\ny", "&&", "|", ">out", "'quoted'", "", "a".repeat(201)])("rejects argument %j", (arg) => {
    expect(() => planInvocation("pnpm", ["install", arg], {}, "linux")).toThrow(ExecError);
  });

  it("rejects package managers outside the allowlist", () => {
    expect(() => planInvocation("bash" as "pnpm", ["-c", "id"], {}, "linux")).toThrow(ExecError);
  });

  it("runs the package manager's JS entry through node when invoked via npm/pnpm create", () => {
    const inv = planInvocation("pnpm", ["install"], { npm_execpath: "/x/pnpm/bin/pnpm.cjs" }, "win32", "/usr/bin/node");
    expect(inv).toEqual({ file: "/usr/bin/node", args: ["/x/pnpm/bin/pnpm.cjs", "install"], display: "pnpm install" });
  });

  it("on Windows without a JS entry it refuses to use a shell and returns null (user runs it)", () => {
    expect(planInvocation("npm", ["install"], {}, "win32")).toBeNull();
  });

  it("ignores npm_execpath that does not belong to the chosen package manager", () => {
    expect(planInvocation("pnpm", ["install"], { npm_execpath: "/tmp/evil.cjs" }, "linux")).toEqual({ file: "pnpm", args: ["install"], display: "pnpm install" });
  });

  it("calls execFile with shell:false and ignore-scripts in the environment", async () => {
    const calls: Parameters<ExecFileFn>[] = [];
    const exec: ExecFileFn = async (...args) => { calls.push(args); return { stdout: "", stderr: "" }; };
    const r = await runPackageManager("pnpm", installArgs("pnpm", { allowScripts: false }), "/tmp/x", { allowScripts: false, exec, env: {}, platform: "linux" });
    expect(r.ran).toBe(true);
    const [file, args, opts] = calls[0] ?? [];
    expect(file).toBe("pnpm");
    expect(args).toEqual(["install", "--ignore-scripts"]);
    expect(opts?.shell).toBe(false);
    expect(opts?.env["npm_config_ignore_scripts"]).toBe("true");
  });
});
