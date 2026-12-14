import { Router } from "express";
import {
  createAdminEvent,
  createAdminUser,
  deleteAdminUser,
  deleteAdminEvent,
  listDeletedDefects,
  listEvents,
  listRuasOptions,
  restoreDeletedDefect,
  permanentlyDeleteDeletedDefect,
  updateAdminEvent,
  updateAdminUser,
  listUsers,
} from "../controllers/admin.controller.js";
import { authenticate, authorizeRoles } from "../middleware/auth.middleware.js";

const router = Router();

// Semua endpoint Admin Panel hanya dapat digunakan superadmin.
router.use(authenticate, authorizeRoles("superadmin"));

router.get("/restore", listDeletedDefects);
router.put("/restore/:dataId", restoreDeletedDefect);
router.delete("/restore/:dataId", permanentlyDeleteDeletedDefect);

router.get("/ruas", listRuasOptions);
router.get("/users", listUsers);
router.post("/users", createAdminUser);
router.put("/users/:userId", updateAdminUser);
router.delete("/users/:userId", deleteAdminUser);

router.get("/events", listEvents);
router.post("/events", createAdminEvent);
router.put("/events/:secretId", updateAdminEvent);
router.delete("/events/:secretId", deleteAdminEvent);

export default router;
