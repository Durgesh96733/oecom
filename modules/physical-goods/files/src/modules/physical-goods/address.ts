import { z } from "zod";

/**
 * Address input (pii-minimization): only what a carrier needs. Every field is length-capped and
 * normalised; the country must be an ISO 3166-1 alpha-2 code from this list.
 */
export const COUNTRIES: readonly string[] = (
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ " +
  "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR " +
  "GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP " +
  "KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT " +
  "MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW " +
  "SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG " +
  "UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW"
).split(" ");

const clean = (v: string) => v.normalize("NFC").replace(/[\p{Cc}\p{Cf}]/gu, "").replace(/\s+/gu, " ").trim();
const text = (max: number) => z.string().max(max * 2).transform(clean).pipe(z.string().min(1).max(max));
const optional = (max: number) => z.string().max(max * 2).transform(clean).pipe(z.string().max(max)).optional();

export const AddressInput = z
  .object({
    fullName: text(100),
    line1: text(120),
    line2: optional(120),
    city: text(80),
    region: optional(80),
    postalCode: z.string().max(40).transform(clean).pipe(z.string().regex(/^[A-Za-z0-9 -]{2,12}$/, "postal code is not valid")),
    country: z.string().refine((c) => COUNTRIES.includes(c), "unknown country"),
    phone: z.string().max(40).transform(clean).pipe(z.string().regex(/^\+?[0-9 ()-]{6,20}$/, "phone number is not valid")).optional(),
  })
  .strict();
export type AddressInput = z.output<typeof AddressInput>;

export const MAX_ADDRESSES = 20;
