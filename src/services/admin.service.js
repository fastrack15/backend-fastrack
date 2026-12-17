import bcrypt from "bcryptjs";
import pool from "../config/db.js";
import { env } from "../config/env.js";
import fs from "node:fs/promises";
import path from "node:path";

const normalizeRuasInput = (ruas) => {
  const values = Array.isArray(ruas) ? ruas : [ruas];
  return [
    ...new Set(
      values
        .filter((value) => typeof value === "string")
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  ];
};

// Satu ruas disimpan sebagai teks biasa; beberapa ruas sebagai JSON array.
const serializeRuas = (ruas) =>
  ruas.length === 1 ? ruas[0] : JSON.stringify(ruas);

const ALLOWED_USER_PAGES = new Set(["defect list", "issue"]);

function normalizePagesInput(pages) {
  let values = pages;
  if (typeof values === "string") {
    try {
      values = JSON.parse(values);
    } catch {
      values = [values];
    }
  }
  if (!Array.isArray(values)) values = [];
  const normalized = [
    ...new Set(
      values
        .filter((value) => typeof value === "string")
        .map((value) => value.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
  const invalid = normalized.filter((value) => !ALLOWED_USER_PAGES.has(value));
  if (invalid.length) {
    const error = new Error(`Halaman tidak diizinkan: ${invalid.join(", ")}`);
    error.statusCode = 400;
    throw error;
  }
  return normalized;
}

const serializePages = (pages) => JSON.stringify(normalizePagesInput(pages));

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
      (segment) =>
        !segment ||
        segment === "." ||
        segment === ".." ||
        segment.includes("\\") ||
        segment.includes("\0"),
    )
  )
    return null;

  const uploadRoot = path.resolve(env.uploadsDir);
  const target = path.resolve(uploadRoot, normalized);
  if (!target.startsWith(uploadRoot + path.sep)) return null;
  return target;
}

async function unlinkStoredPhoto(storedPath, folder) {
  const target = safePhotoPath(storedPath, folder);
  if (!target) return false;
  try {
    await fs.unlink(target);
    return true;
  } catch (error) {
    if (error.code !== "ENOENT")
      console.error(`Gagal menghapus file foto ${folder}:`, error);
    return false;
  }
}

export async function getDeletedDefects() {
  const result = await pool.query(
    `SELECT da.*, eve.kegiatan, eve.ruas,
       de.path AS path_defect,
       prg.path AS path_progress,
       prb.path AS path_perbaikan
     FROM public.table_data AS da
     LEFT JOIN public.table_event AS eve ON eve.secret_id = da.event_id
     LEFT JOIN public.table_defect AS de ON de.id = da.photo_defect
     LEFT JOIN public.table_progress AS prg ON prg.id = da.photo_progress
     LEFT JOIN public.table_perbaikan AS prb ON prb.id = da.photo_perbaikan
     WHERE da.delete_data = 1
     ORDER BY da.created_at DESC NULLS LAST`,
  );
  return result.rows;
}

export async function restoreDefect(dataId) {
  const result = await pool.query(
    `UPDATE public.table_data
     SET delete_data = 0
     WHERE data_id = $1 AND delete_data = 1
     RETURNING *`,
    [dataId],
  );
  return result.rows[0] ?? null;
}

/**
 * Hapus permanen satu defect beserta metadata foto dan file fisiknya.
 * Record DB dihapus dalam satu transaksi; file dihapus setelah COMMIT.
 */
export async function permanentlyDeleteDefect(dataId) {
  const client = await pool.connect();
  let photoFiles = [];
  let deletedRow;

  try {
    await client.query("BEGIN");

    const locked = await client.query(
      `SELECT da.data_id, da.photo_defect, da.photo_progress, da.photo_perbaikan
       FROM public.table_data da
       WHERE da.data_id = $1 AND da.delete_data = 1
       FOR UPDATE`,
      [dataId],
    );

    if (!locked.rows[0]) {
      await client.query("ROLLBACK");
      return null;
    }

    const defect = locked.rows[0];

    const defectPhoto =
      defect.photo_defect != null
        ? await client.query(
            `SELECT path FROM public.table_defect WHERE id = $1 FOR UPDATE`,
            [defect.photo_defect],
          )
        : { rows: [] };
    const progressPhoto =
      defect.photo_progress != null
        ? await client.query(
            `SELECT path FROM public.table_progress WHERE id = $1 FOR UPDATE`,
            [defect.photo_progress],
          )
        : { rows: [] };
    const repairPhoto =
      defect.photo_perbaikan != null
        ? await client.query(
            `SELECT path FROM public.table_perbaikan WHERE id = $1 FOR UPDATE`,
            [defect.photo_perbaikan],
          )
        : { rows: [] };
    const pendingPhotos = await client.query(
      `SELECT id, path FROM public.table_approved WHERE id_data = $1 FOR UPDATE`,
      [dataId],
    );

    photoFiles = [
      ...defectPhoto.rows.map((row) => ({ path: row.path, folder: "defect" })),
      ...progressPhoto.rows.map((row) => ({
        path: row.path,
        folder: "progress",
      })),
      ...repairPhoto.rows.map((row) => ({
        path: row.path,
        folder: "perbaikan",
      })),
      ...pendingPhotos.rows.map((row) => ({
        path: row.path,
        folder: "perbaikan",
      })),
    ];

    // Hapus foto yang masih menunggu approval sebelum data induknya (jika ada FK).
    if (pendingPhotos.rows.length) {
      await client.query(
        `DELETE FROM public.table_approved WHERE id_data = $1`,
        [dataId],
      );
    }

    const removed = await client.query(
      `DELETE FROM public.table_data WHERE data_id = $1 RETURNING data_id`,
      [dataId],
    );
    deletedRow = removed.rows[0];
    if (defect.photo_defect != null)
      await client.query(`DELETE FROM public.table_defect WHERE id = $1`, [
        defect.photo_defect,
      ]);
    if (defect.photo_progress != null)
      await client.query(`DELETE FROM public.table_progress WHERE id = $1`, [
        defect.photo_progress,
      ]);
    if (defect.photo_perbaikan != null)
      await client.query(`DELETE FROM public.table_perbaikan WHERE id = $1`, [
        defect.photo_perbaikan,
      ]);

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }

  const fileResults = await Promise.all(
    photoFiles.map(({ path: storedPath, folder }) =>
      unlinkStoredPhoto(storedPath, folder),
    ),
  );

  return {
    data_id: deletedRow.data_id,
    photo_files_found: photoFiles.length,
    photo_files_deleted: fileResults.filter(Boolean).length,
  };
}

/**
 * Hapus permanen seluruh data yang masih berada di daftar Restore.
 * Setiap data memakai transaksi dan mekanisme penghapusan foto yang sama
 * dengan permanentlyDeleteDefect(), sehingga kegagalan satu data tidak
 * menghentikan penghapusan data lainnya.
 */
export async function permanentlyDeleteAllDeletedDefects() {
  const targets = await pool.query(
    `SELECT data_id
     FROM public.table_data
     WHERE delete_data = 1
     ORDER BY data_id ASC`,
  );

  const result = {
    total: targets.rows.length,
    deleted_count: 0,
    skipped_count: 0,
    failed_count: 0,
    failed: [],
  };

  for (const row of targets.rows) {
    const dataId = row.data_id;

    try {
      const deleted = await permanentlyDeleteDefect(dataId);

      if (deleted) {
        result.deleted_count += 1;
      } else {
        // Data mungkin sudah dipulihkan/dihapus oleh proses lain setelah
        // daftar target diambil.
        result.skipped_count += 1;
      }
    } catch (error) {
      result.failed_count += 1;
      result.failed.push({
        data_id: dataId,
        message: error.message || "Gagal menghapus data.",
      });
      console.error(`Gagal menghapus permanen data ${dataId}:`, error);
    }
  }

  return result;
}

function normalizeIssueContracts(value) {
  let values = value;
  if (typeof values === "string") {
    try {
      values = JSON.parse(values);
    } catch {
      values = [];
    }
  }
  if (!Array.isArray(values)) values = [];
  return [
    ...new Set(
      values.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0),
    ),
  ];
}

export async function createUser({
  username,
  fullname,
  password,
  role,
  ruas,
  pages = [],
  issue_contracts = [],
}) {
  const normalizedRuas = normalizeRuasInput(ruas);
  const storedRuas = normalizedRuas.length
    ? serializeRuas(normalizedRuas)
    : null;
  const storedPages = serializePages(pages);
  const storedIssueContracts = JSON.stringify(
    normalizeIssueContracts(issue_contracts),
  );

  const existing = await pool.query(
    `SELECT id FROM public.table_user WHERE LOWER(username) = LOWER($1) LIMIT 1`,
    [username],
  );
  if (existing.rows.length) {
    const error = new Error("Username sudah digunakan.");
    error.statusCode = 409;
    throw error;
  }

  const hashedPassword = await bcrypt.hash(password, 10);
  const result = await pool.query(
    `INSERT INTO public.table_user (username, fullname, password, role, ruas, pages, issue_contracts)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, username, fullname, role, ruas, pages, issue_contracts, created_at`,
    [
      username,
      fullname,
      hashedPassword,
      role,
      storedRuas,
      storedPages,
      storedIssueContracts,
    ],
  );
  return result.rows[0];
}

export async function getRuasOptions() {
  const result = await pool.query(
    `SELECT DISTINCT ruas FROM public.table_event
     WHERE ruas IS NOT NULL AND BTRIM(ruas) <> ''
     ORDER BY ruas`,
  );
  return result.rows.map((row) => row.ruas);
}

export async function getUsers() {
  // Jangan pernah mengirim hash password ke frontend.
  const result = await pool.query(
    `SELECT id, username, fullname, role, ruas, pages, issue_contracts, created_at
     FROM public.table_user ORDER BY id ASC`,
  );
  return result.rows;
}

export async function updateUser(
  userId,
  {
    username,
    fullname,
    password,
    role,
    ruas,
    pages = [],
    issue_contracts = [],
  },
) {
  const normalizedRuas = normalizeRuasInput(ruas);
  const storedRuas = normalizedRuas.length
    ? serializeRuas(normalizedRuas)
    : null;
  const storedPages = serializePages(pages);
  const storedIssueContracts = JSON.stringify(
    normalizeIssueContracts(issue_contracts),
  );

  const target = await pool.query(
    `SELECT id, role FROM public.table_user WHERE id = $1`,
    [userId],
  );
  if (!target.rows[0]) return null;
  if (String(target.rows[0].role).toLowerCase() === "superadmin") {
    const error = new Error(
      "Akun superadmin tidak dapat diubah melalui halaman ini.",
    );
    error.statusCode = 403;
    throw error;
  }

  const duplicate = await pool.query(
    `SELECT id FROM public.table_user
     WHERE LOWER(username) = LOWER($1) AND id <> $2 LIMIT 1`,
    [username, userId],
  );
  if (duplicate.rows.length) {
    const error = new Error("Username sudah digunakan.");
    error.statusCode = 409;
    throw error;
  }

  let result;
  if (password) {
    const hashedPassword = await bcrypt.hash(password, 10);
    result = await pool.query(
      `UPDATE public.table_user
       SET username = $1, fullname = $2, password = $3, role = $4, ruas = $5, pages = $6, issue_contracts = $7
       WHERE id = $8
       RETURNING id, username, fullname, role, ruas, pages, issue_contracts, created_at`,
      [
        username,
        fullname,
        hashedPassword,
        role,
        storedRuas,
        storedPages,
        storedIssueContracts,
        userId,
      ],
    );
  } else {
    result = await pool.query(
      `UPDATE public.table_user
       SET username = $1, fullname = $2, role = $3, ruas = $4, pages = $5, issue_contracts = $6
       WHERE id = $7
       RETURNING id, username, fullname, role, ruas, pages, issue_contracts, created_at`,
      [
        username,
        fullname,
        role,
        storedRuas,
        storedPages,
        storedIssueContracts,
        userId,
      ],
    );
  }
  return result.rows[0] ?? null;
}

export async function deleteUser(userId, currentUserId) {
  if (String(userId) === String(currentUserId)) {
    const error = new Error(
      "Anda tidak dapat menghapus akun yang sedang digunakan.",
    );
    error.statusCode = 400;
    throw error;
  }

  const result = await pool.query(
    `DELETE FROM public.table_user
     WHERE id = $1 AND LOWER(role) <> 'superadmin'
     RETURNING id, username, fullname, role, ruas`,
    [userId],
  );
  return result.rows[0] ?? null;
}

export async function getEvents() {
  const result = await pool.query(
    `SELECT id, secret_id, kegiatan, ruas, status
     FROM public.table_event ORDER BY id DESC`,
  );
  return result.rows;
}

export async function createEvent({ kegiatan, ruas, status }) {
  const result = await pool.query(
    `INSERT INTO public.table_event (kegiatan, ruas, status)
     VALUES ($1, $2, $3)
     RETURNING id, secret_id, kegiatan, ruas, status`,
    [kegiatan, ruas, status],
  );
  return result.rows[0];
}

export async function updateEvent(secretId, { kegiatan, ruas, status }) {
  const result = await pool.query(
    `UPDATE public.table_event
     SET kegiatan = $2, ruas = $3, status = $4
     WHERE secret_id = $1
     RETURNING id, secret_id, kegiatan, ruas, status`,
    [secretId, kegiatan, ruas, status],
  );
  return result.rows[0] ?? null;
}

export async function deleteEvent(secretId) {
  const result = await pool.query(
    `DELETE FROM public.table_event AS eve
     WHERE eve.secret_id = $1
       AND NOT EXISTS (
         SELECT 1 FROM public.table_data AS da WHERE da.event_id = eve.secret_id
       )
     RETURNING id, secret_id, kegiatan, ruas, status`,
    [secretId],
  );
  if (result.rows[0]) return { event: result.rows[0], blocked: false };

  const existing = await pool.query(
    `SELECT 1 FROM public.table_event WHERE secret_id = $1 LIMIT 1`,
    [secretId],
  );
  return existing.rows.length ? { event: null, blocked: true } : null;
}
