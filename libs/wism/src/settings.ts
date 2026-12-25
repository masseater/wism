import { Schema } from "effect";

/** @hime5 wism.settings.own */
export const OwnSchema = Schema.Struct({
  settings: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
});
