import { Router } from "express";
import {
  createIssueRow,
  deleteIssueRow,
  listIssueHistory,
  listIssueRows,
  updateIssueRow,
} from "../controllers/issue.controller.js";
import {
  authenticate,
  authorizePages,
  authorizeRoles,
} from "../middleware/auth.middleware.js";

const router = Router();
router.use(authenticate, authorizePages("issue"));

router.get("/", listIssueRows);
router.post("/", createIssueRow);
router.get("/:issueKey/history", listIssueHistory);
router.put("/:issueKey", updateIssueRow);
router.delete("/:issueKey", authorizeRoles("superadmin"), deleteIssueRow);

export default router;
