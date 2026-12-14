import pool from "../config/db.js";

export async function getAllDefects(user) {
  const role = String(user?.role ?? "")
    .trim()
    .toLowerCase();
  const username = String(user?.username ?? "")
    .trim()
    .toLowerCase();

  // Akun guest tetap ber-role user, tetapi mendapat akses baca seluruh ruas.
  const hasAllRuasReadAccess =
    role === "superadmin" || (role === "user" && username === "guest");

  const userRuas = Array.isArray(user?.ruas) ? user.ruas : [];

  const result = await pool.query(
    `SELECT da.*,
      de.path AS path_defect,
      prg.path AS path_progress,
      prb.path AS path_perbaikan,
      de.created_at AS created_defect,
      prg.created_at AS created_progress,
      prb.created_at AS created_perbaikan,
      de.nama AS nama_defect,
      prg.nama AS nama_progress,
      prb.nama AS nama_perbaikan,
      eve.kegiatan,
      eve.ruas,
      app.id AS approved_id,
      app.file_unique AS approved_file_unique,
      app.nama AS nama_approved,
      app.path AS path_approved,
      app.created_at AS created_approved,
      app.id_data AS id_data_defect
    FROM public.table_data AS da
    LEFT JOIN public.table_defect AS de ON de.id = da.photo_defect
    LEFT JOIN public.table_progress AS prg ON prg.id = da.photo_progress
    LEFT JOIN public.table_perbaikan AS prb ON prb.id = da.photo_perbaikan
    LEFT JOIN public.table_event AS eve ON eve.secret_id = da.event_id
    LEFT JOIN public.table_approved AS app ON app.id_data = da.data_id
    WHERE da.delete_data = 0
      AND ($1::boolean = TRUE OR eve.ruas = ANY($2::text[]))`,
    [hasAllRuasReadAccess, userRuas],
  );

  return result.rows;
}
