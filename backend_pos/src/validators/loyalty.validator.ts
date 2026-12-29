import { z } from "zod";
import { money } from "./money";

const revision = z.number().int().min(0).max(2147483647);
const name = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[^\p{Cc}]+$/u);
const points = z.number().int().min(0).max(99999999);
const uniqueNames = (rows: { name: string }[]) =>
  new Set(rows.map((row) => row.name.normalize("NFKC").toLowerCase())).size === rows.length;

export const tiers = z
  .array(z.strictObject({ name, points }))
  .min(1)
  .max(10)
  .refine(uniqueNames, "Tier names must be unique.")
  .refine(
    (rows) =>
      rows.every((row, i) => (i === 0 ? row.points === 0 : row.points > rows[i - 1]!.points)),
    "Start tiers at zero and use increasing thresholds.",
  );
export const rewards = z
  .array(z.strictObject({ name, points: points.positive() }))
  .max(30)
  .refine(uniqueNames, "Reward names must be unique.");
export const programInput = z.strictObject({
  version: revision,
  enabled: z.boolean(),
  spendPerPoint: money.min(1),
  tiers,
  rewards,
});
const expected = {
  programVersion: revision,
  memberVersion: revision,
  profileVersion: revision.positive(),
};
export const loyaltyCommand = z.discriminatedUnion("action", [
  z.strictObject({ ...expected, action: z.literal("ENROLL") }),
  z.strictObject({ ...expected, action: z.literal("PAUSE") }),
  z.strictObject({ ...expected, action: z.literal("RESUME") }),
  z.strictObject({ ...expected, action: z.literal("REDEEM"), reward: name }),
  z.strictObject({ ...expected, action: z.literal("UNDO"), entryId: revision.positive() }),
]);
export type LoyaltyCommand = z.infer<typeof loyaltyCommand>;
export type Program = z.infer<typeof programInput>;
