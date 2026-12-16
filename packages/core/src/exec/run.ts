import { execFile as nodeExecFile } from "node:child_process";
import { basename } from "node:path";

/**
 * The ONLY place the generator starts another process (decision D7, SR-B-06/07).
 * - argv arrays only, shell is never enabled, binaries are allowlisted
 * - every argument is checked against a strict pattern; nothing user-typed reaches argv
 *   except the already-validated project directory name, passed as cwd (not as an argument)
 * - lifecycle scripts are off unless the caller explicitly opts in after asking the user
 * - on Windows, .cmd shims would need a shell (Node refuses them without one since
 *   CVE-2024-27980), so we run the package manager's own JS entry with node instead, or
 *   print the command for the user to run
 */

export type PackageManager = "pnpm" | "npm";
const ARG_RE = /^[A-Za-z0-9@._/=:+-]{1,200}$/;

export class ExecError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExecError";
  }
}

export type ExecFileFn = (
  file: string,
  args: readonly string[],
  opts: { cwd: string; shell: false; timeout: number; maxBuffer: number; env: NodeJS.ProcessEnv; windowsHide: true },
) => Promise<{ stdout: string; stderr: string }>;

const defaultExecFile: ExecFileFn = (file, args, opts) =>
  new Promise((res, rej) => {
    nodeExecFile(file, [...args], opts, (err, stdout, stderr) => (err ? rej(err) : res({ stdout: String(stdout), stderr: String(stderr) })));
  });

export interface Invocation {
  file: string;
  args: string[];
  /** Shown to the user if we cannot run it ourselves. */
  display: string;
}

/** Decides how to launch the package manager without a shell. Returns null if it can't be done safely. */
export function planInvocation(
  pm: PackageManager,
  args: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  nodePath: string = process.execPath,
): Invocation | null {
  if (pm !== "pnpm" && pm !== "npm") throw new ExecError("package manager not allowed");
  for (const a of args) if (!ARG_RE.test(a)) throw new ExecError(`argument not allowed: ${JSON.stringify(a).slice(0, 60)}`);
  const display = [pm, ...args].join(" ");
  const execPath = env["npm_execpath"];
  if (execPath && /\.(c?js)$/.test(execPath) && basename(execPath).toLowerCase().startsWith(pm)) {
    return { file: nodePath, args: [execPath, ...args], display };
  }
  if (platform === "win32") return null;
  return { file: pm, args: [...args], display };
}

export function installArgs(pm: PackageManager, opts: { allowScripts: boolean }): string[] {
  const args = ["install"];
  if (!opts.allowScripts) args.push("--ignore-scripts");
  if (pm === "npm") args.push("--no-audit", "--no-fund");
  return args;
}

export async function runPackageManager(
  pm: PackageManager,
  args: readonly string[],
  cwd: string,
  opts: { allowScripts: boolean; exec?: ExecFileFn; env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform } = { allowScripts: false },
): Promise<{ ran: boolean; display: string }> {
  const env: NodeJS.ProcessEnv = { ...(opts.env ?? process.env) };
  if (!opts.allowScripts) env["npm_config_ignore_scripts"] = "true";
  const inv = planInvocation(pm, args, env, opts.platform);
  if (!inv) return { ran: false, display: [pm, ...args].join(" ") };
  await (opts.exec ?? defaultExecFile)(inv.file, inv.args, { cwd, shell: false, timeout: 10 * 60_000, maxBuffer: 16 * 1024 * 1024, env, windowsHide: true });
  return { ran: true, display: inv.display };
}
