import { Router } from "express";
import { defects } from "../controllers/dashboard.controller.js";
import { authenticate, authorizePages } from "../middleware/auth.middleware.js";

const router = Router();

// Semua endpoint dashboard wajib login
router.get("/defects", authenticate, authorizePages("defect list"), defects);

export default router;
