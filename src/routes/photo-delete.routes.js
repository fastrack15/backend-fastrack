import { Router } from "express";
import { removePhoto } from "../controllers/photo-delete.controller.js";
import { authenticate, authorizeRoles } from "../middleware/auth.middleware.js";
const router = Router();
router.delete(
  "/:dataId/:type",
  authenticate,
  authorizeRoles("admin", "superadmin"),
  removePhoto,
);
export default router;
