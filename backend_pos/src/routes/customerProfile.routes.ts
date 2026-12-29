import { Router } from "express";
import { z } from "zod";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";
import {
  assignCustomer,
  customerHistory,
  orderCustomer,
  saveCustomer,
  searchCustomers,
} from "../services/customerProfile.service";
import { successResponse } from "../utils/response";
import {
  customerAssignment,
  customerContact,
  customerEdit,
  customerSearch,
} from "../validators/customerProfile.validator";

const router = Router();
const id = z.string().uuid();
router.use(requireAuth, requireAdmin, (_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});
// Keep names and contact searches out of URLs and access logs.
router.post("/search", async (req, res) => {
  successResponse(res, "Customers", await searchCustomers(customerSearch.parse(req.body)));
});
router.post("/", async (req, res) => {
  successResponse(
    res,
    "Customer created",
    await saveCustomer(customerContact.parse(req.body), req.user!.id),
    201,
  );
});
router.patch("/:id", async (req, res) => {
  const { version, isActive, ...contact } = customerEdit.parse(req.body);
  successResponse(
    res,
    "Customer saved",
    await saveCustomer(contact, req.user!.id, { id: id.parse(req.params.id), version, isActive }),
  );
});
router.get("/:id", async (req, res) => {
  const { cursor } = z.strictObject({ cursor: id.optional() }).parse(req.query);
  successResponse(res, "Purchase history", await customerHistory(id.parse(req.params.id), cursor));
});
router.get("/orders/:orderId", async (req, res) => {
  successResponse(res, "Order customer", await orderCustomer(id.parse(req.params.orderId)));
});
router.put("/orders/:orderId", async (req, res) => {
  const { expectedLinkId, customer } = customerAssignment.parse(req.body);
  successResponse(
    res,
    "Order customer saved",
    await assignCustomer(id.parse(req.params.orderId), expectedLinkId, customer, req.user!.id),
  );
});
export default router;
