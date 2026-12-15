import { Router } from "express";

import {
  deleteDefect,
  updateLocation,
  updateTarget,
} from "../controllers/defect.controller.js";

import {
  authenticate,
  authorizeRoles,
  authorizePages,
} from "../middleware/auth.middleware.js";

const router = Router();

const canManageDefect = authorizeRoles("superadmin", "admin");

router.put(
  "/:id/target",
  authenticate,
  authorizePages("defect list"),
  canManageDefect,
  updateTarget,
);

router.put(
  "/:id/location",
  authenticate,
  authorizePages("defect list"),
  canManageDefect,
  updateLocation,
);

router.put(
  "/:id/delete",
  authenticate,
  authorizePages("defect list"),
  canManageDefect,
  deleteDefect,
);

export default router;
