import "server-only";

/**
 * Structured JSON logger with redaction (pii-log-redaction). Keys that can hold credentials or
 * personal data are replaced, and e-mail addresses / bearer tokens inside free text are masked.
 */
const SENSITIVE_PARTS = ["password", "secret", "token", "authorization", "cookie", "apikey", "api_key", "card", "cvc", "iban", "email", "phone", "address"];
const SENSITIVE_EXACT = new Set(["ip", "name", "session", "otp", "code"]);
const isSensitiveKey = (k: string) => {
  const l = k.toLowerCase();
  return SENSITIVE_EXACT.has(l) || SENSITIVE_PARTS.some((p) => l.includes(p));
};
const EMAIL_IN_TEXT = /[^\s@<>"']{1,64}@[^\s@<>"']{1,255}/g;
// "Bearer <token>" (with the space) and provider key prefixes. Character classes do not overlap: linear time.
const BEARER_IN_TEXT = /\b(Bearer[ \t]+|whsec_|sk_(?:test|live)_|rk_(?:test|live)_)[A-Za-z0-9._~+/=-]*/g;

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[depth]";
  if (typeof value === "string") return value.replace(EMAIL_IN_TEXT, "[email]").replace(BEARER_IN_TEXT, "$1[redacted]");
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  if (value instanceof Error) return { name: value.name, message: redact(value.message, depth + 1) };
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = isSensitiveKey(k) ? "[redacted]" : redact(v, depth + 1);
    return out;
  }
  return value;
}

type Level = "debug" | "info" | "warn" | "error";
function write(level: Level, msg: string, fields: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ level, time: new Date().toISOString(), msg: redact(msg), ...(redact(fields) as object) });
  if (level === "error" || level === "warn") console.error(line);
  else console.log(line);
}

export const log = {
  debug: (m: string, f?: Record<string, unknown>) => (process.env.APP_ENV === "development" ? write("debug", m, f) : undefined),
  info: (m: string, f?: Record<string, unknown>) => write("info", m, f),
  warn: (m: string, f?: Record<string, unknown>) => write("warn", m, f),
  error: (m: string, f?: Record<string, unknown>) => write("error", m, f),
};
