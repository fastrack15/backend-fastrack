import { Router } from "express";
import {
  createIssueRow,
  getIssueAccess,
  deleteIssueRow,
  listIssueHistory,
  listIssueRows,
  listRuasRows,
  listKontrakRows,
  updateIssueRow,
} from "../controllers/issue.controller.js";
import {
  authenticate,
  authorizePages,
  authorizeRoles,
} from "../middleware/auth.middleware.js";

const router = Router();
router.use(authenticate, authorizePages("issue"));

router.get("/access", getIssueAccess);
router.get("/ruas", listRuasRows);
router.get("/kontrak", listKontrakRows);
router.get("/", listIssueRows);
const blockGuestWrite = (req, res, next) => {
  if (
    String(req.user?.username ?? "")
      .trim()
      .toLowerCase() === "guest"
  ) {
    return res.status(403).json({
      success: false,
      message: "Akun Guest hanya memiliki akses baca.",
    });
  }
  next();
};

router.post("/", blockGuestWrite, createIssueRow);
router.get("/:issueKey/history", listIssueHistory);
router.put("/:issueKey", blockGuestWrite, updateIssueRow);
router.delete("/:issueKey", authorizeRoles("superadmin"), deleteIssueRow);

export default router;
