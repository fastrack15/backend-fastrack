import { Router } from "express";
import { approve, decline } from "../controllers/approval.controller.js";
import {
  authenticate,
  authorizeRoles,
  authorizePages,
} from "../middleware/auth.middleware.js";

const router = Router();
const approvalAccess = [
  authenticate,
  authorizePages("defect list"),
  authorizeRoles("admin", "superadmin"),
];

router.post("/:id/approve", ...approvalAccess, approve);
router.post("/:id/decline", ...approvalAccess, decline);

export default router;
