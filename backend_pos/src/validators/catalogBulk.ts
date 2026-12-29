import { z } from "zod";
import { money } from "./money";

export const maxCatalogImages = 20;
const row = z.strictObject({ id: z.uuid(), updatedAt: z.iso.datetime() });
const action = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("price"),
    unit: z.enum(["fixed", "percent"]),
    direction: z.enum(["increase", "decrease"]),
    value: money.positive(),
  }),
  z.strictObject({ kind: z.literal("category"), categoryId: z.uuid() }),
  z.strictObject({ kind: z.literal("availability"), enabled: z.boolean() }),
  z.strictObject({ kind: z.literal("kitchen"), enabled: z.boolean() }),
  z.strictObject({ kind: z.literal("track"), stock: z.int().min(0).max(2147483647) }),
  z.strictObject({ kind: z.literal("untrack") }),
  z.strictObject({ kind: z.literal("barcodes") }),
  z.strictObject({ kind: z.literal("archive") }),
  z.strictObject({ kind: z.literal("restore") }),
  z.strictObject({ kind: z.literal("removeImages") }),
  z.strictObject({
    kind: z.literal("images"),
    names: z
      .array(
        z
          .string()
          .max(80)
          .regex(/^[a-z0-9][a-z0-9._-]*\.(png|webp|jpe?g)$/i),
      )
      .min(1)
      .max(maxCatalogImages),
  }),
]);
export const bulkInput = z
  .strictObject({
    items: z.array(row).min(1).max(500),
    action,
  })
  .refine(
    ({ items }) => new Set(items.map((i) => i.id.toLowerCase())).size === items.length,
    "Select each item only once.",
  )
  .refine(
    ({ items, action }) => action.kind !== "images" || items.length === action.names.length,
    "Select one image per matching SKU.",
  );
export const bulkCommit = z.strictObject({
  input: bulkInput,
  preview: z.strictObject({
    id: z.uuid(),
    expiresAt: z.int(),
    version: z.string().regex(/^[a-f0-9]{64}$/),
    proof: z.string().regex(/^[a-f0-9]{64}$/),
  }),
});
export type BulkInput = z.infer<typeof bulkInput>;
export type BulkCommit = z.infer<typeof bulkCommit>;
