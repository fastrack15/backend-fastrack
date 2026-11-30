import pool from "../config/db.js";
import { env } from "../config/env.js";
import fs from "node:fs/promises";
import path from "node:path";

function accessClause(user) {
  return {
    all: String(user?.role ?? "").toLowerCase() === "superadmin",
    ruas: Array.isArray(user?.ruas) ? user.ruas : [],
  };
}

async function lockApproved(client, approvedId, user) {
  const access = accessClause(user);
  const result = await client.query(
    `SELECT app.id, app.nama, app.path, app.file_unique, app.created_at, app.id_data
     FROM public.table_approved app
     JOIN public.table_data da ON da.data_id = app.id_data
     JOIN public.table_event eve ON eve.secret_id = da.event_id
     WHERE app.id = $1
       AND da.delete_data = 0
       AND ($2::boolean = TRUE OR eve.ruas = ANY($3::text[]))
     FOR UPDATE OF app, da`,
    [approvedId, access.all, access.ruas],
  );
  return result.rows[0];
}

export async function approvePhoto(approvedId, user) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const pending = await lockApproved(client, approvedId, user);
    if (!pending) {
      await client.query("ROLLBACK");
      return null;
    }

    const inserted = await client.query(
      `INSERT INTO public.table_perbaikan (nama, path, file_unique_id, created_at)
       VALUES ($1, $2, $3, COALESCE($4, NOW()))
       RETURNING id, nama, path, file_unique_id, created_at`,
      [pending.nama, pending.path, pending.file_unique, pending.created_at],
    );

    await client.query(
      `UPDATE public.table_data
       SET photo_perbaikan = $1,
       status = 'Close'
       WHERE data_id = $2`,
      [inserted.rows[0].id, pending.id_data],
    );

    await client.query(`DELETE FROM public.table_approved WHERE id = $1`, [
      pending.id,
    ]);

    await client.query("COMMIT");
    return {
      data_id: pending.id_data,
      photo_perbaikan: inserted.rows[0].id,
      photo: inserted.rows[0],
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

function safeApprovedPhotoPath(storedPath) {
  if (typeof storedPath !== "string" || !storedPath.trim()) return null;
  let normalized = storedPath.replaceAll("\\\\", "/");
  while (normalized.startsWith("/")) normalized = normalized.slice(1);
  if (normalized.startsWith("uploads/"))
    normalized = normalized.slice("uploads/".length);
  const segments = normalized.split("/");
  if (segments.length < 2 || segments[0] !== "perbaikan") return null;
  if (
    segments.some(
      (segment) =>
        !segment ||
        segment === "." ||
        segment === ".." ||
        segment.includes("\\") ||
        segment.includes("\\0"),
    )
  )
    return null;

  const root = path.resolve(env.uploadsDir);
  const target = path.resolve(root, normalized);
  if (!target.startsWith(root + path.sep)) return null;
  return target;
}

export async function declinePhoto(approvedId, user) {
  const client = await pool.connect();
  let storedPath = null;
  let dataId = null;
  try {
    await client.query("BEGIN");
    const pending = await lockApproved(client, approvedId, user);
    if (!pending) {
      await client.query("ROLLBACK");
      return null;
    }
    storedPath = pending.path;
    dataId = pending.id_data;
    await client.query(`DELETE FROM public.table_approved WHERE id = $1`, [
      pending.id,
    ]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }

  let photoDeleted = false;
  const target = safeApprovedPhotoPath(storedPath);
  if (target) {
    try {
      await fs.unlink(target);
      photoDeleted = true;
    } catch (error) {
      if (error.code !== "ENOENT") {
        console.error("Gagal menghapus file foto approved:", error);
      }
    }
  }
  return { data_id: dataId, photoDeleted };
}
