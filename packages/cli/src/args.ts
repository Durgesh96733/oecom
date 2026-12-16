import { parseArgs } from "node:util";
import { PROJECT_NAME_RE } from "@oecom/core";

export interface CliArgs {
  projectName?: string;
  yes: boolean;
  config?: string;
  template?: string;
  trustTemplate: boolean;
  dryRun: boolean;
  skipInstall: boolean;
  help: boolean;
  version: boolean;
}

export class UsageError extends Error {}

export const HELP = `Usage: npm create @oecom/store [project-name] [options]

Options
  --yes                 Use defaults for every question (non-interactive)
  --config <file>       Read answers from a store.config.json (non-interactive)
  --template <ref>      Built-in id, ./local-folder, or github:owner/repo#<40-char commit SHA>
  --trust-template      Required to use a custom template without an interactive confirmation
  --dry-run             Show what would be created; write nothing
  --skip-install        Write the project but do not install dependencies
  -h, --help            Show this help
  -v, --version         Show the version

Nothing is installed or executed without asking. No telemetry is collected.`;

/** Strict parsing: unknown flags are errors, values are length-capped, the project name is validated here. */
export function parseCliArgs(argv: readonly string[]): CliArgs {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      strict: true,
      options: {
        yes: { type: "boolean", short: "y", default: false },
        config: { type: "string" },
        template: { type: "string" },
        "trust-template": { type: "boolean", default: false },
        "dry-run": { type: "boolean", default: false },
        "skip-install": { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
        version: { type: "boolean", short: "v", default: false },
      },
    });
  } catch (e) {
    throw new UsageError(e instanceof Error ? e.message : "invalid arguments");
  }
  const { values, positionals } = parsed;
  if (positionals.length > 1) throw new UsageError("only one project name may be given");
  const name = positionals[0];
  if (name !== undefined && !PROJECT_NAME_RE.test(name)) {
    throw new UsageError("project name must use lowercase letters, digits and dashes, start with a letter, max 50 characters");
  }
  for (const [k, v] of Object.entries(values)) if (typeof v === "string" && v.length > 1024) throw new UsageError(`--${k} is too long`);
  if (values.yes && values.config) throw new UsageError("use either --yes or --config, not both");
  return {
    ...(name !== undefined ? { projectName: name } : {}),
    yes: values.yes ?? false,
    ...(values.config !== undefined ? { config: values.config } : {}),
    ...(values.template !== undefined ? { template: values.template } : {}),
    trustTemplate: values["trust-template"] ?? false,
    dryRun: values["dry-run"] ?? false,
    skipInstall: values["skip-install"] ?? false,
    help: values.help ?? false,
    version: values.version ?? false,
  };
}
