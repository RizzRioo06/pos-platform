import { Router } from "express";
import { z } from "zod";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";
import { listSuppliers, listProductReceipts, saveSupplier } from "../services/supplier.service";
import { successResponse } from "../utils/response";

const contact = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .transform((value) => value.replace(/\s+/gu, " ")),
  phone: z.string().trim().min(1).max(40).nullable().default(null),
  email: z.string().trim().email().max(254).nullable().default(null),
});
const editSupplier = contact.extend({
  version: z.number().int().positive(),
  isActive: z.boolean(),
  phone: contact.shape.phone.removeDefault(),
  email: contact.shape.email.removeDefault(),
});
const id = z.string().uuid();
const router = Router();
router.use(requireAuth, requireAdmin);
router.get("/", async (_req, res) => {
  successResponse(res, "Suppliers", await listSuppliers());
});
router.post("/", async (req, res) => {
  const supplier = await saveSupplier(contact.parse(req.body), req.user!.id);
  successResponse(res, "Supplier created", supplier, 201);
});
router.patch("/:id", async (req, res) => {
  const { version, isActive, ...data } = editSupplier.parse(req.body);
  const supplier = await saveSupplier(data, req.user!.id, {
    id: id.parse(req.params.id),
    version,
    isActive,
  });
  successResponse(res, "Supplier saved", supplier);
});
router.get("/receipts", async (req, res) => {
  const filter = z
    .strictObject({ supplierId: id.optional(), cursor: id.optional() })
    .parse(req.query);
  successResponse(res, "Product receipts", await listProductReceipts(filter));
});
export default router;
