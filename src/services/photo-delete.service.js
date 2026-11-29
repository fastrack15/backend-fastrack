import pool from "../config/db.js";
import { env } from "../config/env.js";
import fs from "node:fs/promises";
import path from "node:path";

const accessParams = (user) => [
  String(user?.role ?? "").toLowerCase() === "superadmin",
  Array.isArray(user?.ruas) ? user.ruas : [],
];

function safePhotoPath(storedPath, folder) {
  if (typeof storedPath !== "string" || !storedPath.trim()) return null;
  let normalized = storedPath.replaceAll("\\", "/");
  while (normalized.startsWith("/")) normalized = normalized.slice(1);
  if (normalized.startsWith("uploads/"))
    normalized = normalized.slice("uploads/".length);
  const segments = normalized.split("/");
  if (
    segments.length < 2 ||
    segments[0] !== folder ||
    segments.some(
      (s) =>
        !s || s === "." || s === ".." || s.includes("\\") || s.includes("\0"),
    )
  )
    return null;
  const root = path.resolve(env.uploadsDir);
  const target = path.resolve(root, normalized);
  if (!target.startsWith(root + path.sep)) return null;
  return target;
}

export async function deleteDefectPhoto(dataId, photoType, user) {
  if (!["progress", "perbaikan"].includes(photoType))
    throw new Error("Jenis foto tidak valid.");
  const client = await pool.connect();
  let photoPath;
  let photoId;
  try {
    await client.query("BEGIN");
    const field =
      photoType === "progress" ? "photo_progress" : "photo_perbaikan";
    const table =
      photoType === "progress" ? "table_progress" : "table_perbaikan";
    const locked = await client.query(
      `SELECT da.data_id, da.${field} AS photo_id
       FROM public.table_data da
       JOIN public.table_event eve ON eve.secret_id = da.event_id
       WHERE da.data_id = $1 AND da.delete_data = 0
         AND da.${field} IS NOT NULL
         AND ($2::boolean = TRUE OR eve.ruas = ANY($3::text[]))
       FOR UPDATE OF da`,
      [dataId, ...accessParams(user)],
    );
    if (!locked.rows[0]) {
      await client.query("ROLLBACK");
      return null;
    }
    photoId = locked.rows[0].photo_id;
    const photo = await client.query(
      `SELECT path FROM public.${table} WHERE id = $1 FOR UPDATE`,
      [photoId],
    );
    if (!photo.rows[0]) {
      await client.query("ROLLBACK");
      return null;
    }
    photoPath = photo.rows[0].path;
    const statusUpdate =
      photoType === "perbaikan"
        ? `status = CASE WHEN photo_progress IS NOT NULL THEN 'On Process' ELSE 'Open' END`
        : `status = CASE WHEN photo_perbaikan IS NOT NULL THEN 'Close' ELSE 'Open' END`;
    await client.query(
      `UPDATE public.table_data SET ${field} = NULL, ${statusUpdate} WHERE data_id = $1`,
      [dataId],
    );
    await client.query(`DELETE FROM public.${table} WHERE id = $1`, [photoId]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }

  let fileDeleted = false;
  const target = safePhotoPath(photoPath, photoType);
  if (target) {
    try {
      await fs.unlink(target);
      fileDeleted = true;
    } catch (error) {
      if (error.code !== "ENOENT")
        console.error(`Gagal menghapus file ${photoType}:`, error);
    }
  }
  return { data_id: dataId, photoType, photoDeleted: fileDeleted };
}
