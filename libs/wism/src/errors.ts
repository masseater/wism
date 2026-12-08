import { Schema } from "effect";

/**
 * Local alias of the Schema constructor for errors that carry a tag, used to declare wism's failure
 * class.
 */
const taggedError = Schema.TaggedError;

export class WismError extends taggedError<WismError, { readonly brand: unique symbol }>()(
  "WismError",
  {
    message: Schema.String,
  },
) {}

/**
 * Turns a failure of the native addon into a wism error whose message names what was being done.
 */
export const failedWith =
  (message: string) =>
  (cause: unknown): WismError =>
    WismError.make({ message: `${message}: ${String(cause)}` });
