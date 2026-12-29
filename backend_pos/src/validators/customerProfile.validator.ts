import { z } from "zod";

const version = z.number().int().positive();
const id = z.string().uuid();
export const customerRef = z.strictObject({ id, version });
export type CustomerRef = z.infer<typeof customerRef>;
export const customerContact = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[^\p{Cc}]+$/u)
    .transform((value) => value.replace(/\s+/gu, " ")),
  phone: z
    .string()
    .trim()
    .max(40)
    .regex(/^\+?[0-9() .-]+$/)
    .refine(
      (value) => /^\d{5,15}$/.test(value.replace(/\D/g, "")),
      "Enter a phone number with 5–15 digits.",
    )
    .nullable(),
  email: z.string().trim().email().max(254).toLowerCase().nullable(),
});
export const customerEdit = customerContact.extend({ version, isActive: z.boolean() });
export const customerSearch = z.strictObject({
  search: z.string().trim().max(254).default(""),
  archived: z.boolean().default(false),
  cursor: id.optional(),
});
export const customerAssignment = z.strictObject({
  expectedLinkId: id.nullable(),
  customer: customerRef.nullable(),
});
