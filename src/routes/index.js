import { Router } from "express";
import { root } from "../controllers/health.controller.js";
import dashboardRoutes from "./dashboard.routes.js";
import defectRoutes from "./defect.routes.js";
import healthRoutes from "./health.routes.js";
import uploadRoutes from "./upload.routes.js";
import authRoutes from "./auth.routes.js";
import approvalRoutes from "./approval.routes.js";
import photoDeleteRoutes from "./photo-delete.routes.js";
import adminRoutes from "./admin.routes.js";
import issueRoutes from "./issue.routes.js";

const router = Router();

router.get("/", root);

router.use("/api/auth", authRoutes);
router.use("/api/health", healthRoutes);
router.use("/api/dashboard", dashboardRoutes);
router.use("/api/defects", defectRoutes);
router.use("/api/approved", approvalRoutes);
router.use("/api/photos", photoDeleteRoutes);
router.use("/uploads", uploadRoutes);
router.use("/api/admin", adminRoutes);
router.use("/api/issues", issueRoutes);

export default router;
