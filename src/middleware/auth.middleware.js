import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

const normalizeRuas = (ruas) => {
  if (Array.isArray(ruas))
    return ruas.filter((item) => typeof item === "string" && item.trim());
  if (!ruas) return [];
  try {
    const parsed = JSON.parse(ruas);
    if (Array.isArray(parsed))
      return parsed.filter((item) => typeof item === "string" && item.trim());
  } catch (error) {
    // Mendukung token lama yang menyimpan satu nama ruas sebagai teks.
  }
  return typeof ruas === "string" && ruas.trim() ? [ruas.trim()] : [];
};

const normalizePages = (pages) => {
  if (Array.isArray(pages))
    return pages
      .filter((item) => typeof item === "string")
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean);
  if (!pages) return [];
  try {
    const parsed = JSON.parse(pages);
    if (Array.isArray(parsed)) return normalizePages(parsed);
  } catch {
    // Token lama atau nilai kosong: default semua halaman sesuai role.
  }
  return [];
};

export const authenticate = (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Token authentication tidak ditemukan",
      });
    }
    const token = authHeader.split(" ")[1];
    const decoded = jwt.verify(token, env.jwtSecret);
    req.user = {
      id: decoded.sub,
      username: decoded.username,
      role: decoded.role,
      ruas: normalizeRuas(decoded.ruas),
      pages: normalizePages(decoded.pages),
    };
    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Token tidak valid atau sudah kedaluwarsa",
    });
  }
};

// Middleware cek hak akses halaman berdasarkan claim pages pada token.
// Array kosong berarti semua halaman yang diizinkan oleh role. Superadmin selalu lolos.
export const authorizePages = (...requiredPages) => {
  return (req, res, next) => {
    if (String(req.user?.role ?? "").toLowerCase() === "superadmin")
      return next();
    const allowedPages = normalizePages(req.user?.pages);
    const hasAllPages = allowedPages.length === 0;
    const permitted =
      hasAllPages ||
      requiredPages.some((page) =>
        allowedPages.includes(String(page).toLowerCase()),
      );
    if (!permitted) {
      return res.status(403).json({
        success: false,
        message: "Anda tidak memiliki akses ke halaman ini.",
      });
    }
    next();
  };
};

// Middleware cek role
export const authorizeRoles = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "Anda tidak memiliki hak akses",
      });
    }

    next();
  };
};
