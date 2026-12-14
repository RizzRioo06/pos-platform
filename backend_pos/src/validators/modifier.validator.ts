import { z } from "zod";

const toNumber = (value: unknown) => {
  if (typeof value === "string" && value.trim() !== "") {
    return Number(value);
  }
  return value;
};

const toBoolean = (value: unknown) => {
  if (typeof value === "string") {
    return value === "true" || value === "1";
  }
  return value;
};

export const createModifierGroupSchema = z.object({
  nameEn: z.string().min(1),
  nameMy: z.string().min(1).optional(),
  nameTh: z.string().min(1).optional(),
});

export const updateModifierGroupSchema = z
  .object({
    nameEn: z.string().min(1).optional(),
    nameMy: z.string().min(1).optional(),
    nameTh: z.string().min(1).optional(),
    isActive: z.preprocess(toBoolean, z.boolean()).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required",
  });

export const createModifierOptionSchema = z.object({
  nameEn: z.string().min(1),
  nameMy: z.string().min(1).optional(),
  nameTh: z.string().min(1).optional(),
  extraPrice: z.preprocess(toNumber, z.number().nonnegative()).optional(),
  orderIndex: z.preprocess(toNumber, z.number().int().nonnegative()).optional(),
});

export const updateModifierOptionSchema = z
  .object({
    nameEn: z.string().min(1).optional(),
    nameMy: z.string().min(1).optional(),
    nameTh: z.string().min(1).optional(),
    extraPrice: z.preprocess(toNumber, z.number().nonnegative()).optional(),
    orderIndex: z.preprocess(toNumber, z.number().int().nonnegative()).optional(),
    isActive: z.preprocess(toBoolean, z.boolean()).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required",
  });

const modifierGroupAssignmentSchema = z.object({
  modifierGroupId: z.string().uuid(),
  minSelection: z.preprocess(toNumber, z.number().int().min(0)).optional(),
  maxSelection: z.preprocess(toNumber, z.number().int().min(0)).optional(),
  defaultModifierOptionId: z.string().uuid().nullable().optional(),
});

export const assignModifierGroupsSchema = z
  .object({
    modifierGroupIds: z.array(z.string().uuid()).optional(),
    assignments: z.array(modifierGroupAssignmentSchema).optional(),
  })
  .refine((data) => data.modifierGroupIds !== undefined || data.assignments !== undefined, {
    message: "Provide modifierGroupIds or assignments",
  })
  .refine((data) => !(data.modifierGroupIds !== undefined && data.assignments !== undefined), {
    message: "Provide either modifierGroupIds or assignments, not both",
  });
