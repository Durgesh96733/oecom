/**
 * Runs once when the server starts. The environment is validated here and the process EXITS on any
 * missing, weak or unsafe setting (env-validation-at-boot), so a misconfigured store never serves
 * traffic and orchestrators see a clear failure instead of a hung process.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { env } = await import("./lib/env");
    try {
      env();
    } catch (e) {
      console.error(e instanceof Error ? e.message : "Invalid environment");
      process.exit(1);
    }
  }
}
