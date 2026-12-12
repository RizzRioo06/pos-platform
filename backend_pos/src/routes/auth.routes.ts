import { Router } from "express";
import rateLimit from "express-rate-limit";
import * as authController from "../controllers/auth.controller";
import { validate } from "../middleware/validate.middleware";
import {
  loginSchema,
  changePasswordSchema,
  createWaiterSchema,
  updateProfileSchema,
} from "../validators/auth.validator";
import { requireAdmin, requireAuth } from "../middleware/auth.middleware";

const router = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many login attempts. Please wait 15 minutes and try again.",
    errors: [],
  },
});

router.post("/login", loginLimiter, validate({ body: loginSchema }), authController.login);
router.get("/me", requireAuth, authController.me);
router.post("/logout", requireAuth, authController.logout);
router.patch(
  "/profile",
  requireAuth,
  requireAdmin,
  validate({ body: updateProfileSchema }),
  authController.updateProfile,
);
router.post(
  "/waiters",
  requireAuth,
  requireAdmin,
  validate({ body: createWaiterSchema }),
  authController.createWaiter,
);
router.patch(
  "/change-password",
  requireAuth,
  validate({ body: changePasswordSchema }),
  authController.changePassword,
);

export default router;
