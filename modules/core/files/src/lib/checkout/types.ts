import type { z } from "zod";
import type { Actor } from "../session";

export interface StepContext {
  actor: Actor;
  cart: { id: string; userId: string | null; version: number };
  /** Data stored by earlier steps, keyed by step id. Server-side only. */
  data: Readonly<Record<string, unknown>>;
}

export interface StepHandler {
  /** Strict zod schema for the step's input. Unknown fields are rejected. */
  schema: z.ZodType;
  /** Validates against the database and returns what to store for this step. */
  handle(ctx: StepContext, input: unknown): Promise<Record<string, unknown>>;
}
