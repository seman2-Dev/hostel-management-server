import type { Schema } from "mongoose";

/**
 * Shapes JSON output to match the frontend types: `_id` becomes a string `id`,
 * `__v` is dropped and any `hide` fields (secrets, internals) are removed.
 */
export function jsonPlugin(schema: Schema, hide: string[] = []): void {
  schema.set("toJSON", {
    versionKey: false,
    transform: (_doc: unknown, ret: Record<string, unknown>) => {
      ret.id = String(ret._id);
      delete ret._id;
      for (const key of hide) delete ret[key];
      return ret;
    },
  });
}
