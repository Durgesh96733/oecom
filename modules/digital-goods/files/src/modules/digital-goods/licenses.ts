import "server-only";
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { env } from "@/lib/env";

/**
 * License keys (csprng-license-keys, field-encryption-at-rest).
 * 25 symbols from a 32-symbol alphabet = 125 bits from crypto.randomBytes. 256 is a multiple of 32,
 * so `byte & 31` has no modulo bias. Stored as SHA-256 (lookup) + AES-256-GCM (shown to the owner).
 */
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // no 0/O/1/I
// Written out in full (no nested quantifier): fixed length, linear time.
export const KEY_RE = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{5}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{5}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{5}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{5}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{5}$/;

export function generateLicenseKey(): string {
  const bytes = randomBytes(25);
  let s = "";
  for (let i = 0; i < 25; i++) s += ALPHABET[(bytes[i] ?? 0) & 31];
  return s.match(/.{5}/g)?.join("-") ?? s;
}

export function normaliseKey(input: string): string {
  return input.toUpperCase().replace(/\s+/g, "");
}

export const hashLicenseKey = (key: string) => createHash("sha256").update(`license:v1:${normaliseKey(key)}`).digest("hex");

function aesKey(): Buffer {
  return Buffer.from(hkdfSync("sha256", env()["DOWNLOAD_SIGNING_SECRET"] as string, "oecom-license-keys", "aes-256-gcm v1", 32));
}

export function encryptLicenseKey(key: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", aesKey(), iv);
  const ct = Buffer.concat([cipher.update(key, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}

export function decryptLicenseKey(stored: string): string | null {
  const [v, iv, tag, ct] = stored.split(".");
  if (v !== "v1" || !iv || !tag || !ct) return null;
  try {
    // Fixed 16-byte tag: Node would otherwise accept truncated tags (4+ bytes) and make forgery easier.
    const d = createDecipheriv("aes-256-gcm", aesKey(), Buffer.from(iv, "base64url"), { authTagLength: 16 });
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
