// GENERATED from store.config.json at creation time.
export const STORE_NAME = "{{project.displayName}}";
export const STORE_CURRENCY = "{{project.currency}}";
export const STORE_LOCALE = "{{project.locale}}";
/** Home country, from the locale's region (e.g. en-IN -> IN). Used for domestic shipping. */
export const STORE_COUNTRY = new Intl.Locale(STORE_LOCALE).region ?? "US";
