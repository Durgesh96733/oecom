/**
 * Errors that may be shown to users. Anything else becomes a generic 500 with a request id
 * (generic-prod-errors): no stack traces, SQL, paths or library messages ever reach a response.
 */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly publicMessage: string,
    public readonly code = "error",
  ) {
    super(publicMessage);
    this.name = "AppError";
  }
}

export const badRequest = (msg = "The request is not valid.", code = "bad_request") => new AppError(400, msg, code);
export const unauthorized = () => new AppError(401, "Please sign in.", "unauthorized");
export const forbidden = () => new AppError(403, "You are not allowed to do that.", "forbidden");
/** Used for object-level denials too, so callers cannot learn whether another user's object exists. */
export const notFound = () => new AppError(404, "Not found.", "not_found");
export const conflict = (msg: string, code = "conflict") => new AppError(409, msg, code);
export const tooMany = (retryAfterSec: number) => new AppError(429, `Too many requests. Try again in ${retryAfterSec} seconds.`, "rate_limited");
