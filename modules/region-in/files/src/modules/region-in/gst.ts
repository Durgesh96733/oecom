import "server-only";

/**
 * GST helpers (India). Prices INCLUDE GST (D16): the tax is broken out of each line total on the
 * invoice, never added on top. All integer arithmetic in paise; rates in basis points (1800 = 18%).
 */
export const GST_RATES_BP = [0, 25, 300, 500, 1200, 1800, 2800] as const;

/** GST state codes (first two digits of a GSTIN) and the names/abbreviations used in addresses. */
export const STATES: Readonly<Record<string, readonly string[]>> = {
  "01": ["Jammu and Kashmir", "JK"], "02": ["Himachal Pradesh", "HP"], "03": ["Punjab", "PB"], "04": ["Chandigarh", "CH"],
  "05": ["Uttarakhand", "UK", "UT"], "06": ["Haryana", "HR"], "07": ["Delhi", "DL"], "08": ["Rajasthan", "RJ"],
  "09": ["Uttar Pradesh", "UP"], "10": ["Bihar", "BR"], "11": ["Sikkim", "SK"], "12": ["Arunachal Pradesh", "AR"],
  "13": ["Nagaland", "NL"], "14": ["Manipur", "MN"], "15": ["Mizoram", "MZ"], "16": ["Tripura", "TR"],
  "17": ["Meghalaya", "ML"], "18": ["Assam", "AS"], "19": ["West Bengal", "WB"], "20": ["Jharkhand", "JH"],
  "21": ["Odisha", "OD", "OR"], "22": ["Chhattisgarh", "CG"], "23": ["Madhya Pradesh", "MP"], "24": ["Gujarat", "GJ"],
  "26": ["Dadra and Nagar Haveli and Daman and Diu", "DN", "DD"], "27": ["Maharashtra", "MH"], "29": ["Karnataka", "KA"],
  "30": ["Goa", "GA"], "31": ["Lakshadweep", "LD"], "32": ["Kerala", "KL"], "33": ["Tamil Nadu", "TN"], "34": ["Puducherry", "PY"],
  "35": ["Andaman and Nicobar Islands", "AN"], "36": ["Telangana", "TS", "TG"], "37": ["Andhra Pradesh", "AP"], "38": ["Ladakh", "LA"],
};

const GSTIN_RE = /^(\d{2})[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const B36 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** Format, a known state code, and the GSTIN check digit (mod-36 weighted checksum). */
export function isValidGstin(input: string): boolean {
  const g = input.trim().toUpperCase();
  const m = GSTIN_RE.exec(g);
  if (!m || !Object.prototype.hasOwnProperty.call(STATES, m[1] as string)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const p = B36.indexOf(g[i] as string) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return B36[(36 - (sum % 36)) % 36] === g[14];
}

export const gstinState = (gstin: string) => gstin.slice(0, 2);

/** State code from an address region ("Maharashtra", "MH", "maharashtra "), or null. */
export function stateFromRegion(region: string | null | undefined): string | null {
  const r = (region ?? "").trim().toLowerCase();
  if (!r) return null;
  for (const [code, names] of Object.entries(STATES)) if (names.some((n) => n.toLowerCase() === r)) return code;
  return null;
}

/** Splits a GST-inclusive amount: taxable value + tax, rounding half up on the taxable value. */
export function splitInclusive(grossMinor: number, rateBp: number): { taxable: number; tax: number } {
  if (!Number.isSafeInteger(grossMinor) || grossMinor < 0 || !(GST_RATES_BP as readonly number[]).includes(rateBp)) throw new Error("invalid GST input");
  const taxable = Math.floor((grossMinor * 10_000 + Math.floor((10_000 + rateBp) / 2)) / (10_000 + rateBp));
  return { taxable, tax: grossMinor - taxable };
}

/** Within the seller's state: CGST + SGST (half each, SGST takes the odd paisa); otherwise IGST. */
export function splitTax(tax: number, intraState: boolean) {
  if (!intraState) return { cgst: 0, sgst: 0, igst: tax };
  const cgst = Math.floor(tax / 2);
  return { cgst, sgst: tax - cgst, igst: 0 };
}

/** Indian financial year (April–March) of a date, e.g. 2026-12-08 -> "2026-27". Uses IST. */
export function financialYear(d: Date): string {
  const ist = new Date(d.getTime() + 330 * 60_000);
  const y = ist.getUTCMonth() >= 3 ? ist.getUTCFullYear() : ist.getUTCFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
}
